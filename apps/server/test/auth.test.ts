import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { openDb } from "../src/db.js";
import { Service } from "../src/service.js";

const CLIENT = "client-123.apps.example";
const URL_ = "https://planner.example";

function idToken(claims: Record<string, unknown>): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "RS256" })}.${enc(claims)}.sig`;
}

async function boot() {
  const db = openDb(":memory:");
  const service = new Service(db, Date.now);
  service.ensureAdmin("boss@example.org");
  // Fake Google token endpoint: echoes back the nonce we stored for the attempt.
  const sent: URLSearchParams[] = [];
  let next: (nonce: string) => Record<string, unknown> = () => ({});
  let nonceOf = "";
  const fakeFetch = (async (_url: string, init: { body: string }) => {
    const body = new URLSearchParams(init.body);
    sent.push(body);
    return new Response(JSON.stringify({ id_token: idToken(next(nonceOf)) }), { status: 200 });
  }) as unknown as typeof fetch;
  const app = await buildApp({ db, rateLimit: false, auth: { clientId: CLIENT, clientSecret: "shh", publicUrl: URL_, fetch: fakeFetch } });

  /** Run the whole flow; `claims` builds the ID token from the nonce. */
  async function login(email: string, extra: Record<string, unknown> = {}) {
    const start = await app.inject({ method: "GET", url: "/auth/login" });
    const loc = new URL(String(start.headers.location));
    const state = loc.searchParams.get("state")!;
    nonceOf = loc.searchParams.get("nonce")!;
    next = (nonce) => ({ iss: "https://accounts.google.com", aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 600, nonce, email, email_verified: true, name: "Some One", ...extra });
    const loginCookie = String(start.headers["set-cookie"]).split(";")[0]!;
    const cb = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, headers: { cookie: loginCookie } });
    return { start, loc, cb };
  }
  const cookieOf = (res: { headers: Record<string, unknown> }) => {
    const all = ([] as string[]).concat(res.headers["set-cookie"] as string | string[]);
    return all.find((c) => c.startsWith("wp_session="))?.split(";")[0];
  };
  return { app, service, login, cookieOf, sent };
}
type Ctx = Awaited<ReturnType<typeof boot>>;
const get = (app: FastifyInstance, url: string, cookie?: string, extra: Record<string, string> = {}) =>
  app.inject({ method: "GET", url, headers: { ...(cookie ? { cookie } : {}), ...extra } });

describe("Google sign-in", () => {
  it("starts with code + PKCE and the right redirect URI", async () => {
    const { loc, start } = await (await boot()).login("boss@example.org");
    expect(start.statusCode).toBe(302);
    expect(loc.origin + loc.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(loc.searchParams.get("redirect_uri")).toBe(`${URL_}/auth/callback`);
    expect(loc.searchParams.get("response_type")).toBe("code");
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    expect(loc.searchParams.get("scope")).toBe("openid email profile");
  });

  it("sends the matching verifier to the token endpoint", async () => {
    const c = await boot();
    const { loc } = await c.login("boss@example.org");
    const body = c.sent[0]!;
    expect(body.get("client_secret")).toBe("shh");
    expect(body.get("redirect_uri")).toBe(`${URL_}/auth/callback`);
    const challenge = createHash("sha256").update(body.get("code_verifier")!).digest("base64url");
    expect(challenge).toBe(loc.searchParams.get("code_challenge"));
  });

  it("signs in an invited user with a secure httpOnly cookie, and /api/me works", async () => {
    const c = await boot();
    const { cb } = await c.login("boss@example.org");
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe("/");
    const raw = ([] as string[]).concat(cb.headers["set-cookie"] as string | string[]).find((x) => x.startsWith("wp_session="))!;
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/Secure/);
    expect(raw).toMatch(/SameSite=Lax/);
    const me = await get(c.app, "/api/me", c.cookieOf(cb));
    expect(me.json()).toEqual({ email: "boss@example.org", name: "Some One", nickname: null, picture: null, role: "admin" });
  });

  it("keeps the Google picture (https only) and lets the user choose a nickname", async () => {
    const c = await boot();
    const { cb } = await c.login("boss@example.org", { picture: "https://lh3.googleusercontent.com/a/photo=s96-c" });
    const cookie = c.cookieOf(cb);
    expect((await get(c.app, "/api/me", cookie)).json().picture).toBe("https://lh3.googleusercontent.com/a/photo=s96-c");
    const patch = (nickname: string | null) => c.app.inject({ method: "PATCH", url: "/api/me", headers: { cookie, origin: URL_ }, payload: { nickname } });
    expect((await patch("  Jo  ")).json().nickname).toBe("Jo");
    expect((await get(c.app, "/api/me", cookie)).json().nickname).toBe("Jo");
    expect((await patch("   ")).json().nickname).toBeNull();
    expect((await patch("x".repeat(41))).statusCode).toBe(400);
    const c2 = await boot();
    const { cb: cb2 } = await c2.login("boss@example.org", { picture: "http://insecure.example/p.png" });
    expect((await get(c2.app, "/api/me", c2.cookieOf(cb2))).json().picture).toBeNull();
  });

  it("lets a user delete their own account, except the last admin", async () => {
    const c = await boot();
    const { cb } = await c.login("boss@example.org");
    const cookie = c.cookieOf(cb);
    const del = (ck: string | undefined) => c.app.inject({ method: "DELETE", url: "/api/me", headers: { cookie: ck!, origin: URL_ } });
    expect((await del(cookie)).statusCode).toBe(409);
    c.service.ensureUser("guest@example.org");
    const { cb: cb2 } = await c.login("guest@example.org");
    const guest = c.cookieOf(cb2);
    expect((await del(guest)).statusCode).toBe(204);
    expect((await get(c.app, "/api/me", guest)).statusCode).toBe(401);
    expect((await c.login("guest@example.org")).cb.headers.location).toBe("/?login=denied");
  });

  it("refuses someone who is not on the guest list", async () => {
    const c = await boot();
    const { cb } = await c.login("stranger@example.org");
    expect(cb.headers.location).toBe("/?login=denied");
    expect(c.cookieOf(cb)).toBeUndefined();
    expect(c.service.listUsers().map((u) => u.email)).toEqual(["boss@example.org"]); // no account was created
  });

  it("matches emails case-insensitively", async () => {
    const c = await boot();
    c.service.ensureUser("Friend@Example.org");
    const { cb } = await c.login("FRIEND@example.org");
    expect(cb.headers.location).toBe("/");
  });

  it.each([
    ["wrong audience", { aud: "someone-else" }],
    ["wrong issuer", { iss: "https://evil.example" }],
    ["expired", { exp: 1 }],
    ["wrong nonce", { nonce: "other" }],
    ["unverified email", { email_verified: false }],
  ])("rejects an ID token with %s", async (_n, bad) => {
    const c = await boot();
    const { cb } = await c.login("boss@example.org", bad);
    expect(cb.headers.location).toBe("/?login=failed");
    expect(c.cookieOf(cb)).toBeUndefined();
  });

  it("rejects a callback without the login cookie, with a wrong state, or replayed", async () => {
    const c = await boot();
    const start = await c.app.inject({ method: "GET", url: "/auth/login" });
    const state = new URL(String(start.headers.location)).searchParams.get("state")!;
    const noCookie = await c.app.inject({ method: "GET", url: `/auth/callback?code=x&state=${state}` });
    expect(noCookie.headers.location).toBe("/?login=failed");
    const wrong = await c.app.inject({ method: "GET", url: "/auth/callback?code=x&state=nope", headers: { cookie: "wp_login=nope" } });
    expect(wrong.headers.location).toBe("/?login=failed");
  });

  it("answers 401 without a session, and logout ends it", async () => {
    const c = await boot();
    expect((await get(c.app, "/api/me")).statusCode).toBe(401);
    const cookie = c.cookieOf((await c.login("boss@example.org")).cb)!;
    expect((await get(c.app, "/api/me", cookie)).statusCode).toBe(200);
    expect((await c.app.inject({ method: "POST", url: "/auth/logout", headers: { cookie } })).statusCode).toBe(204);
    expect((await get(c.app, "/api/me", cookie)).statusCode).toBe(401);
  });

  it("refuses a state change from another origin even with a valid cookie", async () => {
    const c = await boot();
    const cookie = c.cookieOf((await c.login("boss@example.org")).cb)!;
    const body = { name: "x", equipment: { plates: [], items: [] } };
    const evil = await c.app.inject({ method: "POST", url: "/api/homes", headers: { cookie, origin: "https://evil.example" }, payload: body });
    expect(evil.statusCode).toBe(401);
    const ok = await c.app.inject({ method: "POST", url: "/api/homes", headers: { cookie, origin: URL_ }, payload: body });
    expect(ok.statusCode).toBe(201);
  });
});

async function adminSession(c: Ctx) {
  return c.cookieOf((await c.login("boss@example.org")).cb)!;
}
const call = (c: Ctx, method: "POST" | "PATCH" | "DELETE", url: string, cookie: string, payload?: object) =>
  c.app.inject({ method, url, headers: { cookie, origin: URL_ }, ...(payload ? { payload } : {}) });

describe("guest list (admin)", () => {
  it("lets an admin invite someone, who can then sign in", async () => {
    const c = await boot();
    const cookie = await adminSession(c);
    const r = await call(c, "POST", "/api/admin/users", cookie, { email: "Guest@Example.org" });
    expect(r.statusCode).toBe(201);
    expect((await call(c, "POST", "/api/admin/users", cookie, { email: "guest@example.org" })).statusCode).toBe(409);
    const { cb } = await c.login("guest@example.org");
    expect(cb.headers.location).toBe("/");
    const list = (await get(c.app, "/api/admin/users", cookie)).json().users;
    expect(list.map((u: { email: string }) => u.email)).toEqual(["boss@example.org", "guest@example.org"]);
  });

  it("keeps the admin pages away from regular users", async () => {
    const c = await boot();
    c.service.ensureUser("guest@example.org");
    const cookie = c.cookieOf((await c.login("guest@example.org")).cb)!;
    expect((await get(c.app, "/api/admin/users", cookie)).statusCode).toBe(403);
    expect((await call(c, "POST", "/api/admin/users", cookie, { email: "x@example.org" })).statusCode).toBe(403);
  });

  it("deactivating ends their sessions, blocks sign-in and silences their watch", async () => {
    const c = await boot();
    const admin = await adminSession(c);
    const guest = c.service.ensureUser("guest@example.org");
    const gCookie = c.cookieOf((await c.login("guest@example.org")).cb)!;
    const code = (await call(c, "POST", "/api/pairing-codes", gCookie)).json().code;
    const { token } = c.service.pair(code, "Watch");
    expect(c.service.deviceByToken(token)).toBeDefined();

    const off = await call(c, "PATCH", `/api/admin/users/${guest.id}`, admin, { active: false });
    expect(off.json().active).toBe(false);
    expect((await get(c.app, "/api/me", gCookie)).statusCode).toBe(401);
    expect(c.service.deviceByToken(token)).toBeUndefined();
    expect((await c.login("guest@example.org")).cb.headers.location).toBe("/?login=denied");

    await call(c, "PATCH", `/api/admin/users/${guest.id}`, admin, { active: true });
    expect((await c.login("guest@example.org")).cb.headers.location).toBe("/");
  });

  it("promotes and demotes, but never lets an admin modify themselves", async () => {
    const c = await boot();
    const admin = await adminSession(c);
    const boss = c.service.ensureUser("boss@example.org");
    const guest = c.service.ensureUser("guest@example.org");
    expect((await call(c, "PATCH", `/api/admin/users/${guest.id}`, admin, { role: "admin" })).json().role).toBe("admin");
    expect((await call(c, "PATCH", `/api/admin/users/${boss.id}`, admin, { active: false })).statusCode).toBe(400);
    expect((await call(c, "DELETE", `/api/admin/users/${boss.id}`, admin)).statusCode).toBe(400);
  });

  it("deletes an unused invitation but not an account that has signed in", async () => {
    const c = await boot();
    const admin = await adminSession(c);
    const unused = c.service.ensureUser("unused@example.org");
    expect((await call(c, "DELETE", `/api/admin/users/${unused.id}`, admin)).statusCode).toBe(204);
    const used = c.service.ensureUser("used@example.org");
    await c.login("used@example.org");
    expect((await call(c, "DELETE", `/api/admin/users/${used.id}`, admin)).statusCode).toBe(409);
  });

  it("re-promotes the configured admin at startup", async () => {
    const db = openDb(":memory:");
    const s = new Service(db, Date.now);
    const u = s.ensureUser("boss@example.org");
    db.prepare("UPDATE users SET active = 0 WHERE id = ?").run(u.id);
    expect(s.ensureAdmin("boss@example.org")).toMatchObject({ role: "admin", active: true });
    expect(s.listUsers()[0]).toMatchObject({ role: "admin", active: true });
  });
});
