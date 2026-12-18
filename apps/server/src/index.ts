import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import { buildApp, type AppOptions } from "./app.js";
import { openDb } from "./db.js";
import { Service } from "./service.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
// Folder of the database as seen by the server. Not called DATA_DIR: that name is the host folder
// in the Docker deployment (compose volume), and must never be read as a path inside the container.
const dataDir = process.env.WORKOUT_DATA_DIR ?? "./data";
const devEmail = process.env.DEV_USER_EMAIL;
const production = process.env.NODE_ENV === "production";

if (production && devEmail) throw new Error("DEV_USER_EMAIL must not be set in production");

mkdirSync(dataDir, { recursive: true });
const db = openDb(join(dataDir, "workout.db"));

let signIn: Pick<AppOptions, "auth" | "authenticate">;
if (devEmail) {
  // Local development only: everyone is this admin user. No Google needed.
  signIn = { authenticate: (_req, service) => service.ensureUser(devEmail, "admin") };
} else {
  const need = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "PUBLIC_URL", "ADMIN_EMAIL"].filter((k) => !process.env[k]);
  if (need.length > 0) throw new Error(`missing environment variables: ${need.join(", ")} (or DEV_USER_EMAIL for local development)`);
  const publicUrl = process.env.PUBLIC_URL!.replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+$/.test(publicUrl)) throw new Error("PUBLIC_URL must look like https://host (no path)");
  if (production && !publicUrl.startsWith("https://")) throw new Error("PUBLIC_URL must be https in production");
  new Service(db, Date.now).ensureAdmin(process.env.ADMIN_EMAIL!);
  signIn = { auth: { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET!, publicUrl } };
}

const app = await buildApp({ db, timers: true, trustProxy: process.env.TRUST_PROXY === "1", privacy: { controller: process.env.PRIVACY_CONTROLLER, contact: process.env.PRIVACY_CONTACT }, ...signIn });
// The built site, served by the same process (single Docker image).
const staticDir = resolve(process.env.STATIC_DIR ?? "../web/dist");
if (existsSync(staticDir)) {
  await app.register(fastifyStatic, { root: staticDir });
  app.setNotFoundHandler((req, reply) => {
    if (req.method === "GET" && !req.url.startsWith("/api") && !req.url.startsWith("/watch") && !req.url.startsWith("/format") && !req.url.startsWith("/privacy")) return reply.sendFile("index.html");
    return reply.status(404).send({ error: "not_found" });
  });
}
await app.listen({ port, host });
console.log(`listening on ${host}:${port}`);
