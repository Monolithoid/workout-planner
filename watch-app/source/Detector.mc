import Toybox.Lang;
import Toybox.Math;
import Toybox.Sensor;

// Counts repetitions from the wrist accelerometer. The signal is the distance between the
// acceleration magnitude and its slow average (gravity), smoothed; a rep is counted each time
// it rises above THRESHOLD, then must fall back below HALF the threshold and wait MIN_GAP
// samples before the next one. Values are first guesses, to be tuned on real sets.
const SAMPLE_RATE = 25;     // Hz
const THRESHOLD = 150.0;    // milli-g above the baseline
const MIN_GAP = 30;         // samples between two reps (1.2 s)
const SLOW = 0.02;          // baseline smoothing (about 2 s)
const FAST = 0.35;          // signal smoothing (about 0.1 s)

class Detector {
    private var _onRep;     // Method called with no argument for each rep
    private var _on = false;
    private var _base = 0.0;
    private var _smooth = 0.0;
    private var _armed = true;
    private var _gap = 0;
    private var _primed = false;

    function initialize(onRep) {
        _onRep = onRep;
    }

    function start() as Void {
        if (_on) {
            return;
        }
        reset();
        try {
            Sensor.registerSensorDataListener(method(:onData), {
                :period => 1,
                :accelerometer => { :enabled => true, :sampleRate => SAMPLE_RATE }
            });
            _on = true;
        } catch (e) {
            _on = false;  // no accelerometer: the user counts by hand on the confirmation screen
        }
    }

    function stop() as Void {
        if (_on) {
            Sensor.unregisterSensorDataListener();
            _on = false;
        }
    }

    function reset() as Void {
        _primed = false;
        _armed = true;
        _gap = MIN_GAP;
        _smooth = 0.0;
    }

    function onData(data as Sensor.SensorData) as Void {
        var a = data.accelerometerData;
        if (a == null) {
            return;
        }
        var xs = a.x;
        var ys = a.y;
        var zs = a.z;
        for (var i = 0; i < xs.size(); i += 1) {
            if (feed(xs[i], ys[i], zs[i])) {
                _onRep.invoke();
            }
        }
    }

    // One sample in milli-g. Returns true when a rep has just been completed.
    function feed(x as Number, y as Number, z as Number) as Boolean {
        var mag = Math.sqrt((x * x + y * y + z * z).toFloat());
        if (!_primed) {
            _base = mag;
            _primed = true;
        }
        _base += SLOW * (mag - _base);
        var d = mag - _base;
        if (d < 0) {
            d = -d;
        }
        _smooth += FAST * (d - _smooth);
        _gap += 1;

        if (_armed && _smooth > THRESHOLD && _gap >= MIN_GAP) {
            _armed = false;
            _gap = 0;
            return true;
        }
        if (!_armed && _smooth < THRESHOLD / 2) {
            _armed = true;
        }
        return false;
    }
}
