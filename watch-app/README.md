# Garmin watch app (Connect IQ)

Connect IQ app (Monkey C) for the Garmin Venu 3. It talks to the server through the HTTP/JSON
protocol described in `docs/protocole-montre.md`.

Current scope (minimal version): pairing by code, current set / reps / rest displayed,
+1 rep, end of set, skip rest. Events stay queued with their ids until the server
acknowledges them, so a network cut never loses or doubles a rep. Not done yet: heart rate,
loading the whole program for offline use.

Setup of the SDK on WSL2: see `docs/connect-iq-wsl2.md`.

## Build and run in the simulator

```bash
cd watch-app
monkeyc -d venu3 -f monkey.jungle -o bin/workout.prg -y ~/.garmin-keys/developer_key.der
connectiq &                          # simulator window
monkeydo bin/workout.prg venu3
```

## Try it against a local server

1. `npm run dev` at the repository root (server on `:3000`, signed in as a local user), open
   the site, create a workout, start a session and generate a pairing code.
2. In the simulator, set the app settings (menu *File*, *Edit Application.Properties*):
   `serverUrl` = `http://localhost:3000` (no trailing slash), `pairingCode` = the code.
   In the simulator, web requests to `localhost` work over plain HTTP.
3. Controls: START button or tap = main action (start the set, +1 rep, skip rest); Menu
   (long press) = end the set. The site shows the same state.

On a real watch the address and the code are entered in the Garmin Connect app (app settings),
and the server must be reachable over HTTPS.

Never commit developer keys (`*.der`, `*.pem`) or a server address: they are git-ignored or
entered in the settings, never in the code.
