import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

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
        var cx = w / 2;
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        dc.drawBitmap(cx - _logo.getWidth() / 2, h / 2 - _logo.getHeight() / 2, _logo);

        var s = _client.state;
        if (s == null) {
            var m = (_client.message != null) ? _client.message : "...";
            text(dc, cx, h / 2, Graphics.FONT_SMALL, m, Graphics.COLOR_WHITE);
            return;
        }

        var phase = s["phase"];
        text(dc, cx, h * 14 / 100, Graphics.FONT_SMALL,
            s["exerciseName"] + " " + s["exerciseNumber"] + "/" + s["exerciseCount"], Graphics.COLOR_LT_GRAY);
        text(dc, cx, h * 27 / 100, Graphics.FONT_SMALL,
            "Serie " + s["setNumber"] + "/" + s["setCount"], Graphics.COLOR_WHITE);

        var big = "";
        var hint = "";
        if (phase.equals("rest")) {
            var t = _client.restRemaining();
            big = (t / 60).toString() + ":" + (t % 60).format("%02d");
            hint = "Appui : passer le repos";
        } else if (phase.equals("finished")) {
            big = "Fini";
        } else if (_client.isTimed()) {
            var t = _client.effortRemaining();
            big = (t / 60).toString() + ":" + (t % 60).format("%02d");
            hint = (t == 0) ? "Temps ecoule. Appui : finir" : "Appui : finir la serie";
        } else {
            big = _client.localReps.toString() + "/" + s["targetReps"];
            hint = phase.equals("set") ? "Appui : finir la serie" : "Appui : demarrer";
        }
        if (s["paused"]) {
            hint = "PAUSE. Appui : reprendre";
        }
        // Same orange as the rest timer on the site (--warn).
        var bigColor = phase.equals("rest") ? 0xF0A64B : Graphics.COLOR_WHITE;
        text(dc, cx, h / 2, phase.equals("finished") ? Graphics.FONT_LARGE : Graphics.FONT_NUMBER_HOT, big, bigColor);

        text(dc, cx, h * 72 / 100, Graphics.FONT_XTINY, hint, Graphics.COLOR_GREEN);

        var bottom = (_client.message != null) ? _client.message : s["nextUp"];
        if (phase.equals("set") && _client.message == null && !_client.isTimed()) {
            bottom = _client.detectorLine();
        }
        if (bottom != null) {
            text(dc, cx, h * 84 / 100, Graphics.FONT_XTINY, bottom,
                (_client.message != null) ? Graphics.COLOR_ORANGE : Graphics.COLOR_LT_GRAY);
        }
    }

    private function text(dc as Dc, x as Number, y as Number, font, str, color as Number) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y, font, str, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}
