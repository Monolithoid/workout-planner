import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../src/db.js";
import { pickLang, registerPublicPrivacy } from "../src/publicPrivacy.js";
import { ev, setup, startWithWatch, tmpDbPath, workout, type Ctx } from "./helpers.js";

let ctx: Ctx;
afterEach(async () => ctx?.app.close());

describe("workouts", () => {
  it("creates, lists, updates, duplicates and deletes", async () => {
    ctx = await setup();
    const me = ctx.as("a@example.org");
    const w = await me.post("/api/workouts", workout);
    expect(w.status).toBe(201);
    expect((await me.get("/api/workouts")).json.workouts).toHaveLength(1);
    expect((await me.put(`/api/workouts/${w.json.id}`, { ...workout, name: "Renamed" })).json.name).toBe("Renamed");
    const copy = await me.post(`/api/workouts/${w.json.id}/duplicate`);
    expect(copy.json.name).toBe("Renamed (copie)");
    expect((await me.del(`/api/workouts/${w.json.id}`)).status).toBe(204);
    expect((await me.get("/api/workouts")).json.workouts).toHaveLength(1);
  });
  it("rejects invalid workouts and anonymous calls", async () => {
    ctx = await setup();
    expect((await ctx.as("a@example.org").post("/api/workouts", { name: "x", workout: { exercises: [] } })).status).toBe(400);
    expect((await ctx.app.inject({ method: "GET", url: "/api/workouts" })).statusCode).toBe(401);
  });
  it("isolates users", async () => {
    ctx = await setup();
    const w = await ctx.as("a@example.org").post("/api/workouts", workout);
    const other = ctx.as("b@example.org");
    expect((await other.get(`/api/workouts/${w.json.id}`)).status).toBe(404);
    expect((await other.get("/api/workouts")).json.workouts).toHaveLength(0);
    expect((await other.post("/api/sessions", { workoutId: w.json.id })).status).toBe(404);
  });
});

describe("pairing", () => {
  it("a code works once, then expires", async () => {
    ctx = await setup();
    const me = ctx.as("a@example.org");
    const code = (await me.post("/api/pairing-codes")).json.code;
    const ok = await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code } });
    expect(ok.statusCode).toBe(200);
    const again = await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code } });
    expect(again.statusCode).toBe(400);
    const late = (await me.post("/api/pairing-codes")).json.code;
    ctx.clock.t += 6 * 60_000;
    expect((await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code: late } })).statusCode).toBe(400);
  });
  it("a revoked token is refused", async () => {
    ctx = await setup();
    const { me, watch } = await startWithWatch(ctx);
    expect((await watch.get("/watch/state")).status).toBe(200);
    const id = (await me.get("/api/devices")).json.devices[0].id;
    expect((await me.del(`/api/devices/${id}`)).status).toBe(204);
    expect((await watch.get("/watch/state")).status).toBe(401);
    expect((await ctx.watch("nope").get("/watch/state")).status).toBe(401);
  });
  it("forgets a revoked device, never an active one", async () => {
    ctx = await setup();
    const { me } = await startWithWatch(ctx);
    const id = (await me.get("/api/devices")).json.devices[0].id;
    expect((await me.del(`/api/devices/${id}/record`)).status).toBe(404);
    await me.del(`/api/devices/${id}`);
    expect((await ctx.as("b@example.org").del(`/api/devices/${id}/record`)).status).toBe(404);
    expect((await me.del(`/api/devices/${id}/record`)).status).toBe(204);
    expect((await me.get("/api/devices")).json.devices).toHaveLength(0);
  });
  it("stores only a hash of the token", async () => {
    ctx = await setup();
    const { token } = await startWithWatch(ctx);
    const rows = ctx.db.prepare("SELECT token_hash FROM devices").all() as { token_hash: string }[];
    expect(rows.some((r) => r.token_hash === token)).toBe(false);
  });
});

describe("watch protocol", () => {
  it("pairing codes are 6 digits", async () => {
    ctx = await setup();
    const me = ctx.as("a@example.org");
    for (let i = 0; i < 20; i++) expect((await me.post("/api/pairing-codes")).json.code).toMatch(/^[0-9]{6}$/);
    const bad = await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code: "K7P4QX" } });
    expect(bad.statusCode).toBe(400);
  });

  it("lists the workouts and starts one from the watch", async () => {
    ctx = await setup();
    const me = ctx.as("a@example.org");
    const w = await me.post("/api/workouts", workout);
    const code = (await me.post("/api/pairing-codes")).json.code as string;
    const token = (await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code } })).json().token as string;
    const watch = ctx.watch(token);
    expect((await watch.get("/watch/state")).status).toBe(409);
    expect((await watch.get("/watch/workouts")).json).toEqual({ w: [{ id: w.json.id, n: "Test", e: 2, s: 3 }] });
    const started = await watch.post("/watch/start", { workoutId: w.json.id });
    expect(started.status).toBe(200);
    expect(started.json.s.phase).toBe("ready");
    expect((await me.get("/api/sessions/active")).status).toBe(200);
    expect((await watch.post("/watch/start", { workoutId: w.json.id })).status).toBe(409);
    expect((await watch.post("/watch/start", { workoutId: "nope" })).status).toBe(404);
  });

  it("serves the heart rate of a session with its sets, in seconds since the start", async () => {
    ctx = await setup();
    const { me, watch, sessionId } = await startWithWatch(ctx);
    ctx.clock.t += 10_000;
    await watch.post("/watch/events", { events: [ev("set_started")] });
    ctx.clock.t += 5_000;
    await watch.post("/watch/events", { events: [ev("heart_rate", { bpm: 120 })] });
    ctx.clock.t += 10_000;
    await watch.post("/watch/events", { events: [ev("heart_rate", { bpm: 135 }), ev("rep", { total: 3 })] });
    const d = await me.get(`/api/sessions/${sessionId}/heart-rate`);
    expect(d.status).toBe(200);
    expect(d.json.samples).toEqual([[15, 120], [25, 135]]);
    expect(d.json.sets[0]).toMatchObject({ exerciseIndex: 0, setIndex: 0, reps: 3, startSec: 10, endSec: 25 });
    expect(d.json.exercises).toEqual([{ name: "Dips", sets: 2 }, { name: "Pull-over", sets: 1 }]);
    expect((await ctx.as("b@example.org").get(`/api/sessions/${sessionId}/heart-rate`)).status).toBe(404);
  });

  it("pauses, resumes and corrects reps from the watch", async () => {
    ctx = await setup();
    const { watch } = await startWithWatch(ctx);
    await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 2 })] });
    let r = await watch.post("/watch/events", { events: [ev("pause")] });
    expect(r.json.s.paused).toBe(true);
    r = await watch.post("/watch/events", { events: [ev("resume"), ev("rep_corrected", { total: 1 })] });
    expect(r.json.s.paused).toBe(false);
    expect(r.json.s.reps).toBe(1);
  });

  it("sends the whole program in a short form", async () => {
    ctx = await setup();
    const { watch } = await startWithWatch(ctx);
    const w = await watch.get("/watch/workout");
    expect(w.json.ex[0]).toEqual({ n: "Dips", s: [[3, 120, 0], [2, 60, 0]] });
    expect(JSON.stringify(w.json).length).toBeLessThan(2048);
  });

  it("runs a set, a rest and the next set", async () => {
    ctx = await setup();
    const { watch } = await startWithWatch(ctx);
    let r = await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 3 })] });
    expect(r.json.s.phase).toBe("rest");
    expect(r.json.s.restRemainingSec).toBe(120);
    ctx.clock.t += 121_000;
    r = await watch.get("/watch/state");
    expect(r.json.s.phase).toBe("ready");
    expect(r.json.s.setNumber).toBe(2);
  });

  it("a batch resent after a cut never counts a rep twice, nor restarts a set", async () => {
    ctx = await setup();
    const { watch } = await startWithWatch(ctx);
    const start = ev("set_started");
    const r1 = ev("rep", { total: 1 });
    const r2 = ev("rep", { total: 2 });
    const batch = { events: [start, r1, r2] };
    const first = await watch.post("/watch/events", batch);
    expect(first.json.s.reps).toBe(2);
    // The reply was lost: the watch sends the same batch again, plus a new rep.
    const done = ev("rep", { total: 3 });
    const second = await watch.post("/watch/events", { events: [...batch.events, done] });
    expect(second.json.ack).toEqual([start.id, r1.id, r2.id, done.id]);
    expect(second.json.s.phase).toBe("rest");
    // A late resend of the very first events after the set ended must not start the next set.
    ctx.clock.t += 130_000;
    const late = await watch.post("/watch/events", batch);
    expect(late.json.s.phase).toBe("ready");
    expect(late.json.s.reps).toBe(0);
    expect(late.json.s.setNumber).toBe(2);
  });

  it("applies a batch in sequence order even if sent shuffled", async () => {
    ctx = await setup();
    const { watch } = await startWithWatch(ctx);
    const a = ev("set_started");
    const b = ev("rep", { total: 2 });
    const r = await watch.post("/watch/events", { events: [b, a] });
    expect(r.json.s.reps).toBe(2);
  });

  it("conflicts when there is no active session, rejects malformed events", async () => {
    ctx = await setup();
    const me = ctx.as("a@example.org");
    const code = (await me.post("/api/pairing-codes")).json.code;
    const token = (await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code } })).json().token;
    const watch = ctx.watch(token);
    expect((await watch.get("/watch/state")).status).toBe(409);
    const w = await me.post("/api/workouts", workout);
    await me.post("/api/sessions", { workoutId: w.json.id });
    expect((await watch.post("/watch/events", { events: [{ id: "short", seq: 1, type: "rep", total: 1 }] })).status).toBe(400);
    expect((await watch.post("/watch/events", { events: [{ ...ev("rep"), total: -1 }] })).status).toBe(400);
  });
});

describe("site controls", () => {
  it("lets the site correct reps, pause, skip the rest and finish", async () => {
    ctx = await setup();
    const { me, watch } = await startWithWatch(ctx);
    await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 2 })] });
    expect((await me.post("/api/sessions/active/events", ev("rep_corrected", { total: 1 }))).json.view.reps).toBe(1);
    expect((await me.post("/api/sessions/active/events", ev("pause"))).json.view.paused).toBe(true);
    expect((await me.post("/api/sessions/active/events", ev("resume"))).json.view.paused).toBe(false);
    await me.post("/api/sessions/active/events", ev("set_finished"));
    expect((await me.get("/api/sessions/active")).json.view.phase).toBe("rest");
    expect((await me.post("/api/sessions/active/events", ev("rest_skipped"))).json.view.phase).toBe("ready");
    const fin = await me.post("/api/sessions/active/events", ev("workout_finished"));
    expect(fin.json.view.phase).toBe("finished");
    expect((await me.get("/api/sessions/active")).status).toBe(404);
    const h = (await me.get("/api/sessions/history")).json.sessions;
    expect(h).toHaveLength(1);
    expect(h[0].completedSets.length).toBeGreaterThan(0);
    // Only the owner can remove a finished session from the history.
    expect((await ctx.as("b@example.org").del(`/api/sessions/${h[0].id}`)).status).toBe(404);
    expect((await me.del(`/api/sessions/${h[0].id}`)).status).toBe(204);
    expect((await me.get("/api/sessions/history")).json.sessions).toHaveLength(0);
    expect((await me.del(`/api/sessions/${h[0].id}`)).status).toBe(404);
  });
  it("lets the site set the loads really used, for the owner only", async () => {
    ctx = await setup();
    const { me, watch } = await startWithWatch(ctx);
    await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 2 }), ev("set_finished")] });
    await me.post("/api/sessions/active/events", ev("workout_finished"));
    const h = (await me.get("/api/sessions/history")).json.sessions[0];
    const first = h.completedSets[0];
    const body = { sets: [{ exerciseIndex: first.exerciseIndex, setIndex: first.setIndex, loadKg: 42.5 }] };
    expect((await ctx.as("b@example.org").put(`/api/sessions/${h.id}/loads`, body)).status).toBe(404);
    expect((await me.put(`/api/sessions/${h.id}/loads`, { sets: [{ ...body.sets[0], loadKg: -1 }] })).status).toBe(400);
    expect((await me.put(`/api/sessions/${h.id}/loads`, body)).status).toBe(200);
    expect((await me.get("/api/sessions/history")).json.sessions[0].completedSets[0].loadKg).toBe(42.5);
    await me.put(`/api/sessions/${h.id}/loads`, { sets: [{ ...body.sets[0], loadKg: null }] });
    expect((await me.get("/api/sessions/history")).json.sessions[0].completedSets[0].loadKg).toBeUndefined();
  });
  it("lets the site fix the load of a set while the session runs", async () => {
    ctx = await setup();
    const { me, watch } = await startWithWatch(ctx);
    await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 2 }), ev("set_finished")] });
    const id = (await me.get("/api/sessions/active")).json.id;
    expect((await me.put(`/api/sessions/${id}/loads`, { sets: [{ exerciseIndex: 0, setIndex: 0, loadKg: 31 }] })).status).toBe(200);
    const row = ctx.db.prepare("SELECT state FROM sessions WHERE id = ?").get(id) as { state: string };
    expect(JSON.parse(row.state).completed[0].loadKg).toBe(31);
    expect((await me.get("/api/sessions/active")).json.view.phase).toBe("rest");
  });
  it("refuses to delete a running session", async () => {
    ctx = await setup();
    const { me } = await startWithWatch(ctx);
    const id = (await me.get("/api/sessions/active")).json.id;
    expect((await me.del(`/api/sessions/${id}`)).status).toBe(409);
    expect((await me.get("/api/sessions/active")).status).toBe(200);
  });
  it("allows one active session per user", async () => {
    ctx = await setup();
    const { me } = await startWithWatch(ctx);
    const w = (await me.get("/api/workouts")).json.workouts[0];
    expect((await me.post("/api/sessions", { workoutId: w.id })).status).toBe(409);
  });
});

describe("persistence", () => {
  it("keeps the running session across a restart", async () => {
    const path = tmpDbPath();
    ctx = await setup(path);
    const { watch, token } = await startWithWatch(ctx);
    await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 3 })] });
    await ctx.app.close();
    ctx.db.close();

    ctx = await setup(path, openDb(path));
    const r = await ctx.watch(token).get("/watch/state");
    expect(r.status).toBe(200);
    expect(r.json.s.phase).toBe("rest");
    expect(r.json.s.restRemainingSec).toBe(120);
    ctx.clock.t += 125_000;
    expect((await ctx.watch(token).get("/watch/state")).json.s.phase).toBe("ready");
  });
});

describe("two screens", () => {
  it("every connected screen receives the same state", async () => {
    ctx = await setup();
    const { watch, me } = await startWithWatch(ctx);
    await ctx.app.ready();
    const open = async () => {
      const messages: any[] = [];
      const ws = await ctx.app.injectWS("/api/ws", { headers: { "x-test-user": "a@example.org" } }, {
        onInit: (w) => w.on("message", (d: Buffer) => messages.push(JSON.parse(d.toString()))),
      });
      return { ws, messages };
    };
    const s1 = await open();
    const s2 = await open();
    await new Promise((r) => setTimeout(r, 20));
    expect(s1.messages[0].type).toBe("state");
    expect(s1.messages[0].plan.workout.exercises.length).toBeGreaterThan(0);
    // The plan is for the site only: the watch payload stays small and carries none of it.
    expect((await watch.get("/watch/state")).json.plan).toBeUndefined();
    await watch.post("/watch/events", { events: [ev("set_started"), ev("rep", { total: 2 })] });
    await me.post("/api/sessions/active/events", ev("rep_corrected", { total: 1 }));
    await new Promise((r) => setTimeout(r, 20));
    const last = (m: any[]) => m[m.length - 1].view;
    expect(last(s1.messages)).toEqual(last(s2.messages));
    expect(last(s1.messages).reps).toBe(1);
    expect(s1.messages.length).toBe(s2.messages.length);
    s1.ws.terminate();
    s2.ws.terminate();
  });
  it("does not leak another user's state", async () => {
    ctx = await setup();
    await startWithWatch(ctx, "a@example.org");
    await ctx.app.ready();
    const got: any[] = [];
    const ws = await ctx.app.injectWS("/api/ws", { headers: { "x-test-user": "b@example.org" } }, {
      onInit: (w) => w.on("message", (d: Buffer) => got.push(JSON.parse(d.toString()))),
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(got).toEqual([{ type: "idle" }]);
    ws.terminate();
  });
});

describe("public format pages", () => {
  it("are readable without signing in and carry no user data", async () => {
    const { app } = await setup();
    const md = await app.inject({ method: "GET", url: "/format.md" });
    expect(md.statusCode).toBe(200);
    expect(md.headers["content-type"]).toMatch(/text\/markdown/);
    expect(md.body).toContain("workout-planner/workout@1");
    const page = await app.inject({ method: "GET", url: "/format" });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Format d'import");
    expect(page.body).not.toMatch(/<script[^>]*src=/); // no external script
    for (const f of ["workout", "equipment"]) {
      const r = await app.inject({ method: "GET", url: `/format/${f}.schema.json` });
      expect(r.statusCode).toBe(200);
      expect(r.json().type).toBe("object");
    }
  });
});

describe("public privacy page", () => {
  it("is readable without signing in and shows the contact set by the operator", async () => {
    const app = Fastify();
    registerPublicPrivacy(app, { controller: "Example Org", contact: "privacy@example.com" });
    const r = await app.inject({ method: "GET", url: "/privacy" });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toMatch(/text\/html/);
    expect(r.body).toContain("Politique de confidentialité");
    expect(r.body).toContain("Example Org");
    expect(r.body).toContain("mailto:privacy@example.com");
    expect(r.body).not.toMatch(/<script/);
  });

  it("is served by the app itself, without a contact when none is set", async () => {
    const { app } = await setup();
    const r = await app.inject({ method: "GET", url: "/privacy" });
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("mailto:");
  });
});

describe("privacy page language", () => {
  it("follows ?lang, then Accept-Language, then French", () => {
    expect(pickLang("en", "fr")).toBe("en");
    expect(pickLang(undefined, "en-US,en;q=0.9,fr;q=0.8")).toBe("en");
    expect(pickLang(undefined, "de,fr-CA;q=0.7,en;q=0.5")).toBe("fr");
    expect(pickLang(undefined, "en;q=0.2,fr;q=0.9")).toBe("fr");
    expect(pickLang(undefined, "de,es")).toBe("fr");
    expect(pickLang("xx", undefined)).toBe("fr");
  });

  it("serves both languages with a switch and the right lang attribute", async () => {
    const { app } = await setup();
    const en = await app.inject({ method: "GET", url: "/privacy", headers: { "accept-language": "en-GB" } });
    expect(en.body).toContain('<html lang="en">');
    expect(en.body).toContain("Privacy policy");
    expect(en.body).toContain('href="/privacy?lang=fr"');
    expect(en.headers.vary).toMatch(/Accept-Language/i);
    const fr = await app.inject({ method: "GET", url: "/privacy?lang=fr", headers: { "accept-language": "en-GB" } });
    expect(fr.body).toContain('<html lang="fr">');
    expect(fr.body).toContain("Politique de confidentialité");
    expect(fr.body).toContain('href="/privacy?lang=en"');
  });
});

describe("rep sensitivity", () => {
  it("is set on the site and sent to the watch with its state", async () => {
    const ctx = await setup();
    const { me, watch } = await startWithWatch(ctx);
    expect((await me.get("/api/settings")).json.repSensitivity).toBe(5);
    expect((await watch.get("/watch/state")).json.sens).toBe(5);
    expect((await me.put("/api/settings", { repSensitivity: 8 })).json.repSensitivity).toBe(8);
    expect((await watch.get("/watch/state")).json.sens).toBe(8);
    expect((await watch.get("/watch/state")).json.gap).toBe(12);
    expect((await me.put("/api/settings", { repGap: 5 })).json).toEqual({ repSensitivity: 8, repGap: 5, repPeaks: 2, detectDebug: false });
    expect((await watch.get("/watch/state")).json.gap).toBe(5);
    expect((await me.put("/api/settings", { repGap: 2 })).status).toBe(400);
    expect((await me.put("/api/settings", { repPeaks: 1 })).json.repPeaks).toBe(1);
    expect((await watch.get("/watch/state")).json.pk).toBe(1);
    expect((await me.put("/api/settings", { repPeaks: 3 })).status).toBe(400);
    expect((await me.put("/api/settings", { repSensitivity: 10 })).status).toBe(400);
    expect((await me.put("/api/settings", { repSensitivity: 0 })).status).toBe(400);
  });
});

describe("detection debug mode", () => {
  const piece = (sid: string, extra: object = {}) => ({ set: "watch-set-1", i: 0, sid, e: 1, s: 1, at: 0, d: [1, 2, 1000, 3, 4, 1001], r: [1], cfg: { sens: 5, gap: 12, pk: 2, rate: 25 }, ...extra });

  it("is reserved to admins and off by default", async () => {
    ctx = await setup();
    const { me, watch, sessionId } = await startWithWatch(ctx);
    expect((await watch.get("/watch/state")).json.dbg).toBeUndefined();
    expect((await me.put("/api/settings", { detectDebug: true })).status).toBe(403);
    expect((await me.get("/api/debug/detection")).status).toBe(403);
    expect((await watch.post("/watch/debug", piece(sessionId))).status).toBe(403);
  });

  it("records a set once, exports it with the confirmed count, then erases it", async () => {
    ctx = await setup();
    const { me, watch, sessionId } = await startWithWatch(ctx);
    ctx.db.prepare("UPDATE users SET role = 'admin'").run();
    expect((await me.put("/api/settings", { detectDebug: true })).json.detectDebug).toBe(true);
    expect((await watch.get("/watch/state")).json.dbg).toBe(sessionId);
    const last = piece(sessionId, { i: 1, at: 2, d: [5, 6, 999], r: [], end: { detected: 1, confirmed: 3, dropped: 0, error: null } });
    for (const p of [piece(sessionId), piece(sessionId), last]) expect((await watch.post("/watch/debug", p)).status).toBe(200);
    const { sets } = (await me.get("/api/debug/detection/export")).json;
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ exerciseName: "Dips", detected: 1, confirmed: 3, complete: true, detections: [1] });
    expect(sets[0].samples).toEqual([[1, 2, 1000], [3, 4, 1001], [5, 6, 999]]);
    expect((await me.get("/api/debug/detection")).json.sets[0]).toMatchObject({ sampleCount: 3 });
    expect((await me.del("/api/debug/detection")).status).toBe(204);
    expect((await me.get("/api/debug/detection")).json.sets).toEqual([]);
  });
});
