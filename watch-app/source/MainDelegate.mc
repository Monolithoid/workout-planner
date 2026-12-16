import Toybox.Lang;
import Toybox.WatchUi;

class MainDelegate extends WatchUi.BehaviorDelegate {
    private var _client as Client;

    function initialize(client as Client) {
        BehaviorDelegate.initialize();
        _client = client;
    }

    // START button or tap: the main action of the current phase.
    function onSelect() as Boolean {
        _client.primary();
        WatchUi.requestUpdate();
        return true;
    }

    // Menu (long press): pause, finish the set, correct reps, end the workout.
    function onMenu() as Boolean {
        _client.showActions();
        WatchUi.requestUpdate();
        return true;
    }
}
