import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { openDb, type DB } from "../src/db.js";

export const workout = {
  name: "Test",
  workout: {
    exercises: [
      { name: "Dips", sets: [{ reps: 3, restSec: 120 }, { reps: 2, restSec: 60 }] },
      { name: "Pull-over", sets: [{ reps: 2, restSec: 90 }] },
    ],
  },
};

export interface Ctx {
  app: FastifyInstance;
  db: DB;
  clock: { t: number };
  as: (email: string) => { get: Call; post: Call; put: Call; del: Call };
  watch: (token: string) => { get: Call; post: Call };
}
type Call = (url: string, body?: unknown) => Promise<{ status: number; json: any }>;

export function tmpDbPath(): string {
  return join(mkdtempSync(join(tmpdir(), "wp-")), "t.db");
}

export async function setup(dbPath = ":memory:", existing?: DB): Promise<Ctx> {
  const clock = { t: 1_000_000 };
  const db = existing ?? openDb(dbPath);
  const app = await buildApp({
    db,
    now: () => clock.t,
    rateLimit: false,
    authenticate: (req, service) => {
      const email = req.headers["x-test-user"];
      if (typeof email !== "string") return null;
      const u = service.ensureUser(email);
      return u.active ? u : null;
    },
  });
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", headers: Record<string, string>): Call => async (url, body) => {
    const res = await app.inject({ method, url, headers, ...(body === undefined ? {} : { payload: body as object }) });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  const as = (email: string) => {
    const h = { "x-test-user": email };
    return { get: call("GET", h), post: call("POST", h), put: call("PUT", h), del: call("DELETE", h) };
  };
  const watch = (token: string) => {
    const h = { authorization: `Bearer ${token}` };
    return { get: call("GET", h), post: call("POST", h) };
  };
  return { app, db, clock, as, watch };
}

/** Create a workout, start it, pair a watch; returns what the tests need. */
export async function startWithWatch(ctx: Ctx, email = "a@example.org") {
  const me = ctx.as(email);
  const w = await me.post("/api/workouts", workout);
  const s = await me.post("/api/sessions", { workoutId: w.json.id });
  const code = (await me.post("/api/pairing-codes")).json.code as string;
  const token = (await ctx.app.inject({ method: "POST", url: "/watch/pair", payload: { code } })).json().token as string;
  return { me, sessionId: s.json.id as string, token, watch: ctx.watch(token) };
}

let n = 0;
export const ev = (type: string, extra: object = {}) => ({ id: `evt-${++n}-${type}`.padEnd(10, "x"), seq: n, type, ...extra });
