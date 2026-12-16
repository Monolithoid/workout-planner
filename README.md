# workout-planner

Compose strength workouts on a web site and run them live from a Garmin Venu 3
(watch → phone → HTTPS → server → WebSocket → site). Work in progress.

## Try it locally

Node 22 or later.

```
npm install
npm run dev        # server on :3000, site on http://localhost:5173
```

In development the server signs everyone in as a local user (`DEV_USER_EMAIL`, default
`dev@example.test`); it refuses to start like that in production. Sign-in with Google comes
later.

1. **Séances**: create a workout, then **Lancer**.
2. **Appareils**: **Appairer une montre** shows a one-time code.
3. **Montre (simulateur)**: enter the code. The simulator speaks the same protocol as the
   real watch (`docs/protocole-montre.md`) and can cut the network or add latency.
4. **En direct**: the large-type screen for a TV; it follows the watch in real time.

`npm test` runs the tests, `npm run typecheck` checks the types, `npm run build` builds the site.
