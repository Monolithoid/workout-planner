# Garmin watch app (Connect IQ)

Connect IQ app (Monkey C) for the Garmin Venu 3. It talks to the server through the HTTP/JSON
protocol described in `docs/protocole-montre.md`.

Current scope: pairing by numeric code, choosing and starting a workout, current set / reps /
rest displayed, reps counted by the wrist accelerometer (`Detector.mc`, thresholds are first guesses to tune on real sets), a confirm-or-correct screen at the end of every set (START, or the target reached), skip rest, pause, reps correction, end of workout. Events stay queued with their ids until the server
acknowledges them, so a network cut never loses or doubles a rep. Heart rate is read from the wrist sensor and sent every 5 s. Not done yet: loading the whole program for offline use.

Detection debug mode: an admin turns it on in the site settings; the watch then uploads the accelerometer
samples of every set (`Recorder.mc`). Keep the app open until the "envoi" counter on the rest screen is gone.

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

1. On the site, open **Appairer une montre** to get a one-time 6-digit code.
2. On the watch, tap and type the code on the numeric keypad (red key = delete, green check =
   confirm once the 6 digits are in; BACK cancels).
3. With no session running, the watch lists your workouts as cards (drag or UP / DOWN to scroll): tap one, or press START for the middle one, to start it. (A workout
   started on the site shows up on the watch by itself.)
4. During the workout: START or tap = main action (start the set, +1 rep, skip rest, resume
   after a pause). Swipe up shows everything about the current exercise (during a rest, the set to prepare): swipe up
   again for more, swipe down to return. Menu (long press) opens the actions: finish the set, pause / resume,
   reps -1 / +1 (corrects the count), end the workout. The site shows the same state.

## Install on the watch (sideload)

Build as above, connect the watch over USB and copy `bin/workout.prg` to the watch's
`GARMIN/Apps` folder. The server must be reachable over HTTPS. The pairing code is typed on the
watch because the settings of a sideloaded app are not reachable from the phone.

Never commit developer keys (`*.der`, `*.pem`) or a server address.
