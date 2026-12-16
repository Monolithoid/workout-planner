import Toybox.Lang;
import Toybox.WatchUi;

class CodeDelegate extends WatchUi.TextPickerDelegate {
    private var _client as Client;

    function initialize(client as Client) {
        TextPickerDelegate.initialize();
        _client = client;
    }

    function onTextEntered(text as String, changed as Boolean) as Boolean {
        _client.codeEntered(text);
        return true;
    }

    function onCancel() as Boolean {
        return true;
    }
}
