import Toybox.Lang;
import Toybox.WatchUi;

// Workout list: choosing an item starts that workout.
class ListDelegate extends WatchUi.Menu2InputDelegate {
    private var _client as Client;

    function initialize(client as Client) {
        Menu2InputDelegate.initialize();
        _client = client;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        _client.listClosed(item.getId());
    }

    function onBack() as Void {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        _client.listClosed(null);
    }
}

// Actions during a workout.
class ActionsDelegate extends WatchUi.Menu2InputDelegate {
    private var _client as Client;

    function initialize(client as Client) {
        Menu2InputDelegate.initialize();
        _client = client;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        WatchUi.popView(WatchUi.SLIDE_DOWN);
        _client.action(item.getId());
    }
}
