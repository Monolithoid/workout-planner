import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  applyEvent,
  averageHeartRate,
  createSession,
  tick,
  view,
  type SessionEvent,
  type SessionState,
  type SessionView,
  type Workout,
} from "@workout/session";
import type { DebugChunk, Equipment, SiteEvent, WatchEvent } from "@workout/shared";
import { tx, type DB } from "./db.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export interface User {
  id: string;
  email: string;
  role: "admin" | "user";
  active: boolean;
  name: string | null;
  /** Chosen by the user; shown instead of the Google name. */
  nickname: string | null;
  /** Google profile picture URL, refreshed at each sign-in. */
  picture: string | null;
}

export interface UserListItem extends User {
  createdAt: number;
  lastLoginAt: number | null;
}

const SESSION_TTL_MS = 30 * 24 * 3600_000;
const LOGIN_TTL_MS = 10 * 60_000;

type Row = Record<string, unknown>;

const PAIRING_TTL_MS = 5 * 60_000;
// Digits only: the code is typed on a watch keypad. 6 digits, 5 minutes, 5 tries a minute.

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export interface SessionRecord {
  id: string;
  userId: string;
  workoutName: string;
  state: SessionState;
  status: "active" | "finished";
  startedAt: number;
  endedAt: number | null;
}

export class Service {
  constructor(
    readonly db: DB,
    readonly now: () => number,
  ) {}

  // ---- users and sign-in ----
  private toUser(r: Row): User {
    return { id: String(r.id), email: String(r.email), role: r.role as User["role"], active: Number(r.active) === 1, name: r.name === null ? null : String(r.name), nickname: r.nickname === null || r.nickname === undefined ? null : String(r.nickname), picture: r.picture === null || r.picture === undefined ? null : String(r.picture) };
  }
  setNickname(userId: string, nickname: string | null): User {
    this.userRow(userId);
    this.db.prepare("UPDATE users SET nickname = ? WHERE id = ?").run(nickname, userId);
    return this.toUser(this.userRow(userId));
  }
  /** Find or create an account (the guest list). Emails are case-insensitive. */
  ensureUser(email: string, role: "admin" | "user" = "user"): User {
    const e = email.trim().toLowerCase();
    const existing = this.db.prepare("SELECT * FROM users WHERE email = ?").get(e) as Row | undefined;
    if (existing) return this.toUser(existing);
    const id = randomUUID();
    this.db.prepare("INSERT INTO users (id, email, role, created_at) VALUES (?, ?, ?, ?)").run(id, e, role, this.now());
    return { id, email: e, role, active: true, name: null, nickname: null, picture: null };
  }
  /** The configured first admin: created if missing, promoted and re-enabled if not. */
  ensureAdmin(email: string): User {
    const u = this.ensureUser(email, "admin");
    if (u.role !== "admin" || !u.active) this.db.prepare("UPDATE users SET role = 'admin', active = 1 WHERE id = ?").run(u.id);
    return { ...u, role: "admin", active: true };
  }
  /** Sensitivity of the watch rep detection, 1 (least) to 9 (most). */
  getRepSensitivity(userId: string): number {
    const r = this.db.prepare("SELECT rep_sensitivity AS v FROM users WHERE id = ?").get(userId) as { v: number } | undefined;
    return r?.v ?? 5;
  }
  setRepSensitivity(userId: string, value: number): void {
    this.db.prepare("UPDATE users SET rep_sensitivity = ? WHERE id = ?").run(value, userId);
  }
  /** Movement peaks that make one rep: 2 when the way up and the way down both show (default), else 1. */
  getRepPeaks(userId: string): number {
    const r = this.db.prepare("SELECT rep_peaks AS v FROM users WHERE id = ?").get(userId) as { v: number } | undefined;
    return r?.v ?? 2;
  }
  setRepPeaks(userId: string, value: number): void {
    this.db.prepare("UPDATE users SET rep_peaks = ? WHERE id = ?").run(value, userId);
  }
  /** Shortest time between two detected reps, in tenths of a second (3 to 30). */
  getRepGap(userId: string): number {
    const r = this.db.prepare("SELECT rep_gap_ds AS v FROM users WHERE id = ?").get(userId) as { v: number } | undefined;
    return r?.v ?? 12;
  }
  setRepGap(userId: string, value: number): void {
    this.db.prepare("UPDATE users SET rep_gap_ds = ? WHERE id = ?").run(value, userId);
  }

  // ---- detection debug mode (admins only) ----

  /** On only while the user is an admin: a demoted admin stops recording. */
  getDetectDebug(userId: string): boolean {
    const r = this.db.prepare("SELECT detect_debug AS v FROM users WHERE id = ? AND role = 'admin'").get(userId) as { v: number } | undefined;
    return r?.v === 1;
  }
  setDetectDebug(userId: string, on: boolean): void {
    if (this.userRow(userId).role !== "admin") throw new HttpError(403, "admin_only");
    this.db.prepare("UPDATE users SET detect_debug = ? WHERE id = ?").run(on ? 1 : 0, userId);
  }
  addDebugChunk(userId: string, chunk: DebugChunk): void {
    if (!this.getDetectDebug(userId)) throw new HttpError(403, "debug_off");
    this.db.prepare("INSERT OR IGNORE INTO detection_chunks (user_id, set_key, idx, data, received_at) VALUES (?, ?, ?, ?, ?)").run(userId, chunk.set, chunk.i, JSON.stringify(chunk), this.now());
    // Keep the database small: the newest 5000 pieces (over 5 hours of sets).
    this.db
      .prepare("DELETE FROM detection_chunks WHERE user_id = ? AND rowid NOT IN (SELECT rowid FROM detection_chunks WHERE user_id = ? ORDER BY rowid DESC LIMIT 5000)")
      .run(userId, userId);
  }
  clearDebug(userId: string): void {
    this.db.prepare("DELETE FROM detection_chunks WHERE user_id = ?").run(userId);
  }
  /** Recorded sets, oldest first: samples put back together, with what the session kept for that set. */
  debugSets(userId: string) {
    const rows = this.db.prepare("SELECT set_key, data, received_at FROM detection_chunks WHERE user_id = ? ORDER BY received_at, set_key, idx").all(userId) as Row[];
    const byKey = new Map<string, { at: number; chunks: DebugChunk[] }>();
    for (const row of rows) {
      const g = byKey.get(String(row.set_key)) ?? { at: Number(row.received_at), chunks: [] };
      g.chunks.push(JSON.parse(String(row.data)) as DebugChunk);
      byKey.set(String(row.set_key), g);
    }
    return [...byKey].map(([key, { at, chunks }]) => {
      chunks.sort((a, b) => a.i - b.i);
      const first = chunks[0]!;
      const end = chunks.find((c) => c.end)?.end;
      const found = this.sessionById(first.sid);
      const rec = found?.userId === userId ? found : undefined;
      const done = rec?.state.completed.find((c) => c.exerciseIndex === first.e - 1 && c.setIndex === first.s - 1);
      const from = done?.startedAt;
      const to = done?.endedAt;
      // null where a piece never arrived.
      const samples: ([number, number, number] | null)[] = [];
      for (const c of chunks) {
        for (let k = 0; k * 3 + 2 < c.d.length; k++) {
          while (samples.length < c.at + k) samples.push(null);
          samples[c.at + k] = [c.d[k * 3]!, c.d[k * 3 + 1]!, c.d[k * 3 + 2]!];
        }
      }
      return {
        key,
        receivedAt: at,
        sessionId: first.sid,
        exerciseName: rec?.state.workout.exercises[first.e - 1]?.name ?? null,
        exerciseNumber: first.e,
        setNumber: first.s,
        config: first.cfg,
        targetReps: done?.targetReps ?? null,
        detected: end?.detected ?? chunks.reduce((n, c) => n + c.r.length, 0),
        confirmed: end?.confirmed ?? null,
        /** Reps kept in the history for this set (may come from the site). */
        recorded: done?.reps ?? null,
        complete: !!end && !samples.includes(null),
        droppedPieces: end?.dropped ?? null,
        sensorError: end?.error ?? null,
        /** `[seconds from the start of the set, bpm]`, to compare with fatigue. */
        heartRate: from === undefined || to === undefined ? [] : (rec?.state.hrSamples ?? []).filter(([t]) => t >= from && t <= to).map(([t, bpm]) => [Math.round((t - from) / 1000), bpm]),
        detections: chunks.flatMap((c) => c.r),
        samples,
      };
    });
  }

  listUsers(): UserListItem[] {
    const rows = this.db.prepare("SELECT * FROM users ORDER BY created_at, email").all() as Row[];
    return rows.map((r) => ({ ...this.toUser(r), createdAt: Number(r.created_at), lastLoginAt: r.last_login_at === null ? null : Number(r.last_login_at) }));
  }
  private userRow(id: string): Row {
    const r = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as Row | undefined;
    if (!r) throw new HttpError(404, "user_not_found");
    return r;
  }
  /** Admin changes. An admin cannot change their own account, so one active admin always remains. */
  updateUser(actorId: string, id: string, patch: { active?: boolean; role?: "admin" | "user" }): User {
    if (actorId === id) throw new HttpError(400, "cannot_modify_self");
    this.userRow(id);
    if (patch.role) this.db.prepare("UPDATE users SET role = ? WHERE id = ?").run(patch.role, id);
    if (patch.active !== undefined) {
      this.db.prepare("UPDATE users SET active = ? WHERE id = ?").run(patch.active ? 1 : 0, id);
      if (!patch.active) this.db.prepare("DELETE FROM auth_sessions WHERE user_id = ?").run(id);
    }
    return this.toUser(this.userRow(id));
  }
  /** Remove an invitation that was never used; anyone who has signed in is deactivated instead. */
  deleteUser(actorId: string, id: string) {
    if (actorId === id) throw new HttpError(400, "cannot_modify_self");
    const r = this.userRow(id);
    if (r.last_login_at !== null) throw new HttpError(409, "has_signed_in");
    const owns = this.db.prepare("SELECT 1 AS x FROM homes WHERE owner_id = ?").get(id);
    if (owns) throw new HttpError(409, "has_data");
    this.db.prepare("DELETE FROM home_members WHERE user_id = ?").run(id);
    this.db.prepare("DELETE FROM users WHERE id = ?").run(id);
  }

  /** A user deletes their own account and everything that belongs to it. The last active admin cannot leave. */
  deleteOwnAccount(id: string) {
    const r = this.userRow(id);
    if (r.role === "admin") {
      const others = this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND id <> ?").get(id) as { n: number };
      if (others.n === 0) throw new HttpError(409, "last_admin");
    }
    const run = (sql: string) => this.db.prepare(sql).run(id);
    this.db.exec("BEGIN");
    try {
      run("DELETE FROM events WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)");
      run("DELETE FROM sessions WHERE user_id = ?");
      run("DELETE FROM workouts WHERE user_id = ?");
      run("DELETE FROM devices WHERE user_id = ?");
      run("DELETE FROM pairing_codes WHERE user_id = ?");
      run("DELETE FROM detection_chunks WHERE user_id = ?");
      run("DELETE FROM home_members WHERE user_id = ?");
      run("DELETE FROM homes WHERE owner_id = ?"); // its members go with it
      run("DELETE FROM users WHERE id = ?"); // sign-in sessions cascade
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  createLoginAttempt(state: string, nonce: string, verifier: string) {
    const t = this.now();
    this.db.prepare("DELETE FROM login_attempts WHERE expires_at < ?").run(t);
    this.db.prepare("INSERT INTO login_attempts (state, nonce, verifier, expires_at) VALUES (?, ?, ?, ?)").run(state, nonce, verifier, t + LOGIN_TTL_MS);
  }
  /** Single use. */
  takeLoginAttempt(state: string): { nonce: string; verifier: string } | undefined {
    const r = this.db.prepare("SELECT * FROM login_attempts WHERE state = ? AND expires_at > ?").get(state, this.now()) as Row | undefined;
    this.db.prepare("DELETE FROM login_attempts WHERE state = ?").run(state);
    return r ? { nonce: String(r.nonce), verifier: String(r.verifier) } : undefined;
  }
  /** Open a session for an invited, active user. Returns the cookie token, or null if not allowed. */
  signIn(email: string, name: string | null, picture: string | null = null): { token: string; user: User } | null {
    const r = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email.trim().toLowerCase()) as Row | undefined;
    if (!r || Number(r.active) !== 1) return null;
    const t = this.now();
    this.db.prepare("UPDATE users SET last_login_at = ?, name = COALESCE(?, name), picture = ? WHERE id = ?").run(t, name, picture, String(r.id));
    this.db.prepare("DELETE FROM auth_sessions WHERE expires_at < ?").run(t);
    const token = randomBytes(32).toString("base64url");
    this.db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(sha256(token), String(r.id), t, t + SESSION_TTL_MS);
    return { token, user: this.toUser({ ...r, name: name ?? r.name, picture }) };
  }
  userBySession(token: string): User | null {
    const r = this.db
      .prepare("SELECT u.* FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1")
      .get(sha256(token), this.now()) as Row | undefined;
    return r ? this.toUser(r) : null;
  }
  signOut(token: string) {
    this.db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(sha256(token));
  }

  // ---- homes: equipment belongs to a home; owner and members can use and edit it ----
  private homeRow(userId: string, id: string): { row: Row; role: "owner" | "member" } {
    const row = this.db.prepare("SELECT * FROM homes WHERE id = ?").get(id) as Row | undefined;
    if (row) {
      if (row.owner_id === userId) return { row, role: "owner" };
      const m = this.db.prepare("SELECT 1 AS x FROM home_members WHERE home_id = ? AND user_id = ?").get(id, userId);
      if (m) return { row, role: "member" };
    }
    // Same answer whether it does not exist or is not yours.
    throw new HttpError(404, "home_not_found");
  }
  createHome(userId: string, name: string, equipment: Equipment) {
    const id = randomUUID();
    const t = this.now();
    this.db.prepare("INSERT INTO homes (id, owner_id, name, equipment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, userId, name, JSON.stringify(equipment), t, t);
    return this.getHome(userId, id);
  }
  listHomes(userId: string) {
    const rows = this.db
      .prepare(
        `SELECT h.id, h.name, h.owner_id, h.updated_at FROM homes h
         WHERE h.owner_id = ? OR EXISTS (SELECT 1 FROM home_members m WHERE m.home_id = h.id AND m.user_id = ?)
         ORDER BY h.owner_id = ? DESC, h.name`,
      )
      .all(userId, userId, userId) as Row[];
    return rows.map((r) => ({ id: String(r.id), name: String(r.name), role: r.owner_id === userId ? "owner" : "member", updatedAt: Number(r.updated_at) }));
  }
  getHome(userId: string, id: string) {
    const { row, role } = this.homeRow(userId, id);
    const owner = this.db.prepare("SELECT email FROM users WHERE id = ?").get(String(row.owner_id)) as Row;
    const members = this.db
      .prepare("SELECT u.id, u.email FROM home_members m JOIN users u ON u.id = m.user_id WHERE m.home_id = ? ORDER BY u.email")
      .all(id) as Row[];
    return {
      id,
      name: String(row.name),
      role,
      ownerEmail: String(owner.email),
      members: members.map((m) => ({ userId: String(m.id), email: String(m.email) })),
      equipment: JSON.parse(String(row.equipment)) as Equipment,
    };
  }
  /** Members can edit the equipment; only the owner renames. */
  updateHome(userId: string, id: string, name: string, equipment: Equipment) {
    const { row, role } = this.homeRow(userId, id);
    if (role !== "owner" && name !== String(row.name)) throw new HttpError(403, "owner_only");
    this.db.prepare("UPDATE homes SET name = ?, equipment = ?, updated_at = ? WHERE id = ?").run(name, JSON.stringify(equipment), this.now(), id);
    return this.getHome(userId, id);
  }
  deleteHome(userId: string, id: string) {
    const { role } = this.homeRow(userId, id);
    if (role !== "owner") throw new HttpError(403, "owner_only");
    this.db.prepare("DELETE FROM home_members WHERE home_id = ?").run(id);
    this.db.prepare("DELETE FROM homes WHERE id = ?").run(id);
  }
  /** Share with someone who already has an account (the guest list decides who does). */
  addMember(userId: string, homeId: string, email: string) {
    const { role } = this.homeRow(userId, homeId);
    if (role !== "owner") throw new HttpError(403, "owner_only");
    const u = this.db.prepare("SELECT id FROM users WHERE email = ?").get(email.toLowerCase()) as Row | undefined;
    if (!u) throw new HttpError(404, "unknown_user");
    if (String(u.id) === userId) throw new HttpError(400, "already_owner");
    this.db.prepare("INSERT OR IGNORE INTO home_members (home_id, user_id, added_at) VALUES (?, ?, ?)").run(homeId, String(u.id), this.now());
    return this.getHome(userId, homeId);
  }
  /** The owner removes anyone; a member can remove themselves (leave). */
  removeMember(userId: string, homeId: string, memberId: string) {
    const { role } = this.homeRow(userId, homeId);
    if (role !== "owner" && memberId !== userId) throw new HttpError(403, "owner_only");
    this.db.prepare("DELETE FROM home_members WHERE home_id = ? AND user_id = ?").run(homeId, memberId);
  }

  // ---- workouts ----
  createWorkout(userId: string, name: string, workout: Workout) {
    const id = randomUUID();
    const t = this.now();
    this.db
      .prepare("INSERT INTO workouts (id, user_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, userId, name, JSON.stringify(workout), t, t);
    return { id, name, workout };
  }
  private workoutRow(userId: string, id: string): Row {
    const row = this.db.prepare("SELECT * FROM workouts WHERE id = ? AND user_id = ?").get(id, userId) as Row | undefined;
    if (!row) throw new HttpError(404, "workout_not_found");
    return row;
  }
  getWorkout(userId: string, id: string) {
    const r = this.workoutRow(userId, id);
    return { id, name: String(r.name), workout: JSON.parse(String(r.data)) as Workout };
  }
  listWorkouts(userId: string) {
    const rows = this.db.prepare("SELECT id, name, updated_at FROM workouts WHERE user_id = ? ORDER BY updated_at DESC").all(userId) as Row[];
    return rows.map((r) => ({ id: String(r.id), name: String(r.name), updatedAt: Number(r.updated_at) }));
  }
  updateWorkout(userId: string, id: string, name: string, workout: Workout) {
    this.workoutRow(userId, id);
    this.db.prepare("UPDATE workouts SET name = ?, data = ?, updated_at = ? WHERE id = ? AND user_id = ?").run(name, JSON.stringify(workout), this.now(), id, userId);
    return { id, name, workout };
  }
  deleteWorkout(userId: string, id: string) {
    this.workoutRow(userId, id);
    this.db.prepare("DELETE FROM workouts WHERE id = ? AND user_id = ?").run(id, userId);
  }
  duplicateWorkout(userId: string, id: string) {
    const w = this.getWorkout(userId, id);
    return this.createWorkout(userId, `${w.name} (copie)`, w.workout);
  }

  // ---- sessions ----
  private toRecord(r: Row): SessionRecord {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      workoutName: String(r.workout_name),
      state: JSON.parse(String(r.state)) as SessionState,
      status: r.status as SessionRecord["status"],
      startedAt: Number(r.started_at),
      endedAt: r.ended_at === null ? null : Number(r.ended_at),
    };
  }
  activeSession(userId: string): SessionRecord | undefined {
    const r = this.db.prepare("SELECT * FROM sessions WHERE user_id = ? AND status = 'active'").get(userId) as Row | undefined;
    return r ? this.toRecord(r) : undefined;
  }
  sessionById(id: string): SessionRecord | undefined {
    const r = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as Row | undefined;
    return r ? this.toRecord(r) : undefined;
  }
  activeSessions(): SessionRecord[] {
    return (this.db.prepare("SELECT * FROM sessions WHERE status = 'active'").all() as Row[]).map((r) => this.toRecord(r));
  }
  private save(rec: SessionRecord, state: SessionState): SessionRecord {
    const finished = state.phase === "finished";
    const endedAt = finished ? (rec.endedAt ?? this.now()) : null;
    this.db
      .prepare("UPDATE sessions SET state = ?, revision = ?, status = ?, ended_at = ? WHERE id = ?")
      .run(JSON.stringify(state), state.revision, finished ? "finished" : "active", endedAt, rec.id);
    return { ...rec, state, status: finished ? "finished" : "active", endedAt };
  }

  startSession(userId: string, workoutId: string): SessionRecord {
    const w = this.getWorkout(userId, workoutId);
    return tx(this.db, () => {
      if (this.activeSession(userId)) throw new HttpError(409, "session_already_active");
      const state = createSession(w.workout);
      const id = randomUUID();
      this.db
        .prepare("INSERT INTO sessions (id, user_id, workout_id, workout_name, state, revision, status, started_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)")
        .run(id, userId, workoutId, w.name, JSON.stringify(state), state.revision, this.now());
      return this.sessionById(id) as SessionRecord;
    });
  }

  /** Apply time passing (end of rest) and persist it. Returns the record and whether it changed. */
  tickSession(id: string): { rec: SessionRecord; changed: boolean } | undefined {
    return tx(this.db, () => {
      const rec = this.sessionById(id);
      if (!rec) return undefined;
      const next = tick(rec.state, this.now());
      return next === rec.state ? { rec, changed: false } : { rec: this.save(rec, next), changed: true };
    });
  }

  /**
   * Apply events in order. An event id already seen for this session is acknowledged
   * and skipped, so a resend after a network cut never counts twice.
   */
  applyEvents(
    userId: string,
    deviceId: string | null,
    events: (WatchEvent | SiteEvent)[],
  ): { rec: SessionRecord; ack: string[]; changed: boolean } {
    return tx(this.db, () => {
      const start = this.activeSession(userId);
      if (!start) throw new HttpError(409, "no_active_session");
      let rec = start;
      let changed = false;
      const ack: string[] = [];
      const ordered = [...events].sort((a, b) => ("seq" in a && "seq" in b ? a.seq - b.seq : 0));
      const insert = this.db.prepare("INSERT OR IGNORE INTO events (session_id, event_id, device_id, seq, type, received_at) VALUES (?, ?, ?, ?, ?, ?)");
      for (const ev of ordered) {
        const seq = "seq" in ev ? ev.seq : 0;
        const fresh = Number(insert.run(rec.id, ev.id, deviceId, seq, ev.type, this.now()).changes) === 1;
        ack.push(ev.id);
        if (!fresh || rec.status !== "active") continue;
        const { id: _id, ...rest } = ev;
        const { seq: _seq, ...sessionEvent } = rest as typeof rest & { seq?: number };
        const next = applyEvent(rec.state, sessionEvent as SessionEvent, this.now());
        if (next !== rec.state) {
          rec = this.save(rec, next);
          changed = true;
        }
      }
      return { rec, ack, changed };
    });
  }

  view(rec: SessionRecord): SessionView {
    return view(rec.state, this.now());
  }

  /** Removes a finished session from the history (with its event log). A running session cannot be deleted. */
  deleteSession(userId: string, id: string) {
    tx(this.db, () => {
      const row = this.db.prepare("SELECT status FROM sessions WHERE id = ? AND user_id = ?").get(id, userId) as { status: string } | undefined;
      if (!row) throw new HttpError(404, "session_not_found");
      if (row.status !== "finished") throw new HttpError(409, "session_active");
      this.db.prepare("DELETE FROM events WHERE session_id = ?").run(id);
      this.db.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").run(id, userId);
    });
  }

  /** Sets the load really used on completed sets (site only). `null` clears it. */
  setCompletedLoads(userId: string, id: string, loads: { exerciseIndex: number; setIndex: number; loadKg: number | null }[]): SessionRecord {
    return tx(this.db, () => {
      const rec = this.sessionById(id);
      if (!rec || rec.userId !== userId) throw new HttpError(404, "session_not_found");
      const completed = rec.state.completed.map((c) => {
        const l = loads.find((x) => x.exerciseIndex === c.exerciseIndex && x.setIndex === c.setIndex);
        if (!l) return c;
        const { loadKg: _old, ...rest } = c;
        return l.loadKg === null ? rest : { ...rest, loadKg: l.loadKg };
      });
      return this.save(rec, { ...rec.state, completed, revision: rec.state.revision + 1 });
    });
  }

  /** Heart rate over the session, with the exercises and sets to line it up. Times are seconds since the start. */
  heartRateDetail(userId: string, id: string) {
    const rec = this.sessionById(id);
    if (!rec || rec.userId !== userId) throw new HttpError(404, "session_not_found");
    const sec = (ms: number) => Math.max(0, Math.round((ms - rec.startedAt) / 1000));
    const end = rec.endedAt ?? this.now();
    return {
      id: rec.id,
      workoutName: rec.workoutName,
      startedAt: rec.startedAt,
      durationSec: sec(end),
      exercises: rec.state.workout.exercises.map((e) => ({ name: e.name, sets: e.sets.length })),
      sets: rec.state.completed.map((c) => ({
        exerciseIndex: c.exerciseIndex,
        setIndex: c.setIndex,
        reps: c.reps,
        targetReps: c.targetReps,
        loadKg: c.loadKg ?? null,
        startSec: c.startedAt === undefined ? null : sec(c.startedAt),
        endSec: c.endedAt === undefined ? null : sec(c.endedAt),
      })),
      samples: (rec.state.hrSamples ?? []).map(([t, bpm]) => [sec(t), bpm] as [number, number]),
    };
  }

  history(userId: string) {
    const rows = this.db.prepare("SELECT * FROM sessions WHERE user_id = ? AND status = 'finished' ORDER BY ended_at DESC LIMIT 100").all(userId) as Row[];
    return rows.map((r) => {
      const rec = this.toRecord(r);
      return {
        id: rec.id,
        workoutName: rec.workoutName,
        startedAt: rec.startedAt,
        endedAt: rec.endedAt,
        exercises: rec.state.workout.exercises.map((e) => e.name),
        completedSets: rec.state.completed,
        heartRateAvg: averageHeartRate(rec.state),
        heartRateMax: rec.state.heartRate.max,
      };
    });
  }

  // ---- pairing and devices ----
  createPairingCode(userId: string): { code: string; expiresInSec: number } {
    const t = this.now();
    this.db.prepare("DELETE FROM pairing_codes WHERE expires_at < ? OR used_at IS NOT NULL").run(t);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from({ length: 6 }, () => String(randomInt(10))).join("");
      try {
        this.db.prepare("INSERT INTO pairing_codes (code, user_id, expires_at) VALUES (?, ?, ?)").run(code, userId, t + PAIRING_TTL_MS);
        return { code, expiresInSec: PAIRING_TTL_MS / 1000 };
      } catch {
        /* collision: draw again */
      }
    }
    throw new HttpError(500, "code_generation_failed");
  }

  /** Exchange a one-time code for a device token. The token is only ever returned here. */
  pair(code: string, name: string): { token: string; deviceId: string } {
    return tx(this.db, () => {
      const t = this.now();
      const row = this.db.prepare("SELECT user_id FROM pairing_codes WHERE code = ? AND used_at IS NULL AND expires_at > ?").get(code, t) as Row | undefined;
      if (!row) throw new HttpError(400, "invalid_code");
      this.db.prepare("UPDATE pairing_codes SET used_at = ? WHERE code = ?").run(t, code);
      const token = randomBytes(32).toString("base64url");
      const deviceId = randomUUID();
      this.db
        .prepare("INSERT INTO devices (id, user_id, name, token_hash, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(deviceId, String(row.user_id), name, sha256(token), t);
      return { token, deviceId };
    });
  }

  deviceByToken(token: string): { id: string; userId: string } | undefined {
    const r = this.db
      .prepare("SELECT d.id, d.user_id FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ? AND d.revoked_at IS NULL AND u.active = 1")
      .get(sha256(token)) as Row | undefined;
    if (!r) return undefined;
    this.db.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").run(this.now(), String(r.id));
    return { id: String(r.id), userId: String(r.user_id) };
  }
  listDevices(userId: string) {
    const rows = this.db.prepare("SELECT id, name, created_at, last_seen_at, revoked_at FROM devices WHERE user_id = ? ORDER BY created_at DESC").all(userId) as Row[];
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      createdAt: Number(r.created_at),
      lastSeenAt: r.last_seen_at === null ? null : Number(r.last_seen_at),
      revoked: r.revoked_at !== null,
    }));
  }
  /** Forgets a revoked device for good. An active device must be revoked first. */
  deleteDevice(userId: string, id: string) {
    const res = this.db.prepare("DELETE FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NOT NULL").run(id, userId);
    if (Number(res.changes) === 0) throw new HttpError(404, "device_not_found");
  }
  revokeDevice(userId: string, id: string) {
    const res = this.db.prepare("UPDATE devices SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL").run(this.now(), id, userId);
    if (Number(res.changes) === 0) throw new HttpError(404, "device_not_found");
  }
}
