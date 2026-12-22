import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Same colors as the site: green while a set runs, orange during a rest and for the set note.
const COLOR_SET = 0x4CC38A;
const COLOR_REST = 0xF0A64B;

class MainView extends WatchUi.View {
    private var _client as Client;
    private var _logo;

    function initialize(client as Client) {
        View.initialize();
        _client = client;
        _logo = WatchUi.loadResource(Rez.Drawables.Logo);  // dimmed in the file so the text stays readable
    }

    function onUpdate(dc as Dc) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        dc.drawBitmap(w / 2 - _logo.getWidth() / 2, h / 2 - _logo.getHeight() / 2, _logo);

        var s = _client.state;
        if (s == null) {
            var m = (_client.message != null) ? _client.message : "...";
            line(dc, 50, Graphics.FONT_SMALL, m, Graphics.COLOR_WHITE, 95);
        } else if (s["phase"].equals("finished")) {
            line(dc, 50, Graphics.FONT_LARGE, "Fini", Graphics.COLOR_WHITE, 90);
            if (_client.message != null) {
                line(dc, 84, Graphics.FONT_XTINY, _client.message, Graphics.COLOR_ORANGE, 65);
            }
        } else if (s["phase"].equals("rest")) {
            drawRest(dc, s);
        } else {
            drawSet(dc, s);
        }
    }

    // Rest: the countdown, then what to get ready (the next set, its note and load).
    private function drawRest(dc as Dc, s as Dictionary) as Void {
        var hr = s["heartRate"];
        var top = (hr != null) ? "Repos - FC " + hr : "Repos";
        if (_client.waitingPieces() > 0) {
            top = "Repos - envoi " + _client.waitingPieces();  // debug mode: keep the app open until it is gone
        }
        line(dc, 10, Graphics.FONT_XTINY, top, Graphics.COLOR_LT_GRAY, 55);
        line(dc, 28, Graphics.FONT_NUMBER_HOT, fmtTime(_client.restRemaining()), COLOR_REST, 90);

        var next = s["next"];
        if (next instanceof Dictionary) {
            var change = next["exerciseNumber"] != s["exerciseNumber"];
            var set = "serie " + next["setNumber"] + "/" + next["setCount"];
            line(dc, 46, Graphics.FONT_XTINY, change ? "Nouvel exercice - " + set : "A preparer - " + set, COLOR_REST, 90);
            if (change) {
                line(dc, 54, Graphics.FONT_XTINY, next["exerciseName"], Graphics.COLOR_WHITE, 85);
            }
            var note = next["note"];
            if (note != null) {
                block(dc, change ? 63 : 58, Graphics.FONT_SMALL, note, Graphics.COLOR_WHITE, 85, 2);
                line(dc, 80, Graphics.FONT_XTINY, fmtSet(next), Graphics.COLOR_LT_GRAY, 70);
            } else {
                line(dc, 66, Graphics.FONT_MEDIUM, fmtSet(next), Graphics.COLOR_WHITE, 85);
            }
        }
        var hint = s["paused"] ? "PAUSE. Appui : reprendre" : "Appui : passer";
        if (_client.message != null) {
            line(dc, 89, Graphics.FONT_XTINY, _client.message, Graphics.COLOR_ORANGE, 55);
        } else {
            line(dc, 89, Graphics.FONT_XTINY, hint, COLOR_REST, 55);
        }
    }

    // Ready (white) or set running (green): exercise, set, load, note, then the count.
    private function drawSet(dc as Dc, s as Dictionary) as Void {
        var running = s["phase"].equals("set");
        line(dc, 12, Graphics.FONT_XTINY, s["exerciseName"] + " " + s["exerciseNumber"] + "/" + s["exerciseCount"], Graphics.COLOR_LT_GRAY, 60);
        var title = "Serie " + s["setNumber"] + "/" + s["setCount"];
        if (s["loadKg"] != null && s["loadKg"] > 0) {
            title += " - " + fmtKg(s["loadKg"]) + " kg";
        }
        line(dc, 21, Graphics.FONT_SMALL, title, Graphics.COLOR_WHITE, 75);
        if (s["note"] != null) {
            block(dc, 29, Graphics.FONT_XTINY, s["note"], COLOR_REST, 85, 2);
        }

        var big = _client.localReps.toString() + "/" + s["targetReps"];
        var hint = running ? "Appui : finir la serie" : "Appui : demarrer";
        if (_client.isTimed()) {
            var t = _client.effortRemaining();
            big = fmtTime(t);
            hint = (t == 0) ? "Temps ecoule. Appui : finir" : "Appui : finir la serie";
        } else if (!running && s["targetDurationSec"] != null) {
            big = fmtTime(s["targetDurationSec"]);
        }
        if (s["paused"]) {
            hint = "PAUSE. Appui : reprendre";
        }
        line(dc, 54, Graphics.FONT_NUMBER_HOT, big, running ? COLOR_SET : Graphics.COLOR_WHITE, 90);
        line(dc, 72, Graphics.FONT_XTINY, hint, COLOR_SET, 85);

        if (_client.message != null) {
            line(dc, 81, Graphics.FONT_XTINY, _client.message, Graphics.COLOR_ORANGE, 70);
        } else if (running && !_client.isTimed()) {
            line(dc, 81, Graphics.FONT_XTINY, _client.detectorLine(), Graphics.COLOR_LT_GRAY, 70);
        }
        line(dc, 90, Graphics.FONT_XTINY, "^ infos", Graphics.COLOR_LT_GRAY, 40);
    }

    // One centered line at y percent of the height, cut to width percent of the screen.
    private function line(dc as Dc, y as Number, font, str as String, color as Number, width as Number) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(dc.getWidth() / 2, dc.getHeight() * y / 100, font, fitText(dc, str, font, dc.getWidth() * width / 100),
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    // A wrapped text from y percent downwards, at most max lines (the whole text is in the info screen).
    private function block(dc as Dc, y as Number, font, str as String, color as Number, width as Number, max as Number) as Void {
        var lines = wrapText(dc, str, font, dc.getWidth() * width / 100);
        var step = dc.getFontHeight(font) * 100 / dc.getHeight();
        for (var i = 0; i < lines.size() && i < max; i += 1) {
            var text = (i == max - 1 && lines.size() > max) ? lines[i] + " .." : lines[i];
            line(dc, y + i * step, font, text, color, width);
        }
    }
}
