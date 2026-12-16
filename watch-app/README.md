# Garmin watch app (Connect IQ)

Connect IQ app (Monkey C) for the Garmin Venu 3. It talks to the server through the HTTP/JSON
protocol described in `docs/protocole-montre.md`.

Current scope (minimal version): pairing by code, current set / reps / rest displayed,
+1 rep, end of set, skip rest. Events stay queued with their ids until the server
acknowledges them, so a network cut never loses or doubles a rep. Not done yet: heart rate,
loading the whole program for offline use.

Setup of the SDK on WSL2: see `docs/connect-iq-wsl2.md`.

## Server address (local, never committed)

The address is not in the code. Create two git-ignored files in `watch-app/`:

```
local.jungle                      base.resourcePath = $(base.resourcePath);local-resources
local-resources/properties.xml    <resources><properties>
                                    <property id="serverUrl" type="string">https://your.domain</property>
                                  </properties></resources>
```

(no trailing slash). Without them the app shows "Adresse du serveur absente".

## Build and run in the simulator

```bash
cd watch-app
monkeyc -d venu3 -f "monkey.jungle;local.jungle" -o bin/workout.prg -y ~/.garmin-keys/developer_key.der
connectiq &                          # simulator window
monkeydo bin/workout.prg venu3
```

## Pair and use

1. On the site, start a session and open **Appairer une montre** to get a one-time code.
2. On the watch, tap (or press START) and type the code with the on-screen keyboard.
3. Controls: START or tap = main action (start the set, +1 rep, skip rest); Menu (long press)
   = end the set. The site shows the same state.

## Install on the watch (sideload)

Build as above, connect the watch over USB and copy `bin/workout.prg` to the watch's
`GARMIN/Apps` folder. The server must be reachable over HTTPS. The pairing code is typed on the
watch because the settings of a sideloaded app are not reachable from the phone.

Never commit developer keys (`*.der`, `*.pem`) or a server address.
