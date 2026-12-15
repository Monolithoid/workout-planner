import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { buildApp } from "./app.js";
import { openDb } from "./db.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const dataDir = process.env.DATA_DIR ?? "./data";
const devEmail = process.env.DEV_USER_EMAIL;

if (process.env.NODE_ENV === "production" && devEmail) {
  throw new Error("DEV_USER_EMAIL must not be set in production");
}
if (!devEmail) {
  // The Google sign-in arrives with the site (next step); until then, a local dev user is needed.
  throw new Error("authentication is not configured: set DEV_USER_EMAIL for local development");
}

mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, "workout.db"));
const app = await buildApp({
  db,
  timers: true,
  authenticate: (_req, service) => service.ensureUser(devEmail, "admin"),
});
await app.listen({ port, host });
console.log(`listening on ${host}:${port}`);
