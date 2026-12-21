import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

// Swipe up from the main screen: everything about the current exercise and set (during a
// rest: the one to prepare). Swipe up again for more, swipe down or BACK to return.
class InfoView extends WatchUi.View {
    var page as Number = 0;
    var pages as Number = 1;
    private var _client as Client;

    function initialize(client as Client) {
        View.initialize();
        _client = client;
    }

    function onUpdate(dc as Dc) as Void {
        var w = dc.getWidth();
        var h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();

        var font = Graphics.FONT_XTINY;
        var lines = content(dc, font, w * 75 / 100);
        var step = dc.getFontHeight(font);
        var perPage = h * 70 / 100 / step;
        pages = (lines.size() + perPage - 1) / perPage;
        if (pages < 1) {
            pages = 1;
        }
        if (page >= pages) {
            page = pages - 1;
        }
        var y = h * 15 / 100;
        for (var i = page * perPage; i < lines.size() && i < (page + 1) * perPage; i += 1) {
            dc.setColor(lines[i][1], Graphics.COLOR_TRANSPARENT);
            dc.drawText(w / 2, y, font, lines[i][0], Graphics.TEXT_JUSTIFY_CENTER);
            y += step;
        }
        if (pages > 1) {
            dc.setColor(Graphics.COLOR_LT_GRAY, Graphics.COLOR_TRANSPARENT);
            dc.drawText(w / 2, h * 87 / 100, font, (page + 1) + "/" + pages, Graphics.TEXT_JUSTIFY_CENTER);
        }
    }

    // Lines as [text, color].
    private function content(dc as Dc, font, width as Number) as Array {
        var out = [];
        var s = _client.state;
        if (s == null || s["phase"].equals("finished")) {
            add(dc, out, "Seance terminee", font, width, Graphics.COLOR_WHITE);
            return out;
        }
        var next = s["next"];
        var resting = s["phase"].equals("rest") && next instanceof Dictionary;
        var focus = resting ? next : s;
        var set = resting ? next : { "reps" => s["targetReps"], "durationSec" => s["targetDurationSec"], "loadKg" => s["loadKg"] };

        add(dc, out, focus["exerciseName"] + " - " + focus["exerciseNumber"] + "/" + s["exerciseCount"], font, width, Graphics.COLOR_LT_GRAY);
        add(dc, out, "Serie " + focus["setNumber"] + "/" + focus["setCount"], font, width, Graphics.COLOR_WHITE);
        add(dc, out, fmtSet(set), font, width, Graphics.COLOR_WHITE);
        add(dc, out, focus["note"], font, width, COLOR_REST);
        var sameExercise = focus["exerciseNumber"] == s["exerciseNumber"];
        add(dc, out, sameExercise ? s["cue"] : next["cue"], font, width, Graphics.COLOR_WHITE);
        if (!resting) {
            if (s["restSec"] != null) {
                add(dc, out, "Repos apres : " + fmtTime(s["restSec"]), font, width, Graphics.COLOR_LT_GRAY);
            }
            if (next instanceof Dictionary && next["exerciseNumber"] == s["exerciseNumber"]) {
                add(dc, out, "Puis : " + fmtSet(next), font, width, Graphics.COLOR_LT_GRAY);
            }
        }
        return out;
    }

    private function add(dc as Dc, out as Array, str, font, width as Number, color as Number) as Void {
        if (str == null) {
            return;
        }
        var lines = wrapText(dc, str, font, width);
        for (var i = 0; i < lines.size(); i += 1) {
            out.add([lines[i], color]);
        }
    }
}

class InfoDelegate extends WatchUi.BehaviorDelegate {
    private var _view as InfoView;

    function initialize(view as InfoView) {
        BehaviorDelegate.initialize();
        _view = view;
    }

    // Swipe up: next page.
    function onNextPage() as Boolean {
        if (_view.page + 1 < _view.pages) {
            _view.page += 1;
            WatchUi.requestUpdate();
        }
        return true;
    }

    // Swipe down: previous page, then back to the main screen.
    function onPreviousPage() as Boolean {
        if (_view.page > 0) {
            _view.page -= 1;
            WatchUi.requestUpdate();
        } else {
            WatchUi.popView(WatchUi.SLIDE_DOWN);
        }
        return true;
    }
}
