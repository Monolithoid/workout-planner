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

class ConfirmDelegate extends WatchUi.BehaviorDelegate {
    private var _view as ConfirmView;
    private var _client as Client;

    function initialize(view as ConfirmView, client as Client) {
        BehaviorDelegate.initialize();
        _view = view;
        _client = client;
    }

    // START button: validate.
    function onSelect() as Boolean {
        validate();
        return true;
    }

    // Touch: red minus, green plus, green Validate button.
    function onTap(evt as WatchUi.ClickEvent) as Boolean {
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

    function onPreviousPage() as Boolean {
        if (_view.count < _view.target) {
            _view.count += 1;
        }
        WatchUi.requestUpdate();
        return true;
    }

    function onNextPage() as Boolean {
        if (_view.count > 0) {
            _view.count -= 1;
        }
        WatchUi.requestUpdate();
        return true;
    }

    // BACK: the set was not over, keep counting.
    function onBack() as Boolean {
        _client.resumeSet(_view.count);
        return false;
    }
}
