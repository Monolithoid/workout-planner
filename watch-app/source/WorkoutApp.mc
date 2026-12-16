import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class WorkoutApp extends Application.AppBase {
    var client as Client;

    function initialize() {
        AppBase.initialize();
        client = new Client();
    }

    function getInitialView() {
        return [new MainView(client), new MainDelegate(client)];
    }

    function onStart(state) {
        client.start();
    }

    function onStop(state) {
        client.stop();
    }

    function onSettingsChanged() {
        client.settingsChanged();
    }
}
