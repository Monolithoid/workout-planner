import Toybox.System;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Numeric keypad (3 x 4) for the 6-digit pairing code. Keys: 1-9, delete, 0, cancel.
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "<", "0", "x"];

class KeypadView extends WatchUi.View {
    var code = "";

    function initialize() {
        View.initialize();
    }

    function onUpdate(dc as Dc) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();

        // Typed digits, then underscores up to 6.
        var shown = "";
        for (var i = 0; i < 6; i += 1) {
            shown += (i < code.length()) ? code.substring(i, i + 1) : "_";
            shown += " ";
        }
        dc.drawText(w / 2, h * 13 / 100, Graphics.FONT_MEDIUM, shown,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        var cw = w * 60 / 100 / 3;
        var ch = h * 66 / 100 / 4;
        for (var k = 0; k < 12; k += 1) {
            var cx = w * 20 / 100 + (k % 3) * cw + cw / 2;
            var cy = h * 24 / 100 + (k / 3) * ch + ch / 2;
            dc.drawText(cx, cy, Graphics.FONT_LARGE, KEYS[k],
                Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
    }
}

class KeypadDelegate extends WatchUi.BehaviorDelegate {
    private var _view as KeypadView;
    private var _client as Client;

    function initialize(view as KeypadView, client as Client) {
        BehaviorDelegate.initialize();
        _view = view;
        _client = client;
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var xy = evt.getCoordinates();
        var w = System.getDeviceSettings().screenWidth;
        var h = System.getDeviceSettings().screenHeight;
        var gx = w * 20 / 100;
        var gy = h * 24 / 100;
        var gw = w * 60 / 100;
        var gh = h * 66 / 100;
        if (xy[0] < gx || xy[0] >= gx + gw || xy[1] < gy || xy[1] >= gy + gh) {
            return true;
        }
        var col = (xy[0] - gx) * 3 / gw;
        var row = (xy[1] - gy) * 4 / gh;
        var key = KEYS[row * 3 + col];
        if (key.equals("<")) {
            if (_view.code.length() > 0) {
                _view.code = _view.code.substring(0, _view.code.length() - 1);
            }
        } else if (key.equals("x")) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            return true;
        } else if (_view.code.length() < 6) {
            _view.code += key;
            if (_view.code.length() == 6) {
                var code = _view.code;
                WatchUi.popView(WatchUi.SLIDE_DOWN);
                _client.codeEntered(code);
                return true;
            }
        }
        WatchUi.requestUpdate();
        return true;
    }
}
