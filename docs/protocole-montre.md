# Watch protocol

HTTPS + JSON between the watch (Connect IQ) and the server. Connect IQ has no WebSocket
and the server cannot push to the watch: **every response carries the current state**, and
the watch also polls.

Constraints this protocol respects:

- Latency of 1 to 3 s and cuts are normal; the watch must keep working offline from the
  program it already loaded.
- Monkey C integers are 32-bit: no millisecond timestamps. The server only sends relative
  durations (`restRemainingSec`).
- Short, flat JSON (under 2 KB).
- The watch sends **events**, not raw sensor data, except in the detection debug mode (section 7).

All watch endpoints except `/watch/pair` need `Authorization: Bearer <token>`.
An unknown or revoked token gets `401 {"error":"unauthorized"}`.

## 1. Pairing

The site shows a one-time code (6 digits, valid 5 minutes), typed on the watch with a numeric keypad.

```
POST /watch/pair
{"code":"482917","name":"Venu 3"}
-> 200 {"token":"<opaque, shown once>"}
-> 400 {"error":"invalid_code"}        (unknown, used, expired or not 6 digits)
-> 429                                  (rate limited: 5 per minute)
```

The token is stored by the watch. The server keeps only its hash. The user can revoke it
from the site (`DELETE /api/devices/:id`); the next request then gets `401`.

## 2. Choose and start a workout

Without a session, `GET /watch/state` answers `409 no_active_session`. The watch then lists
the user's workouts (`e` = number of exercises, `s` = number of sets) and starts one:

```
GET /watch/workouts
-> 200 {"w":[{"id":"<workoutId>","n":"Push day","e":5,"s":15},{"id":"<workoutId>","n":"Legs","e":4,"s":12}]}

POST /watch/start
{"workoutId":"<workoutId>"}
-> 200 {"rev":1,"s":{ ...state, see below }}
-> 404 {"error":"workout_not_found"}      (unknown workout)
-> 409 {"error":"session_already_active"}
```

## 3. Load the program

Once, at the start of the session, so the watch can continue through a cut.

```
GET /watch/workout
-> 200 {"id":"<sessionId>","name":"Push day",
        "ex":[{"n":"Dips","s":[[8,120,0],[8,120,0]]},{"n":"Pull-over","s":[[12,90,10]]}]}
-> 409 {"error":"no_active_session"}   (start the session on the site first)
```

`s` is a list of `[reps, restSec, loadKg]` (`loadKg` 0 = bodyweight or unspecified).

## 4. Send events

```
POST /watch/events
{"events":[
  {"id":"w3k9x2-0001","seq":1,"type":"set_started"},
  {"id":"w3k9x2-0002","seq":2,"type":"rep","total":1},
  {"id":"w3k9x2-0003","seq":3,"type":"rep","total":2},
  {"id":"w3k9x2-0004","seq":4,"type":"heart_rate","bpm":128}
]}
-> 200 {"rev":5,"ack":["w3k9x2-0001","w3k9x2-0002","w3k9x2-0003","w3k9x2-0004"],
        "s":{ ...state, see below }}
```

| `type` | Fields | Meaning |
|---|---|---|
| `set_started` | | The user starts the set (only accepted when ready) |
| `rep` | `total` | Running total of the set. Never lowers the count |
| `rep_corrected` | `total` | Sets the count exactly: can lower it, or go past the planned reps (the set then ends with that count) |
| `set_finished` | | Ends the set by hand; the rest starts |
| `rest_skipped` | | Ends the rest; the next set waits for `set_started` |
| `heart_rate` | `bpm` | Latest value (20 to 260) |
| `pause` / `resume` | | Stops / restarts the session (a running rest is frozen) |
| `workout_finished` | | Ends the session; a partial set is kept |

Rules:

- `id`: unique per event (8 to 64 characters, `A-Za-z0-9_-`). **After a cut, resend the
  same events with the same ids.** The server acknowledges an id it already has without
  applying it again, so a rep is never counted twice and a late resend never restarts a set.
- `seq`: per-device counter, 0 to 2^31-1. A batch is applied in `seq` order.
- Up to 50 events per batch. The watch drops an event from its queue once its id appears
  in `ack`.
- `rep` carries the **total**, not "+1": a lost or repeated message cannot drift the count.
- Events that do not fit the current phase are acknowledged and ignored.
- `409 no_active_session`: the session ended or was never started; stop sending.
- `400 invalid_request`: malformed event; drop the batch.

## 5. State

`GET /watch/state` (and the `s` field of every response):

```json
{"rev":7,"s":{
  "phase":"rest","paused":false,"revision":7,
  "exerciseName":"Dips","exerciseNumber":1,"exerciseCount":2,
  "setNumber":1,"setCount":2,"targetReps":8,"reps":0,
  "loadKg":null,"note":null,
  "restRemainingSec":94,"targetDurationSec":null,"effortRemainingSec":null,
  "nextUp":"Dips · série 2/2","cue":"Elbows in","restSec":120,
  "next":{"exerciseName":"Dips","exerciseNumber":1,"setNumber":2,"setCount":2,"reps":8,
          "durationSec":null,"loadKg":10,"note":"5 kg per side","cue":null},
  "heartRate":128
}}
```

- `phase`: `ready` (waiting for the user to start the next set), `set`, `rest`, `finished`.
- `note` and `loadKg` belong to the set in `setNumber`: during a rest, that is the set just done. `next` is
  the set that follows it (during a rest: the one to prepare), `null` on the last set of the workout.
- `cue`: technique notes of the current exercise (`null` if none). `next.cue` is only filled when `next` is
  in another exercise. `restSec`: rest planned after the current set.
- `revision` increases on every change; ignore a state older than the one you hold.
- `restRemainingSec` is computed by the server from an end time. The watch counts down
  locally from the moment it received the value and corrects itself on the next response.
- Timed set (plank, battle rope): `targetDurationSec` is the planned length and `effortRemainingSec`
  what is left, same rules as `restRemainingSec`. At 0 the watch vibrates and waits: the set only ends
  when the user presses (`set_finished`). `rep` and `rep_corrected` are ignored for such a set, so the
  watch does not run rep detection.
- The server is authoritative: if the site corrected the reps or paused, the state says so.
- Poll every 2 to 5 s while a session is running, and after every batch.

## 6. Rep detection sensitivity

The user sets it on the site (1 to 9, default 5; `GET/PUT /api/settings`,
`{"repSensitivity":7}`). `/watch/start`, `/watch/state` and `/watch/events` answer with it as a
top-level `"sens"` next to `rev` and `s`; the watch applies it to its accelerometer detector
(higher = detects gentler movements). The same responses carry `"gap"` (shortest time between two
movement peaks, tenths of a second, 3 to 30) and `"pk"` (peaks that make one rep: 2 when the way up and
the way down both show, else 1). They are set with `repGap` and `repPeaks` in `/api/settings`.

## 7. Detection debug mode

An admin can turn it on for their own account (`PUT /api/settings {"detectDebug":true}`). The responses that
carry `sens` then also carry `"dbg":"<sessionId>"`, and the watch uploads the accelerometer samples of each
set that has reps to count. It costs a lot of battery.

```
POST /watch/debug
{"set":"1790000000-s1","i":0,"sid":"<sessionId>","e":1,"s":2,"at":0,
 "cfg":{"sens":5,"gap":12,"pk":2,"rate":25},
 "d":[12,-40,1003, 15,-38,998],
 "r":[37,88]}
-> 200 {"ok":true}
-> 403 {"error":"debug_off"}           (drop what is waiting)
```

- One request per piece of about 4 s; `i` numbers the pieces of a set (a resend changes nothing), `at` is the
  index of the first sample of the piece, `d` holds x, y, z in milli-g, `r` the samples where a rep was counted.
- The last piece adds `"end":{"detected":7,"confirmed":8,"dropped":0,"error":null}` (`confirmed` is null when
  the set was not validated on the watch).
- Events go first: pieces are only sent when no event is waiting.
- The admin downloads or erases the recordings from the site settings (`GET /api/debug/detection/export`,
  `DELETE /api/debug/detection`).

## Site API (for reference)

Signed-in users only. `GET/POST/PUT/DELETE /api/workouts`, `POST /api/sessions`,
`GET /api/sessions/active`, `POST /api/sessions/active/events` (the watch events plus
`pause` and `resume`, without `seq`), `GET /api/sessions/history`,
`POST /api/pairing-codes`, `GET /api/devices`, `DELETE /api/devices/:id`.
`GET /api/ws` (WebSocket) pushes `{"type":"state","sessionId":"…","view":{…}}` to every open
screen of the user on each change, and `{"type":"idle"}` when no session is running.
