import Toybox.Lang;

// Detection debug mode (turned on by an admin on the site): keeps the accelerometer samples of
// each set, cut into pieces of a few seconds, until the server has them.
const PIECE_SAMPLES = 100;  // 4 s at 25 Hz: about 2 KB of JSON
const MAX_PIECES = 30;      // 2 minutes waiting at most (memory)

class Recorder {
    var pieces = [];        // waiting to be uploaded, oldest first
    var detected = 0;       // reps the detector counted in the set being recorded
    private var _head = null;   // fields shared by the pieces of the current set, null when idle
    private var _data = [];
    private var _reps = [];
    private var _count = 0;     // samples of the current set
    private var _at = 0;        // index of the first sample of the piece being filled
    private var _index = 0;
    private var _dropped = 0;

    function recording() as Boolean {
        return _head != null;
    }

    function begin(key as String, sid as String, exercise as Number, set as Number, cfg as Dictionary) as Void {
        _head = { "set" => key, "sid" => sid, "e" => exercise, "s" => set, "cfg" => cfg };
        _data = [];
        _reps = [];
        _count = 0;
        _at = 0;
        _index = 0;
        _dropped = 0;
        detected = 0;
    }

    // One sample in milli-g; rep: the detector counted a rep on it.
    function add(x as Number, y as Number, z as Number, rep as Boolean) as Void {
        if (_head == null) {
            return;
        }
        _data.add(x);
        _data.add(y);
        _data.add(z);
        if (rep) {
            _reps.add(_count);
            detected += 1;
        }
        _count += 1;
        if (_count - _at >= PIECE_SAMPLES) {
            cut(null);
        }
    }

    // The set is over. confirmed: the count validated on the watch, null if it ended otherwise.
    function finish(confirmed, error) as Void {
        if (_head == null) {
            return;
        }
        cut({ "detected" => detected, "confirmed" => confirmed, "dropped" => _dropped, "error" => error });
        _head = null;
    }

    function clear() as Void {
        pieces = [];
        _head = null;
    }

    private function cut(end) as Void {
        var piece = { "set" => _head["set"], "sid" => _head["sid"], "e" => _head["e"], "s" => _head["s"], "cfg" => _head["cfg"],
            "i" => _index, "at" => _at, "d" => _data, "r" => _reps };
        if (end != null) {
            piece["end"] = end;
        }
        if (pieces.size() >= MAX_PIECES) {
            pieces = pieces.slice(1, null);
            _dropped += 1;
        }
        pieces.add(piece);
        _index += 1;
        _at = _count;
        _data = [];
        _reps = [];
    }
}
