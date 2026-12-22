import Toybox.Lang;
import Toybox.Math;
import Toybox.Sensor;

// Counts repetitions from the wrist accelerometer. The signal is the distance between the
// acceleration magnitude and its slow average (gravity), smoothed; a rep is counted each time
// it rises above the threshold (120 - 10 x sensitivity milli-g; 5 gives 70), then must fall back below HALF the threshold and wait the minimum
// gap (set on the site, 1.2 s by default) before the next one. Values are first guesses, to be tuned on real sets.
const SAMPLE_RATE = 25;     // Hz
const THRESHOLD_STEP = 10.0; // milli-g of threshold per sensitivity step
const THRESHOLD_TOP = 120.0; // threshold at sensitivity 0
const SLOW = 0.02;          // baseline smoothing (about 2 s)
const FAST = 0.5;           // signal smoothing (about 0.1 s)

class Detector {
    var samples = 0;        // samples received since start (0 = the sensor sends nothing)
    var level = 0;          // current smoothed signal, milli-g
    var error = null;       // why the sensor could not start
    var peaksPerRep = 2;    // bumps that make one rep (the way up and the way down both show), set on the site
    var gapDs = 12;         // shortest time between two reps, tenths of a second, set on the site
    var sensitivity = 5;    // 1 (least) to 9 (most), set on the site
    private var _onRep;     // Method called with no argument for each rep
    var recorder = null;    // debug mode: receives every sample
    private var _on = false;
    private var _base = 0.0;
    private var _smooth = 0.0;
    private var _armed = true;
    private var _gap = 0;
    private var _peaks = 0;     // bumps seen since the last rep
    private var _primed = false;

    function initialize(onRep) {
        _onRep = onRep;
    }

    function start() as Void {
        if (_on) {
            return;
        }
        reset();
        samples = 0;
        error = null;
        try {
            Sensor.registerSensorDataListener(method(:onData), {
                :period => 1,
                :accelerometer => { :enabled => true, :sampleRate => SAMPLE_RATE }
            });
            _on = true;
        } catch (e) {
            _on = false;  // no accelerometer: the user counts by hand on the confirmation screen
            error = e.getErrorMessage();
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
        _gap = 1000;
        _peaks = 0;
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
            var rep = feed(xs[i], ys[i], zs[i]);
            if (recorder != null) {
                recorder.add(xs[i], ys[i], zs[i], rep);
            }
            if (rep) {
                _onRep.invoke();
            }
        }
    }

    function threshold() as Float {
        return THRESHOLD_TOP - THRESHOLD_STEP * sensitivity;
    }

    function isOn() as Boolean {
        return _on;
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

        var threshold = threshold();
        samples += 1;
        level = _smooth.toNumber();
        if (_armed && _smooth > threshold && _gap * 10 >= gapDs * SAMPLE_RATE) {
            _armed = false;
            _gap = 0;
            _peaks += 1;
            if (_peaks >= peaksPerRep) {
                _peaks = 0;
                return true;
            }
            return false;
        }
        if (!_armed && _smooth < threshold / 2) {
            _armed = true;
        }
        return false;
    }
}
