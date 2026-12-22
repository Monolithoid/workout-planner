import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { debugChunkSchema,
  homeInputSchema,
  memberInputSchema,
  pairRequestSchema,
  siteEventSchema,
  startSessionSchema,
  watchBatchSchema,
  workoutInputSchema,
} from "@workout/shared";
import { z, type ZodTypeAny } from "zod";
import { registerAuth, type AuthConfig } from "./auth.js";
import { registerPublicFormat } from "./publicFormat.js";
import { registerPublicPrivacy, type PrivacyOptions } from "./publicPrivacy.js";
import type { DB } from "./db.js";
import { HttpError, Service, type SessionRecord, type User } from "./service.js";

export interface AppOptions {
  db: DB;
  /** Resolve the signed-in user of a site request, or null. Tests and local development only. */
  authenticate?: (req: FastifyRequest, service: Service) => User | null | Promise<User | null>;
  /** Google sign-in with cookie sessions. Required unless `authenticate` is given. */
  auth?: AuthConfig;
  /** Behind a reverse proxy: trust X-Forwarded-For for rate limits. */
  trustProxy?: boolean;
  now?: () => number;
  /** Server-side timer that ends a rest and notifies screens. Off in tests. */
  timers?: boolean;
  rateLimit?: boolean;
  /** Who is responsible for the data, shown on the public privacy page. */
  privacy?: PrivacyOptions;
}

interface Socket {
  send(data: string): void;
  close?(): void;
  on(event: "close", cb: () => void): void;
}

const inviteSchema = z.object({ email: z.string().email().max(200), role: z.enum(["admin", "user"]).optional() });
const settingsSchema = z.object({ repSensitivity: z.number().int().min(1).max(9).optional(), repGap: z.number().int().min(3).max(30).optional(), repPeaks: z.number().int().min(1).max(2).optional(), detectDebug: z.boolean().optional() });
const loadsSchema = z.object({
  sets: z.array(z.object({ exerciseIndex: z.number().int().min(0), setIndex: z.number().int().min(0), loadKg: z.number().min(0).max(1000).nullable() })).min(1).max(200),
});
const meSchema = z.object({ nickname: z.string().max(40).nullable() });
const userPatchSchema = z.object({ active: z.boolean().optional(), role: z.enum(["admin", "user"]).optional() });

class Hub {
  disconnect(userId: string) {
    for (const ws of this.sockets.get(userId) ?? []) ws.close?.();
    this.sockets.delete(userId);
  }
  private sockets = new Map<string, Set<Socket>>();
  add(userId: string, ws: Socket) {
    const set = this.sockets.get(userId) ?? new Set();
    set.add(ws);
    this.sockets.set(userId, set);
    ws.on("close", () => set.delete(ws));
  }
  publish(userId: string, message: unknown) {
    const data = JSON.stringify(message);
    for (const ws of this.sockets.get(userId) ?? []) ws.send(data);
  }
}

function parse<S extends ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, "invalid_request");
  return r.data;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const now = opts.now ?? Date.now;
  const service = new Service(opts.db, now);
  const hub = new Hub();
  const timers = new Map<string, NodeJS.Timeout>();
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: opts.trustProxy ?? false });

  await app.register(websocket);
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.code ?? "bad_request" });
    app.log.error(err);
    return reply.status(500).send({ error: "internal_error" });
  });

  // ---- realtime ----
  // The plan (header, notes, all exercises) goes to the site only; the watch gets the small view.
  const plan = (rec: SessionRecord) => ({
    name: rec.workoutName,
    workout: rec.state.workout,
    done: rec.state.completed.map((c) => ({ exerciseIndex: c.exerciseIndex, setIndex: c.setIndex, reps: c.reps, loadKg: c.loadKg ?? null })),
  });
  // Total time since the start, pauses included, as a duration: the screens count on from there.
  const elapsedSec = (rec: SessionRecord) => Math.max(0, Math.floor(((rec.endedAt ?? now()) - rec.startedAt) / 1000));
  const screen = (rec: SessionRecord) => ({ type: "state", sessionId: rec.id, view: service.view(rec), plan: plan(rec), elapsedSec: elapsedSec(rec) });
  const publish = (rec: SessionRecord) => hub.publish(rec.userId, screen(rec));

  function schedule(rec: SessionRecord) {
    if (!opts.timers) return;
    clearTimeout(timers.get(rec.id));
    timers.delete(rec.id);
    const { state } = rec;
    if (rec.status !== "active" || state.phase !== "rest" || state.paused || state.restEndsAt === null) return;
    const t = setTimeout(() => {
      const r = service.tickSession(rec.id);
      if (!r) return;
      if (r.changed) publish(r.rec);
      schedule(r.rec);
    }, Math.max(0, state.restEndsAt - now()) + 5);
    t.unref();
    timers.set(rec.id, t);
  }
  for (const rec of service.activeSessions()) schedule(rec); // survive a restart
  app.addHook("onClose", async () => timers.forEach(clearTimeout));

  /** Current record with time applied and persisted. */
  function current(userId: string): SessionRecord | undefined {
    const rec = service.activeSession(userId);
    if (!rec) return undefined;
    const r = service.tickSession(rec.id);
    if (r?.changed) {
      publish(r.rec);
      schedule(r.rec);
    }
    return r?.rec ?? rec;
  }

  let authenticate = opts.authenticate;
  if (!authenticate) {
    if (!opts.auth) throw new Error("buildApp needs `auth` or `authenticate`");
    const auth = registerAuth(app, service, opts.auth, opts.rateLimit !== false);
    authenticate = (req) => auth.authenticate(req);
  }
  const authenticateUser = authenticate;

  registerPublicFormat(app);
  registerPublicPrivacy(app, opts.privacy);
  app.get("/healthz", async () => ({ ok: true }));

  // ---- site API (signed-in user) ----
  await app.register(
    async (api) => {
      api.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
        const user = await authenticateUser(req, service);
        if (!user) return reply.status(401).send({ error: "unauthorized" });
        (req as FastifyRequest & { user: User }).user = user;
      });
      const uid = (req: FastifyRequest) => (req as FastifyRequest & { user: User }).user.id;

      api.get("/me", async (req) => {
        const u = (req as FastifyRequest & { user: User }).user;
        return { email: u.email, name: u.name, nickname: u.nickname, picture: u.picture, role: u.role };
      });
      // Each user chooses their own nickname; an empty one goes back to the Google name.
      api.patch("/me", async (req) => {
        const b = parse(meSchema, req.body);
        const u = service.setNickname(uid(req), b.nickname?.trim() || null);
        return { email: u.email, name: u.name, nickname: u.nickname, picture: u.picture, role: u.role };
      });

      api.delete("/me", async (req, reply) => {
        const id = uid(req);
        service.deleteOwnAccount(id);
        hub.disconnect(id);
        return reply.status(204).send();
      });

      // Guest list: only admins. Nobody signs in without being added here (or being ADMIN_EMAIL).
      const admin = (req: FastifyRequest) => {
        const u = (req as FastifyRequest & { user: User }).user;
        if (u.role !== "admin") throw new HttpError(403, "admin_only");
        return u;
      };
      api.get("/admin/users", async (req) => {
        admin(req);
        return { users: service.listUsers() };
      });
      api.post("/admin/users", async (req, reply) => {
        admin(req);
        const b = parse(inviteSchema, req.body);
        const existing = service.listUsers().find((u) => u.email === b.email.toLowerCase());
        if (existing) throw new HttpError(409, "already_invited");
        return reply.status(201).send(service.ensureUser(b.email, b.role ?? "user"));
      });
      api.patch<{ Params: { id: string } }>("/admin/users/:id", async (req) => {
        const me = admin(req);
        const user = service.updateUser(me.id, req.params.id, parse(userPatchSchema, req.body));
        if (!user.active) hub.disconnect(user.id);
        return user;
      });
      api.delete<{ Params: { id: string } }>("/admin/users/:id", async (req, reply) => {
        const me = admin(req);
        service.deleteUser(me.id, req.params.id);
        return reply.status(204).send();
      });

      api.get("/workouts", async (req) => ({ workouts: service.listWorkouts(uid(req)) }));
      api.post("/workouts", async (req, reply) => {
        const b = parse(workoutInputSchema, req.body);
        return reply.status(201).send(service.createWorkout(uid(req), b.name, b.workout));
      });
      api.get<{ Params: { id: string } }>("/workouts/:id", async (req) => service.getWorkout(uid(req), req.params.id));
      api.put<{ Params: { id: string } }>("/workouts/:id", async (req) => {
        const b = parse(workoutInputSchema, req.body);
        return service.updateWorkout(uid(req), req.params.id, b.name, b.workout);
      });
      api.delete<{ Params: { id: string } }>("/workouts/:id", async (req, reply) => {
        service.deleteWorkout(uid(req), req.params.id);
        return reply.status(204).send();
      });
      api.post<{ Params: { id: string } }>("/workouts/:id/duplicate", async (req, reply) =>
        reply.status(201).send(service.duplicateWorkout(uid(req), req.params.id)),
      );

      api.get("/homes", async (req) => ({ homes: service.listHomes(uid(req)) }));
      api.post("/homes", async (req, reply) => {
        const b = parse(homeInputSchema, req.body);
        return reply.status(201).send(service.createHome(uid(req), b.name, b.equipment));
      });
      api.get<{ Params: { id: string } }>("/homes/:id", async (req) => service.getHome(uid(req), req.params.id));
      api.put<{ Params: { id: string } }>("/homes/:id", async (req) => {
        const b = parse(homeInputSchema, req.body);
        return service.updateHome(uid(req), req.params.id, b.name, b.equipment);
      });
      api.delete<{ Params: { id: string } }>("/homes/:id", async (req, reply) => {
        service.deleteHome(uid(req), req.params.id);
        return reply.status(204).send();
      });
      api.post<{ Params: { id: string } }>("/homes/:id/members", async (req) => {
        const b = parse(memberInputSchema, req.body);
        return service.addMember(uid(req), req.params.id, b.email);
      });
      api.delete<{ Params: { id: string; userId: string } }>("/homes/:id/members/:userId", async (req, reply) => {
        service.removeMember(uid(req), req.params.id, req.params.userId);
        return reply.status(204).send();
      });

      api.post("/sessions", async (req, reply) => {
        const { workoutId } = parse(startSessionSchema, req.body);
        const rec = service.startSession(uid(req), workoutId);
        publish(rec);
        return reply.status(201).send({ id: rec.id, view: service.view(rec) });
      });
      api.get<{ Params: { id: string } }>("/sessions/:id/heart-rate", async (req) => service.heartRateDetail(uid(req), req.params.id));
      api.get("/sessions/active", async (req) => {
        const rec = current(uid(req));
        if (!rec) throw new HttpError(404, "no_active_session");
        return { id: rec.id, view: service.view(rec) };
      });
      api.post("/sessions/active/events", async (req) => {
        const ev = parse(siteEventSchema, req.body);
        current(uid(req));
        const r = service.applyEvents(uid(req), null, [ev]);
        if (r.changed) {
          publish(r.rec);
          schedule(r.rec);
        }
        return { id: r.rec.id, view: service.view(r.rec) };
      });
      api.delete<{ Params: { id: string } }>("/sessions/:id", async (req, reply) => {
        service.deleteSession(uid(req), req.params.id);
        return reply.status(204).send();
      });
      // Loads really used, typed on the site (the watch never asks for them).
      api.put<{ Params: { id: string } }>("/sessions/:id/loads", async (req) => {
        const rec = service.setCompletedLoads(uid(req), req.params.id, parse(loadsSchema, req.body).sets);
        publish(rec);
        return { id: rec.id };
      });
      api.get("/sessions/history", async (req) => ({ sessions: service.history(uid(req)) }));

      api.post("/pairing-codes", { config: { rateLimit: opts.rateLimit === false ? false : { max: 10, timeWindow: "1 minute" } } }, async (req, reply) =>
        reply.status(201).send(service.createPairingCode(uid(req))),
      );
      const settings = (userId: string) => ({ repSensitivity: service.getRepSensitivity(userId), repGap: service.getRepGap(userId), repPeaks: service.getRepPeaks(userId), detectDebug: service.getDetectDebug(userId) });
      api.get("/settings", async (req) => settings(uid(req)));
      api.put("/settings", async (req) => {
        const b = parse(settingsSchema, req.body);
        if (b.detectDebug !== undefined) service.setDetectDebug(uid(req), b.detectDebug);
        if (b.repSensitivity !== undefined) service.setRepSensitivity(uid(req), b.repSensitivity);
        if (b.repGap !== undefined) service.setRepGap(uid(req), b.repGap);
        if (b.repPeaks !== undefined) service.setRepPeaks(uid(req), b.repPeaks);
        return settings(uid(req));
      });
      // Detection debug mode: an admin reads, downloads and erases their own recordings.
      api.get("/debug/detection", async (req) => ({ sets: service.debugSets(admin(req).id).map(({ samples, detections: _d, heartRate: _h, ...set }) => ({ ...set, sampleCount: samples.length })) }));
      api.get("/debug/detection/export", async (req, reply) => {
        const sets = service.debugSets(admin(req).id);
        return reply.header("content-disposition", 'attachment; filename="detection-debug.json"').send({ exportedAt: new Date(now()).toISOString(), unit: "milli-g", sets });
      });
      api.delete("/debug/detection", async (req, reply) => {
        service.clearDebug(admin(req).id);
        return reply.status(204).send();
      });
      api.get("/devices", async (req) => ({ devices: service.listDevices(uid(req)) }));
      api.delete<{ Params: { id: string } }>("/devices/:id", async (req, reply) => {
        service.revokeDevice(uid(req), req.params.id);
        return reply.status(204).send();
      });

      api.delete<{ Params: { id: string } }>("/devices/:id/record", async (req, reply) => {
        service.deleteDevice(uid(req), req.params.id);
        return reply.status(204).send();
      });

      // Screens: every connected screen of the user gets the same state pushes.
      api.get("/ws", { websocket: true }, (socket, req) => {
        const userId = uid(req);
        hub.add(userId, socket);
        const rec = current(userId);
        socket.send(JSON.stringify(rec ? screen(rec) : { type: "idle" }));
      });
    },
    { prefix: "/api" },
  );

  // ---- watch API (device token) ----
  await app.register(
    async (watch) => {
      watch.post(
        "/pair",
        { config: { rateLimit: opts.rateLimit === false ? false : { max: 5, timeWindow: "1 minute" } } },
        async (req) => {
          const b = parse(pairRequestSchema, req.body);
          const { token } = service.pair(b.code, b.name ?? "Montre");
          return { token };
        },
      );

      // Detection settings chosen on the site, sent with every state ("sens" 1-9, "gap" tenths of a second, "pk" peaks per rep, 1 or 2).
      // In detection debug mode, "dbg" is the session id: the watch then uploads its sensor samples.
      const watchSettings = (userId: string, sessionId: string) => ({
        sens: service.getRepSensitivity(userId),
        gap: service.getRepGap(userId),
        pk: service.getRepPeaks(userId),
        ...(service.getDetectDebug(userId) ? { dbg: sessionId } : {}),
      });

      const device = (req: FastifyRequest) => {
        const h = req.headers.authorization;
        const token = h?.startsWith("Bearer ") ? h.slice(7) : "";
        const d = token ? service.deviceByToken(token) : undefined;
        if (!d) throw new HttpError(401, "unauthorized");
        return d;
      };

      // Whole program, short keys and arrays: the watch keeps working through a cut.
      watch.get("/workout", async (req) => {
        const d = device(req);
        const rec = current(d.userId);
        if (!rec) throw new HttpError(409, "no_active_session");
        return {
          id: rec.id,
          name: rec.workoutName,
          ex: rec.state.workout.exercises.map((e) => ({
            n: e.name,
            s: e.sets.map((s) => [s.reps, s.restSec, s.loadKg ?? 0]),
          })),
        };
      });
      // Workouts the user can start from the watch: id, name, number of exercises and of sets (short, flat).
      watch.get("/workouts", async (req) => {
        const d = device(req);
        const list = service.listWorkouts(d.userId).map((w) => {
          const ex = service.getWorkout(d.userId, w.id).workout.exercises;
          return { id: w.id, n: w.name, e: ex.length, s: ex.reduce((n, x) => n + x.sets.length, 0) };
        });
        return { w: list };
      });
      // Start a session from the watch, then return the state like /watch/state.
      watch.post("/start", async (req) => {
        const d = device(req);
        const { workoutId } = parse(startSessionSchema, req.body);
        const rec = service.startSession(d.userId, workoutId);
        publish(rec);
        return { rev: rec.state.revision, s: service.view(rec), ...watchSettings(d.userId, rec.id) };
      });
      watch.get("/state", async (req) => {
        const d = device(req);
        const rec = current(d.userId);
        if (!rec) throw new HttpError(409, "no_active_session");
        return { rev: rec.state.revision, s: service.view(rec), ...watchSettings(d.userId, rec.id) };
      });
      watch.post("/events", async (req) => {
        const d = device(req);
        const { events } = parse(watchBatchSchema, req.body);
        current(d.userId);
        const r = service.applyEvents(d.userId, d.id, events);
        if (r.changed) {
          publish(r.rec);
          schedule(r.rec);
        }
        return { rev: r.rec.state.revision, ack: r.ack, s: service.view(r.rec), ...watchSettings(d.userId, r.rec.id) };
      });
      watch.post("/debug", async (req) => {
        const d = device(req);
        service.addDebugChunk(d.userId, parse(debugChunkSchema, req.body));
        return { ok: true };
      });
    },
    { prefix: "/watch" },
  );

  return app;
}
