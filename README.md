# workout-planner

Compose strength workouts on a web site and run them live from a Garmin Venu 3
(watch → phone → HTTPS → server → WebSocket → site). Work in progress.

## Try it locally

Node 22 or later.

```
npm install
npm run dev        # server on :3000, site on http://localhost:5173
```

In development the server signs everyone in as a local admin (`DEV_USER_EMAIL`, default
`dev@example.test`); it refuses to start like that in production.

### Sign in with Google (production, or to try it locally)

Access is by invitation only. Create an OAuth client in Google Cloud (type "Web application") and
add `${PUBLIC_URL}/auth/callback` under **authorised redirect URIs** (leave "authorised JavaScript
origins" empty: the server handles the flow). Copy `.env.example` to `.env`, fill it in, then
`npm run dev:google` (use `PUBLIC_URL=http://localhost:5173` locally). `ADMIN_EMAIL` is the first
administrator; everyone else is added from the **Administration** page, and a person who is not on
the list cannot sign in.

1. **Séances**: create a workout, then **Lancer**.
2. **Appareils**: **Appairer une montre** shows a one-time code.
3. **Montre (simulateur)**: enter the code. The simulator speaks the same protocol as the
   real watch (`docs/protocole-montre.md`) and can cut the network or add latency.
4. **En direct**: the large-type screen for a TV; it follows the watch in real time.

`npm test` runs the tests, `npm run typecheck` checks the types, `npm run build` builds the site.

## Run with Docker

```
cp .env.example .env     # fill it in (see "Sign in with Google" above)
docker compose up --build
```

The site is on http://localhost:3000 (`docker-compose.override.yml` publishes the port for local runs only). The database is kept in `./data` (it must be writable by uid 1000: on Linux create it as your own user, or `chown 1000:1000` it). The image runs as a
non-root user and has a health check on `/healthz`.

## Deploy (Coolify)

GitHub Actions runs the tests on every pull request and, on `main`, publishes the image to the GitHub
Container Registry (`ghcr.io/<owner>/workout-planner`, tags `latest` and the commit). In Coolify, create
an application from that image (or from this repository's `docker-compose.yml`), then:

- set `PUBLIC_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_EMAIL` and `TRUST_PROXY=1`
  in the environment variables;
- the database is kept in the host folder written in `docker-compose.yml` (`/opt/workout/data`; change it there if yours differs). The folder must exist and be owned by uid 1000: `chown 1000:1000 /opt/workout/data`. Coolify refuses variables in volume definitions, so the path is written in full;
- give the `app` service your domain over HTTPS, container port `3000` (the compose file publishes no host port, so it cannot clash with another service);
- add `${PUBLIC_URL}/auth/callback` to the authorised redirect URIs of the Google client.

If the package is private, give Coolify a registry token with the `read:packages` scope; or make the
package public in the GitHub package settings.
