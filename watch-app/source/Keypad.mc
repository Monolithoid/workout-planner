import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Numeric keypad in the style of the Garmin keyboard: typed digits and a red cursor on top,
// a red delete key, a thin-ruled 3 x 3 grid (1-9), the 0 below, and a green check to confirm.
// All coordinates are given for a 454 px screen (Venu 3) and scaled to the real one.
const REF = 454;
const CODE_LENGTH = 6;
const HEADER_LINE = 108;
const GRID_X = 45;
const GRID_Y = 114;
const CELL_W = 114;
const CELL_H = 91;
const ZERO_Y = 414;
const CHECK_X = 392;

function sc(v as Number, size as Number) as Number {
    return v * size / REF;
}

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

        // Typed digits and the red cursor.
        var tx = sc(70, w);
        var ty = sc(85, h);
        dc.drawText(tx, ty, Graphics.FONT_MEDIUM, code, Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
        var cx = tx + dc.getTextWidthInPixels(code, Graphics.FONT_MEDIUM) + sc(3, w);
        dc.setColor(Graphics.COLOR_RED, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(3);
        dc.drawLine(cx, sc(66, h), cx, sc(104, h));

        // Delete key: red arrow-shaped tag with a black cross.
        dc.fillPolygon([
            [sc(344, w), sc(85, h)], [sc(357, w), sc(72, h)], [sc(386, w), sc(72, h)],
            [sc(386, w), sc(98, h)], [sc(357, w), sc(98, h)]
        ]);
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(2);
        dc.drawLine(sc(364, w), sc(78, h), sc(378, w), sc(92, h));
        dc.drawLine(sc(378, w), sc(78, h), sc(364, w), sc(92, h));

        // Rules.
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(2);
        dc.drawLine(0, sc(HEADER_LINE, h), w, sc(HEADER_LINE, h));
        dc.setPenWidth(1);
        for (var r = 1; r < 3; r += 1) {
            var ly = sc(GRID_Y + r * CELL_H, h);
            dc.drawLine(sc(GRID_X, w), ly, sc(GRID_X + 3 * CELL_W, w), ly);
        }
        for (var r = 0; r < 3; r += 1) {
            for (var c = 1; c < 3; c += 1) {
                var lx = sc(GRID_X + c * CELL_W, w);
                dc.drawLine(lx, sc(GRID_Y + r * CELL_H + 8, h), lx, sc(GRID_Y + (r + 1) * CELL_H - 8, h));
            }
        }

        // Digits.
        for (var k = 0; k < 9; k += 1) {
            dc.drawText(
                sc(GRID_X + (k % 3) * CELL_W + CELL_W / 2, w),
                sc(GRID_Y + (k / 3) * CELL_H + CELL_H / 2, h),
                Graphics.FONT_MEDIUM, (k + 1).toString(),
                Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
        }
        dc.drawText(w / 2, sc(ZERO_Y, h), Graphics.FONT_MEDIUM, "0",
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);

        // Green check, grey until the code is complete.
        dc.setColor((code.length() == CODE_LENGTH) ? Graphics.COLOR_GREEN : Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(4);
        dc.drawLine(sc(402, w), sc(228, h), sc(414, w), sc(240, h));
        dc.drawLine(sc(414, w), sc(240, h), sc(438, w), sc(214, h));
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
        var ds = System.getDeviceSettings();
        var x = xy[0] * REF / ds.screenWidth;
        var y = xy[1] * REF / ds.screenHeight;
        var code = _view.code;

        if (y < HEADER_LINE) {
            if (x >= 325 && code.length() > 0) {
                _view.code = code.substring(0, code.length() - 1);
            }
        } else if (x >= CHECK_X && y >= 185 && y < 270) {
            if (code.length() == CODE_LENGTH) {
                WatchUi.popView(WatchUi.SLIDE_DOWN);
                _client.codeEntered(code);
                return true;
            }
        } else if (x >= GRID_X && x < GRID_X + 3 * CELL_W && y >= GRID_Y && y < GRID_Y + 3 * CELL_H) {
            add((y - GRID_Y) / CELL_H * 3 + (x - GRID_X) / CELL_W + 1);
        } else if (x >= GRID_X + CELL_W && x < GRID_X + 2 * CELL_W && y >= GRID_Y + 3 * CELL_H && y < 452) {
            add(0);
        }
        WatchUi.requestUpdate();
        return true;
    }

    private function add(digit as Number) as Void {
        if (_view.code.length() < CODE_LENGTH) {
            _view.code += digit.toString();
        }
    }
}
