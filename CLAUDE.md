# workout-planner — working rules

Web site to compose strength workouts and run them live from a Garmin Venu 3
(watch -> phone -> HTTPS -> server -> WebSocket -> site). **Public repository: code and
generic documentation only.**

## Never commit secrets

- No token, password, key, IP address or host name. Configuration comes from environment
  variables; `.env.example` lists them with placeholders.
- `*.der`, `*.pem`, `*.key` (Connect IQ keys) and SQLite files are git-ignored.
- Do not mention internal tracking (analysis, task or project names from any private
  tracker) in this repository.

## Layout

- `packages/shared` (protocol types + validation), `packages/session` (pure session logic),
  `apps/server` (Fastify, WebSocket, SQLite), `apps/web` (React, Vite, watch simulator),
  `watch-app/` (future Connect IQ app, out of scope for v1), `docs/`.
- TypeScript everywhere. Single Docker image (multi-stage, non-root, healthcheck, SQLite on
  a volume), published to GHCR by GitHub Actions and deployed by Coolify.

## Conventions

- Commits: Conventional Commits, in English. Branch per task. **Never push to `main`
  without asking**; open a pull request and ask before merging.
- The server is authoritative on session state. Timers are computed from an end time,
  never by decrementing a counter. No millisecond timestamps in the watch API (Monkey C
  integers are 32-bit): use relative durations.
- Keep it simple: no feature or dependency that was not asked for.
- Health content is general suggestion, not medical advice.
