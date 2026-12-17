import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

// Scrollable list of workouts as rounded cards (round icon, name, summary), like a Garmin glance.
// Coordinates are for a 454 px screen (see Keypad.mc, `sc`).
const CARD_X = 24;
const CARD_W = 430;
const CARD_H = 110;
const CARD_STEP = 122;
const LIST_TOP = 70;
const CARD_BG = [0x3A1E24, 0x1B2F45, 0x1E3A2A, 0x33244A];
const ICON_BG = [0x55303A, 0x2A4766, 0x2C5A42, 0x4C3A70];
const ICON_FG = [0xE0485A, 0x3C8CE0, 0x3CC08A, 0x9A7CF0];

class WorkoutListView extends WatchUi.View {
    var offset = 0;  // scroll, in reference pixels
    private var _items;

    function initialize(items) {
        View.initialize();
        _items = items;
    }

    function maxOffset() as Number {
        var m = _items.size() * CARD_STEP - (REF - LIST_TOP) + 24;
        return (m > 0) ? m : 0;
    }

    function scrollBy(d as Number) as Void {
        offset += d;
        if (offset < 0) { offset = 0; }
        if (offset > maxOffset()) { offset = maxOffset(); }
        WatchUi.requestUpdate();
    }

    // Index of the card under a point (reference coordinates), or -1.
    function cardAt(y as Number) as Number {
        if (y < LIST_TOP) { return -1; }
        var rel = y - LIST_TOP + offset;
        var i = rel / CARD_STEP;
        return (rel % CARD_STEP < CARD_H && i < _items.size()) ? i : -1;
    }

    // Card closest to the middle of the screen (START button), whatever the number of cards.
    function middleCard() as Number {
        var i = (offset + REF / 2 - LIST_TOP - CARD_H / 2 + CARD_STEP / 2) / CARD_STEP;
        if (i < 0) { i = 0; }
        if (i > _items.size() - 1) { i = _items.size() - 1; }
        return i;
    }

    function idOf(i as Number) {
        return _items[i]["id"];
    }

    function onUpdate(dc as Dc) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();

        for (var i = 0; i < _items.size(); i += 1) {
            var top = LIST_TOP + i * CARD_STEP - offset;
            if (top + CARD_H < 0 || top > REF) { continue; }
            var c = i % 4;
            var x = sc(CARD_X, w);
            var y = sc(top, h);
            dc.setColor(CARD_BG[c], Graphics.COLOR_TRANSPARENT);
            dc.fillRoundedRectangle(x, y, sc(CARD_W, w), sc(CARD_H, h), sc(CARD_H / 2, w));

            // Round icon with a small dumbbell.
            var ix = sc(CARD_X + 58, w);
            var iy = sc(top + CARD_H / 2, h);
            dc.setColor(ICON_BG[c], Graphics.COLOR_TRANSPARENT);
            dc.fillCircle(ix, iy, sc(40, w));
            dc.setColor(ICON_FG[c], Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(ix - sc(18, w), iy - sc(3, h), sc(36, w), sc(6, h));
            dc.fillRoundedRectangle(ix - sc(24, w), iy - sc(15, h), sc(9, w), sc(30, h), sc(3, w));
            dc.fillRoundedRectangle(ix + sc(15, w), iy - sc(15, h), sc(9, w), sc(30, h), sc(3, w));

            var tx = sc(CARD_X + 116, w);
            dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_TRANSPARENT);
            dc.drawText(tx, sc(top + 38, h), Graphics.FONT_SMALL, fit(dc, _items[i]["n"], sc(270, w)),
                Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
            var sub = summary(_items[i]);
            if (sub != null) {
                dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
                dc.drawText(tx, sc(top + 78, h), Graphics.FONT_XTINY, sub,
                    Graphics.TEXT_JUSTIFY_LEFT | Graphics.TEXT_JUSTIFY_VCENTER);
            }
        }

        // Fixed title over the cards that scroll up.
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.fillRectangle(0, 0, w, sc(LIST_TOP - 6, h));
        dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.drawText(w / 2, sc(36, h), Graphics.FONT_XTINY, "Seances", Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }

    private function summary(item) {
        if (item["e"] == null || item["s"] == null) { return null; }
        return item["e"].toString() + " exos · " + item["s"].toString() + " series";
    }

    // Cut a name that is too wide and end it with "...".
    private function fit(dc as Dc, text, maxWidth as Number) {
        var s = text;
        while (s.length() > 1 && dc.getTextWidthInPixels(s, Graphics.FONT_SMALL) > maxWidth) {
            s = s.substring(0, s.length() - 1);
            if (dc.getTextWidthInPixels(s + "...", Graphics.FONT_SMALL) <= maxWidth) {
                return s + "...";
            }
        }
        return s;
    }
}

// Raw input delegate: on the real watch a touch press reached the behavior handlers as
// "select" without coordinates, so every press chose the middle card.
class WorkoutListDelegate extends WatchUi.InputDelegate {
    private var _view as WorkoutListView;
    private var _client as Client;
    private var _lastY = 0;
    private var _startY = 0;
    private var _moved = false;  // the finger scrolled during this press: it is not a tap
    private var _done = false;   // a card was chosen: ignore the other touch events of the same press

    function initialize(view as WorkoutListView, client as Client) {
        InputDelegate.initialize();
        _view = view;
        _client = client;
    }

    // Finger drag scrolls the list. A press released almost where it started is a tap: some
    // watches send only drag events for it, so the card is chosen here too.
    function onDrag(evt as WatchUi.DragEvent) as Boolean {
        var y = evt.getCoordinates()[1];
        var type = evt.getType();
        if (type == WatchUi.DRAG_TYPE_START) {
            _startY = y;
            _moved = false;
        } else if (type == WatchUi.DRAG_TYPE_CONTINUE) {
            var away = y - _startY;
            if (away < 0) { away = -away; }
            if (away >= System.getDeviceSettings().screenHeight / 30) { _moved = true; }
            _view.scrollBy((_lastY - y) * REF / System.getDeviceSettings().screenHeight);
        } else if (type == WatchUi.DRAG_TYPE_STOP) {
            var moved = y - _startY;
            if (moved < 0) { moved = -moved; }
            if (moved < System.getDeviceSettings().screenHeight / 30) {
                choose(_view.cardAt(y * REF / System.getDeviceSettings().screenHeight));
            }
        }
        _lastY = y;
        return true;
    }

    // On the real watch a press without any movement may arrive only as a release or a hold
    // (no tap, no drag): choose the card under the finger unless the press scrolled.
    function onRelease(evt as WatchUi.ClickEvent) as Boolean {
        if (!_moved) {
            choose(_view.cardAt(evt.getCoordinates()[1] * REF / System.getDeviceSettings().screenHeight));
        }
        _moved = false;
        return true;
    }

    function onHold(evt as WatchUi.ClickEvent) as Boolean {
        choose(_view.cardAt(evt.getCoordinates()[1] * REF / System.getDeviceSettings().screenHeight));
        return true;
    }

    function onSwipe(evt as WatchUi.SwipeEvent) as Boolean {
        return true;  // handled by onDrag; do not let a swipe close the list
    }

    function onTap(evt as WatchUi.ClickEvent) as Boolean {
        var y = evt.getCoordinates()[1] * REF / System.getDeviceSettings().screenHeight;
        choose(_view.cardAt(y));
        return true;
    }

    // Buttons: UP / DOWN scroll one card, START chooses the card closest to the middle, BACK closes.
    function onKey(evt as WatchUi.KeyEvent) as Boolean {
        var key = evt.getKey();
        if (key == WatchUi.KEY_DOWN) {
            _view.scrollBy(CARD_STEP);
        } else if (key == WatchUi.KEY_UP) {
            _view.scrollBy(-CARD_STEP);
        } else if (key == WatchUi.KEY_ENTER) {
            choose(_view.middleCard());
        } else if (key == WatchUi.KEY_ESC) {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            _client.listClosed(null);
        } else {
            return false;
        }
        return true;
    }

    private function choose(i as Number) as Void {
        if (i >= 0 && !_done) {
            _done = true;
            var id = _view.idOf(i);
            WatchUi.popView(WatchUi.SLIDE_DOWN);
            _client.listClosed(id);
        }
    }
}
