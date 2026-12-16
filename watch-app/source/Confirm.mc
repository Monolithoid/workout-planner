import Toybox.Graphics;
import Toybox.Lang;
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
        text(dc, w / 2, h * 18 / 100, Graphics.FONT_SMALL, "Serie finie. Reps ?", Graphics.COLOR_LT_GRAY);
        text(dc, w / 2, h / 2, Graphics.FONT_NUMBER_THAI_HOT, count.toString(), Graphics.COLOR_WHITE);
        text(dc, w / 2, h * 72 / 100, Graphics.FONT_XTINY, "Haut/Bas : corriger (objectif " + target + ")", Graphics.COLOR_LT_GRAY);
        text(dc, w / 2, h * 84 / 100, Graphics.FONT_XTINY, "Appui : valider", Graphics.COLOR_GREEN);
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

    function onSelect() as Boolean {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        _client.confirmSet(_view.count);
        return true;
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
