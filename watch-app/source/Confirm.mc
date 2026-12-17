import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// End of every set: the detected reps are shown and the user confirms or corrects them.
class ConfirmView extends WatchUi.View {
    var count as Number;
    var target as Number;

    function initialize(count as Number, target as Number) {
        View.initialize();
        self.count = count;
        self.target = target;
    }

    function onUpdate(dc as Dc) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        text(dc, w / 2, sc(60, h), Graphics.FONT_SMALL, "Reps de la serie ?", Graphics.COLOR_LT_GRAY);

        // Count between a red minus and a green plus.
        text(dc, w / 2, sc(205, h), Graphics.FONT_NUMBER_HOT, count.toString(), Graphics.COLOR_WHITE);
        round(dc, sc(70, w), sc(205, h), sc(48, w), 0xC02B3C, "-");
        round(dc, sc(384, w), sc(205, h), sc(48, w), 0x2C8A55, "+");
        text(dc, w / 2, sc(290, h), Graphics.FONT_XTINY, "Objectif " + target, Graphics.COLOR_LT_GRAY);

        // Validate.
        dc.setColor(0x2C8A55, Graphics.COLOR_TRANSPARENT);
        dc.fillRoundedRectangle(sc(97, w), sc(330, h), sc(260, w), sc(80, h), sc(40, w));
        text(dc, w / 2, sc(370, h), Graphics.FONT_SMALL, "Valider", Graphics.COLOR_WHITE);
    }

    private function round(dc as Dc, x as Number, y as Number, r as Number, color as Number, label as String) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x, y, r);
        text(dc, x, y, Graphics.FONT_LARGE, label, Graphics.COLOR_WHITE);
    }

    private function text(dc as Dc, x as Number, y as Number, font, str, color as Number) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(x, y, font, str, Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}

// Raw input delegate: a touch press must reach onTap with its coordinates (the behavior
// handlers turned every press into "select" and validated the set).
class ConfirmDelegate extends WatchUi.InputDelegate {
    private var _view as ConfirmView;
    private var _client as Client;
    private var _lastPress = -1000;

    function initialize(view as ConfirmView, client as Client) {
        InputDelegate.initialize();
        _view = view;
        _client = client;
    }

    // Touch: red minus, green plus, green Validate button.
    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        return press(evt);
    }

    // Some watches report a plain press only as a release: same action, once per press.
    function onRelease(evt as WatchUi.ClickEvent) as Boolean {
        return press(evt);
    }

    private function press(evt as WatchUi.ClickEvent) as Boolean {
        var now = System.getTimer();
        if (now - _lastPress < 300) {
            return true;
        }
        _lastPress = now;
        var xy = evt.getCoordinates();
        var size = System.getDeviceSettings().screenHeight;
        var x = xy[0] * REF / size;
        var y = xy[1] * REF / size;
        if (y > 315) {
            validate();
        } else if (y > 140 && y < 270) {
            if (x < 150) {
                change(-1);
            } else if (x > 304) {
                change(1);
            }
        }
        return true;
    }

    private function validate() as Void {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        _client.confirmSet(_view.count);
    }

    private function change(d as Number) as Void {
        var n = _view.count + d;
        if (n >= 0 && n <= _view.target) {
            _view.count = n;
        }
        WatchUi.requestUpdate();
    }

    // Buttons: UP / DOWN change the count, START validates, BACK resumes the set.
    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_UP) {
            change(1);
        } else if (key == WatchUi.KEY_DOWN) {
            change(-1);
        } else if (key == WatchUi.KEY_ENTER) {
            validate();
        } else if (key == WatchUi.KEY_ESC) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            _client.resumeSet(_view.count);
        } else {
            return false;
        }
        return true;
    }

    // A swipe must not close the screen without validating.
    function onSwipe(evt as WatchUi.SwipeEvent) as Boolean {
        return true;
    }
}
