import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import {
  homeInputSchema,
  memberInputSchema,
  pairRequestSchema,
  siteEventSchema,
  startSessionSchema,
  watchBatchSchema,
  workoutInputSchema,
} from "@workout/shared";
import type { ZodTypeAny, z } from "zod";
import type { DB } from "./db.js";
import { HttpError, Service, type SessionRecord, type User } from "./service.js";

export interface AppOptions {
  db: DB;
  /** Resolve the signed-in user of a site request, or null. */
  authenticate: (req: FastifyRequest, service: Service) => User | null | Promise<User | null>;
  now?: () => number;
  /** Server-side timer that ends a rest and notifies screens. Off in tests. */
  timers?: boolean;
  rateLimit?: boolean;
}

interface Socket {
  send(data: string): void;
  on(event: "close", cb: () => void): void;
}

class Hub {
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
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024 });

  await app.register(websocket);
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.code });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.code ?? "bad_request" });
    app.log.error(err);
    return reply.status(500).send({ error: "internal_error" });
  });

  // ---- realtime ----
  const publish = (rec: SessionRecord) => hub.publish(rec.userId, { type: "state", sessionId: rec.id, view: service.view(rec) });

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

  app.get("/healthz", async () => ({ ok: true }));

  // ---- site API (signed-in user) ----
  await app.register(
    async (api) => {
      api.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
        const user = await opts.authenticate(req, service);
        if (!user) return reply.status(401).send({ error: "unauthorized" });
        (req as FastifyRequest & { user: User }).user = user;
      });
      const uid = (req: FastifyRequest) => (req as FastifyRequest & { user: User }).user.id;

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
      api.get("/sessions/history", async (req) => ({ sessions: service.history(uid(req)) }));

      api.post("/pairing-codes", { config: { rateLimit: opts.rateLimit === false ? false : { max: 10, timeWindow: "1 minute" } } }, async (req, reply) =>
        reply.status(201).send(service.createPairingCode(uid(req))),
      );
      api.get("/devices", async (req) => ({ devices: service.listDevices(uid(req)) }));
      api.delete<{ Params: { id: string } }>("/devices/:id", async (req, reply) => {
        service.revokeDevice(uid(req), req.params.id);
        return reply.status(204).send();
      });

      // Screens: every connected screen of the user gets the same state pushes.
      api.get("/ws", { websocket: true }, (socket, req) => {
        const userId = uid(req);
        hub.add(userId, socket);
        const rec = current(userId);
        socket.send(JSON.stringify(rec ? { type: "state", sessionId: rec.id, view: service.view(rec) } : { type: "idle" }));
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
      watch.get("/state", async (req) => {
        const d = device(req);
        const rec = current(d.userId);
        if (!rec) throw new HttpError(409, "no_active_session");
        return { rev: rec.state.revision, s: service.view(rec) };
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
        return { rev: r.rec.state.revision, ack: r.ack, s: service.view(r.rec) };
      });
    },
    { prefix: "/watch" },
  );

  return app;
}
