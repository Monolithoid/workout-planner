import Toybox.Application;
import Toybox.Activity;
import Toybox.Attention;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.PersistedContent;
import Toybox.Sensor;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// Talks to the server (docs/protocole-montre.md). The server is authoritative: the watch
// shows the last state received and sends events. Events stay queued, with their ids,
// until the server acknowledges them, so a network cut never loses or doubles a rep.
class Client {
    var state = null;       // last "s" object received
    var message = null;     // short status for the screen
    var localReps = 0;      // shown while events are still queued
    var restEnd = 0;        // epoch seconds when the rest ends
    var effortEnd = 0;      // epoch seconds when a timed set (plank...) ends

    private var _token = null;
    private var _seq = 0;
    private var _idPrefix = "";
    private var _queue = [];
    private var _busy = false;
    private var _timer = null;
    private var _ticks = 0;
    private var _listOpen = false;       // workout list on screen
    private var _listDismissed = false;  // user closed it: do not reopen on its own
    private var _detector = null;        // counts reps from the accelerometer during a set
    private var _pendingStart = null;    // workout chosen while a request was still running
    private var _confirming = false;     // end-of-set confirmation on screen
    private var _buzzed = false;         // the end of this rest or timed set already vibrated
    private var _recorder = new Recorder();  // detection debug mode
    private var _debugSid = null;        // session id while the debug mode is on, else null
    private var _recordedSet = null;     // "session/exercise/set" of the last recording
    private var _recordings = 0;
    private var _failures = 0;           // failed uploads of the oldest piece

    function start() {
        _token = Application.Storage.getValue("token");
        var seq = Application.Storage.getValue("seq");
        _seq = (seq != null) ? seq : 0;
        _idPrefix = Time.now().value().toString();
        _timer = new Timer.Timer();
        _timer.start(method(:onTick), 1000, true);
        _detector = new Detector(method(:onDetectedRep));
        _detector.recorder = _recorder;
        poll();
    }

    function stop() {
        if (_detector != null) {
            _detector.stop();
        }
        if (_timer != null) {
            _timer.stop();
        }
    }

    function settingsChanged() {
        // A new pairing code means: pair again.
        _token = null;
        Application.Storage.deleteValue("token");
        state = null;
        poll();
    }

    function onTick() as Void {
        _ticks += 1;
        // Arm movements turn the display off: keep it lit while a set runs or is being confirmed.
        if ((_confirming || (state != null && state["phase"].equals("set"))) && Attention has :backlight) {
            try {
                Attention.backlight(true);
            } catch (e) {
                // some firmwares refuse it: the screen then just turns off as usual
            }
        }
        buzzWhenTimeIsUp();
        if (_ticks % 3 == 0) {
            poll();
        } else {
            sendPiece();  // debug mode: uploads go between the state requests, after the events
        }
        if (_ticks % 5 == 0) {
            sendHeartRate();
        }
        WatchUi.requestUpdate();
    }

    // Latest heart rate, sent every 5 s while a workout is running (server accepts 20 to 260).
    private function sendHeartRate() as Void {
        if (state == null || !(state["phase"] instanceof String) || state["phase"].equals("finished")) {
            return;
        }
        var bpm = null;
        try {
            var act = Activity.getActivityInfo();
            if (act != null) {
                bpm = act.currentHeartRate;
            }
            if (bpm == null) {
                var info = Sensor.getInfo();
                if (info != null) {
                    bpm = info.heartRate;
                }
            }
        } catch (e) {
            bpm = null;  // heart rate is optional: never let it stop the app
        }
        if (bpm != null && bpm >= 20 && bpm <= 260) {
            push("heart_rate", null, bpm);
        }
    }

    // A timed set (plank, battle rope): the server sends its length, the set ends on the user's press.
    function isTimed() as Boolean {
        return state != null && state["phase"].equals("set") && state["targetDurationSec"] != null;
    }

    function effortRemaining() as Number {
        var left = effortEnd - Time.now().value();
        return (left > 0) ? left : 0;
    }

    // One vibration when a rest countdown, or a timed set, reaches zero (not when the user skips the rest).
    private function buzzWhenTimeIsUp() as Void {
        if (_buzzed || state == null || state["paused"]) {
            return;
        }
        var over = state["phase"].equals("rest") ? restRemaining() == 0 : (isTimed() && effortRemaining() == 0);
        if (!over) {
            return;
        }
        _buzzed = true;
        try {
            if (Attention has :vibrate) {
                Attention.vibrate([new Attention.VibeProfile(100, 500), new Attention.VibeProfile(0, 200), new Attention.VibeProfile(100, 500)]);
            }
        } catch (e) {
            // no vibration motor, or refused: the countdown still shows zero
        }
    }

    function restRemaining() as Number {
        var left = restEnd - Time.now().value();
        return (left > 0) ? left : 0;
    }

    // ---- user actions ----

    function primary() as Void {
        if (state == null) {
            if (_token == null) {
                var kv = new KeypadView();
                WatchUi.pushView(kv, new KeypadDelegate(kv, self), WatchUi.SLIDE_UP);
            } else if (!_busy && !_listOpen) {
                _listDismissed = false;
                openList();
            }
            return;
        }
        var phase = state["phase"];
        if (state["paused"]) {
            push("resume", null, null);
        } else if (phase.equals("ready")) {
            push("set_started", null, null);
        } else if (phase.equals("set")) {
            finishOrConfirm();
        } else if (phase.equals("rest")) {
            push("rest_skipped", null, null);
        }
    }

    function endSet() as Void {
        if (state != null && state["phase"].equals("set")) {
            finishOrConfirm();
        }
    }

    // A timed set has no count to confirm: the press is the confirmation.
    private function finishOrConfirm() as Void {
        if (isTimed()) {
            push("set_finished", null, null);
        } else {
            askConfirm();
        }
    }

    // ---- rep detection and end-of-set confirmation ----

    // Short line for the main screen while a set runs: shows whether the sensor works and
    // how far the signal is from the counting threshold.
    function detectorLine() as String {
        if (_detector.error != null) {
            return "Capteur : " + _detector.error;
        }
        if (!_detector.isOn()) {
            return "Capteur arrete";
        }
        if (_detector.samples == 0) {
            return "Capteur : aucune donnee";
        }
        return "Mouvement " + _detector.level + " / " + _detector.threshold().toNumber();
    }

    // A rep seen by the accelerometer. From the target on, reps are only counted here and not
    // sent: the server would end the set. The user finishes the set when done (START), may go
    // past the planned reps, and confirms the count, which the server then takes as it is.
    function onDetectedRep() as Void {
        if (_confirming || state == null || !state["phase"].equals("set") || state["paused"]) {
            return;
        }
        localReps += 1;
        if (isTimed()) {
            return;
        }
        if (localReps < state["targetReps"]) {
            push("rep", localReps, null);
        }
        WatchUi.requestUpdate();
    }

    private function askConfirm() as Void {
        if (_confirming) {
            return;
        }
        _confirming = true;
        _detector.stop();
        var v = new ConfirmView(localReps, state["targetReps"]);
        WatchUi.pushView(v, new ConfirmDelegate(v, self), WatchUi.SLIDE_UP);
    }

    // Confirmed (possibly corrected) count: the set ends with exactly this many reps.
    function confirmSet(count as Number) as Void {
        _confirming = false;
        localReps = count;
        _recorder.finish(count, _detector.error);
        push("rep_corrected", count, null);
        if (count < state["targetReps"]) {
            push("set_finished", null, null);
        }
    }

    // The confirmation was cancelled: the set goes on from the count shown.
    function resumeSet(count as Number) as Void {
        _confirming = false;
        localReps = count;
        if (state != null && state["phase"].equals("set")) {
            _detector.start();
        }
    }

    // ---- detection debug mode ----

    // Records each set with reps to count, from its start until it is validated or left.
    private function record(s as Dictionary) as Void {
        var running = s["phase"].equals("set") && s["targetDurationSec"] == null;
        var key = running && _debugSid != null ? _debugSid + "/" + s["exerciseNumber"] + "/" + s["setNumber"] : null;
        if (_recorder.recording() && !_confirming && (key == null || !key.equals(_recordedSet))) {
            _recorder.finish(null, _detector.error);  // ended from the site, or left
        }
        if (key != null && !_confirming && !key.equals(_recordedSet)) {
            _recordedSet = key;
            _recordings += 1;
            _recorder.begin(_idPrefix + "-s" + _recordings, _debugSid, s["exerciseNumber"], s["setNumber"],
                { "sens" => _detector.sensitivity, "gap" => _detector.gapDs, "pk" => _detector.peaksPerRep, "rate" => SAMPLE_RATE });
        }
    }

    function waitingPieces() as Number {
        return _recorder.pieces.size();
    }

    private function sendPiece() as Void {
        if (_busy || _token == null || _queue.size() > 0 || _recorder.pieces.size() == 0) {
            return;
        }
        _busy = true;
        call("/watch/debug", _recorder.pieces[0], method(:onPiece));
    }

    function onPiece(code as Number, data as Null or ByteArray or Dictionary or String or PersistedContent.Iterator) as Void {
        _busy = false;
        if (code == 403) {
            _recorder.clear();  // the debug mode was turned off
            _debugSid = null;
        } else if (_recorder.pieces.size() > 0) {
            _failures = (code == 200) ? 0 : _failures + 1;
            // Sent, refused as invalid, or failing again and again: move on.
            if (code == 200 || code == 400 || _failures >= 5) {
                _recorder.pieces = _recorder.pieces.slice(1, null);
                _failures = 0;
            }
        }
        send();
        tryStart();
    }

    // Menu (long press): pause, finish the set, correct the reps, end the workout.
    function showActions() as Void {
        if (state == null || state["phase"].equals("finished")) {
            return;
        }
        var menu = new WatchUi.Menu2({ :title => "Actions" });
        menu.addItem(new WatchUi.MenuItem("Finir la serie", null, "finish", {}));
        menu.addItem(new WatchUi.MenuItem(state["paused"] ? "Reprendre" : "Pause", null, "pause", {}));
        menu.addItem(new WatchUi.MenuItem("Reps -1", null, "minus", {}));
        menu.addItem(new WatchUi.MenuItem("Reps +1", null, "plus", {}));
        menu.addItem(new WatchUi.MenuItem("Finir la seance", null, "stop", {}));
        WatchUi.pushView(menu, new ActionsDelegate(self), WatchUi.SLIDE_UP);
    }

    function action(id) as Void {
        if (state == null) {
            return;
        }
        if (id.equals("finish")) {
            endSet();
        } else if (id.equals("pause")) {
            push(state["paused"] ? "resume" : "pause", null, null);
        } else if (id.equals("minus") || id.equals("plus")) {
            if (state["phase"].equals("set")) {
                var n = localReps + (id.equals("plus") ? 1 : -1);
                localReps = (n < 0) ? 0 : n;
                push("rep_corrected", localReps, null);
            }
        } else if (id.equals("stop")) {
            push("workout_finished", null, null);
        }
    }

    // ---- workout list ----

    private function openList() {
        if (_busy) {
            return;
        }
        _busy = true;
        call("/watch/workouts", null, method(:onWorkouts));
    }

    function onWorkouts(code as Number, data as Null or ByteArray or Dictionary or String or PersistedContent.Iterator) as Void {
        _busy = false;
        if (code == 200 && data instanceof Dictionary) {
            var list = data["w"];
            if (list.size() == 0) {
                message = "Aucune seance sur le site";
                return;
            }
            var view = new WorkoutListView(list);
            _listOpen = true;
            WatchUi.pushView(view, new WorkoutListDelegate(view, self), WatchUi.SLIDE_UP);
        } else {
            failed(code);
        }
    }

    // chosen is the workout id, or null when the list was closed without a choice.
    function listClosed(chosen) as Void {
        _listOpen = false;
        if (chosen == null) {
            _listDismissed = true;
        } else {
            // A poll is often still waiting for the phone: keep the choice and start right after it.
            _pendingStart = chosen;
            message = "Demarrage...";
            tryStart();
        }
    }

    private function tryStart() as Void {
        if (_pendingStart != null && _token != null && !_busy) {
            var id = _pendingStart;
            _pendingStart = null;
            _busy = true;
            call("/watch/start", { "workoutId" => id }, method(:onState));
        }
    }

    // ---- events ----

    private function push(type, total, bpm) {
        _seq += 1;
        Application.Storage.setValue("seq", _seq);
        var e = { "id" => _idPrefix + "-" + _seq.toString(), "seq" => _seq, "type" => type };
        if (total != null) {
            e["total"] = total;
        }
        if (bpm != null) {
            e["bpm"] = bpm;
        }
        _queue.add(e);
        send();
    }

    private function send() {
        if (_busy || _token == null || _queue.size() == 0) {
            return;
        }
        var n = (_queue.size() > 50) ? 50 : _queue.size();
        _busy = true;
        call("/watch/events", { "events" => _queue.slice(0, n) }, method(:onSent));
    }

    function onSent(code as Number, data as Null or ByteArray or Dictionary or String or PersistedContent.Iterator) as Void {
        _busy = false;
        if (code == 200 && data instanceof Dictionary) {
            var ack = data["ack"];
            var rest = [];
            for (var i = 0; i < _queue.size(); i += 1) {
                if (ack.indexOf(_queue[i]["id"]) < 0) {
                    rest.add(_queue[i]);
                }
            }
            _queue = rest;
            setSensitivity(data);
            apply(data["s"]);
            message = null;
        } else if (code == 400) {
            _queue = [];  // malformed batch: drop it
        } else {
            failed(code);
        }
        send();
        tryStart();
    }

    // ---- polling and pairing ----

    private function poll() {
        if (_busy) {
            return;
        }
        if (_token == null) {
            pair();
        } else if (_queue.size() > 0) {
            send();
        } else {
            _busy = true;
            call("/watch/state", null, method(:onState));
        }
    }

    function onState(code as Number, data as Null or ByteArray or Dictionary or String or PersistedContent.Iterator) as Void {
        _busy = false;
        if (code == 200 && data instanceof Dictionary) {
            setSensitivity(data);
            apply(data["s"]);
            message = null;
        } else {
            failed(code);
            if (code == 409 && !_listOpen && !_listDismissed && _pendingStart == null) {
                openList();
            }
        }
        tryStart();
    }

    private function pair() {
        var code = Application.Storage.getValue("code");
        if (url("") == null) {
            message = "Adresse du serveur absente";
            return;
        }
        if (code == null || code.equals("")) {
            message = "Appui : saisir le code";
            return;
        }
        _busy = true;
        message = "Appairage...";
        Communications.makeWebRequest(
            url("/watch/pair"),
            { "code" => code, "name" => "Garmin " + System.getDeviceSettings().screenWidth.toString() + " px" },
            {
                :method => Communications.HTTP_REQUEST_METHOD_POST,
                :headers => { "Content-Type" => Communications.REQUEST_CONTENT_TYPE_JSON },
                :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
            },
            method(:onPair)
        );
    }

    function onPair(code as Number, data as Null or ByteArray or Dictionary or String or PersistedContent.Iterator) as Void {
        _busy = false;
        if (code == 200 && data instanceof Dictionary && data["token"] != null) {
            _token = data["token"];
            Application.Storage.setValue("token", _token);
            message = null;
            poll();
        } else if (code == 400) {
            Application.Storage.deleteValue("code");
            message = "Code refuse. Appui : saisir";
        } else if (code < 0) {
            message = "Hors ligne (" + code + ")";
        } else {
            message = "Erreur serveur " + code;
        }
    }

    // The pairing code (6 digits) is typed on the watch keypad.
    function codeEntered(text as String) as Void {
        Application.Storage.setValue("code", text);
        poll();
    }

    // ---- helpers ----

    private function failed(code) {
        if (code == 401) {
            _token = null;
            Application.Storage.deleteValue("token");
            message = "Appairage requis";
        } else if (code == 409) {
            state = null;
            _queue = [];
            _recorder.finish(null, _detector.error);
            message = "Appui : choisir une seance";
        } else if (code < 0) {
            message = "Hors ligne (" + code + ")";
        } else {
            message = "Erreur serveur " + code;
        }
    }

    // Detection sensitivity chosen on the site (1 to 9), sent with every response.
    private function setSensitivity(data) as Void {
        _debugSid = data["dbg"];
        var v = data["sens"];
        if (v instanceof Number) {
            _detector.sensitivity = v;
        }
        var k = data["pk"];
        if (k instanceof Number && k >= 1) {
            _detector.peaksPerRep = k;
        }
        var g = data["gap"];
        if (g instanceof Number) {
            _detector.gapDs = g;
        }
    }

    // Ignore a state older than the one we hold; keep our own rep count while events wait.
    private function apply(s) {
        if (!(s instanceof Dictionary)) {
            return;
        }
        if (state != null && s["revision"] < state["revision"]) {
            return;
        }
        state = s;
        record(s);
        // Past the target the count only lives on the watch: do not overwrite it with the server's.
        var past = s["phase"].equals("set") && localReps >= s["targetReps"];
        if (_queue.size() == 0 && !_confirming && !past) {
            localReps = s["reps"];
        }
        if (s["phase"].equals("set") && !s["paused"] && !_confirming && s["targetDurationSec"] == null) {
            _detector.start();
        } else if (!_confirming) {
            _detector.stop();
        }
        if (s["phase"].equals("rest")) {
            restEnd = Time.now().value() + s["restRemainingSec"];
            if (s["restRemainingSec"] > 1) {
                _buzzed = false;  // a new rest (or a resumed one): buzz again at its end
            }
        }
        if (s["phase"].equals("set") && s["targetDurationSec"] != null && s["effortRemainingSec"] != null) {
            effortEnd = Time.now().value() + s["effortRemainingSec"];
            if (s["effortRemainingSec"] > 1) {
                _buzzed = false;
            }
        }
    }

    private function url(path) {
        var base = Application.Properties.getValue("serverUrl");
        if (base == null || base.equals("")) {
            return null;
        }
        return base + path;
    }

    private function call(path, body, callback) {
        var u = url(path);
        if (u == null) {
            _busy = false;
            message = "Adresse du serveur absente";
            return;
        }
        var headers = { "Authorization" => "Bearer " + _token };
        var method = Communications.HTTP_REQUEST_METHOD_GET;
        if (body != null) {
            headers["Content-Type"] = Communications.REQUEST_CONTENT_TYPE_JSON;
            method = Communications.HTTP_REQUEST_METHOD_POST;
        }
        Communications.makeWebRequest(u, body, {
            :method => method,
            :headers => headers,
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, callback);
    }
}
