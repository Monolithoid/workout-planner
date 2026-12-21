import { describe, expect, it } from "vitest";
import { applyEvent, averageHeartRate, createSession, tick, view } from "../src/index.js";
import type { SessionEvent, SessionState, Workout } from "../src/index.js";

const T0 = 1_000_000;
const workout: Workout = {
  exercises: [
    { name: "Dips", sets: [{ reps: 3, restSec: 120 }, { reps: 2, restSec: 60, loadKg: 10 }] },
    { name: "Pull-over", sets: [{ reps: 2, restSec: 90, note: "20 crunchs" }] },
  ],
};

function run(state: SessionState, ...events: [SessionEvent, number][]): SessionState {
  return events.reduce((s, [e, t]) => applyEvent(s, e, t), state);
}

describe("createSession", () => {
  it("starts ready on the first set", () => {
    const s = createSession(workout);
    expect(s.phase).toBe("ready");
    expect(s.revision).toBe(0);
    expect(view(s, T0).exerciseName).toBe("Dips");
  });
  it("rejects unplayable workouts", () => {
    expect(() => createSession({ exercises: [] })).toThrow();
    expect(() => createSession({ exercises: [{ name: "x", sets: [] }] })).toThrow();
    expect(() => createSession({ exercises: [{ name: "x", sets: [{ reps: 0, restSec: 10 }] }] })).toThrow();
  });
});

describe("set flow", () => {
  it("ends the set on target reps and starts the rest automatically", () => {
    const s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 3 }, T0 + 5000]);
    expect(s.phase).toBe("rest");
    expect(s.completed).toEqual([{ exerciseIndex: 0, setIndex: 0, targetReps: 3, reps: 3, endedBy: "target", startedAt: T0, endedAt: T0 + 5000 }]);
    expect(view(s, T0 + 5000).restRemainingSec).toBe(120);
    expect(view(s, T0 + 5000).nextUp).toBe("Dips · série 2/2");
  });

  it("describes the set to prepare during a rest, even in the next exercise", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "set_finished" }, T0]);
    expect(view(s, T0).next).toMatchObject({ exerciseNumber: 1, setNumber: 2, reps: 2, loadKg: 10, note: null });
    s = run(s, [{ type: "rest_skipped" }, T0], [{ type: "set_started" }, T0], [{ type: "set_finished" }, T0]);
    expect(view(s, T0).next).toMatchObject({ exerciseName: "Pull-over", exerciseNumber: 2, setNumber: 1, note: "20 crunchs" });
    s = run(s, [{ type: "rest_skipped" }, T0]);
    expect(view(s, T0).next).toBeNull();
    expect(view(s, T0).restSec).toBe(90);
  });

  it("moves to the next set at the end of the rest and waits for the start", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 3 }, T0]);
    s = tick(s, T0 + 119_999);
    expect(s.phase).toBe("rest");
    s = tick(s, T0 + 120_000);
    expect(s.phase).toBe("ready");
    expect(s.setIndex).toBe(1);
    expect(view(s, T0 + 120_000).loadKg).toBe(10);
  });

  it("tick is idempotent", () => {
    const s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 3 }, T0]);
    const a = tick(s, T0 + 200_000);
    expect(tick(a, T0 + 300_000)).toBe(a);
  });

  it("applies a late event after an expired rest (rest elapsed while offline)", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 3 }, T0]);
    s = applyEvent(s, { type: "set_started" }, T0 + 500_000);
    expect(s.phase).toBe("set");
    expect(s.setIndex).toBe(1);
  });

  it("finishes a set manually with fewer reps", () => {
    const s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 2 }, T0], [{ type: "set_finished" }, T0 + 1000]);
    expect(s.phase).toBe("rest");
    expect(s.completed[0]).toMatchObject({ reps: 2, targetReps: 3, endedBy: "manual" });
  });

  it("goes to the next exercise after the last set of an exercise", () => {
    let s = createSession(workout);
    s = run(s, [{ type: "set_started" }, T0], [{ type: "rep", total: 3 }, T0], [{ type: "rest_skipped" }, T0]);
    s = run(s, [{ type: "set_started" }, T0], [{ type: "rep", total: 2 }, T0], [{ type: "rest_skipped" }, T0]);
    expect(s.exerciseIndex).toBe(1);
    expect(s.setIndex).toBe(0);
    expect(view(s, T0).exerciseName).toBe("Pull-over");
    expect(view(s, T0).note).toBe("20 crunchs");
  });

  it("finishes after the last set with no rest", () => {
    let s = createSession({ exercises: [{ name: "A", sets: [{ reps: 1, restSec: 30 }] }] });
    s = run(s, [{ type: "set_started" }, T0], [{ type: "rep", total: 1 }, T0]);
    expect(s.phase).toBe("finished");
    expect(view(s, T0).restRemainingSec).toBeNull();
  });
});

describe("idempotence and corrections", () => {
  it("a resent rep total never counts twice", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 2 }, T0]);
    const rev = s.revision;
    s = applyEvent(s, { type: "rep", total: 2 }, T0 + 10);
    expect(s.reps).toBe(2);
    expect(s.revision).toBe(rev);
  });
  it("a stale lower total is ignored; a correction lowers it", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 2 }, T0]);
    s = applyEvent(s, { type: "rep", total: 1 }, T0);
    expect(s.reps).toBe(2);
    s = applyEvent(s, { type: "rep_corrected", total: 1 }, T0);
    expect(s.reps).toBe(1);
  });
  it("a correction up to the target ends the set", () => {
    const s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep_corrected", total: 3 }, T0]);
    expect(s.phase).toBe("rest");
  });
  it("a correction past the target keeps the extra reps", () => {
    const s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep_corrected", total: 5 }, T0]);
    expect(s.phase).toBe("rest");
    expect(s.completed[0]?.reps).toBe(5);
  });
  it("events that do not fit the phase change nothing", () => {
    const s = createSession(workout);
    for (const e of [{ type: "rep", total: 1 }, { type: "set_finished" }, { type: "rest_skipped" }, { type: "resume" }] as SessionEvent[]) {
      expect(applyEvent(s, e, T0)).toBe(s);
    }
  });
});

describe("pause", () => {
  it("freezes the rest countdown and resumes with the remaining time", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 3 }, T0]);
    s = applyEvent(s, { type: "pause" }, T0 + 20_000);
    expect(view(s, T0 + 20_000).restRemainingSec).toBe(100);
    expect(view(s, T0 + 900_000).restRemainingSec).toBe(100);
    expect(tick(s, T0 + 900_000)).toBe(s);
    s = applyEvent(s, { type: "resume" }, T0 + 900_000);
    expect(view(s, T0 + 900_000).restRemainingSec).toBe(100);
    expect(tick(s, T0 + 900_000 + 100_000).phase).toBe("ready");
  });
  it("ignores reps while paused in a set", () => {
    let s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "pause" }, T0]);
    s = applyEvent(s, { type: "rep", total: 1 }, T0);
    expect(s.reps).toBe(0);
    s = run(s, [{ type: "resume" }, T0], [{ type: "rep", total: 1 }, T0]);
    expect(s.reps).toBe(1);
  });
});

describe("finish and heart rate", () => {
  it("workout_finished keeps the partial set", () => {
    const s = run(createSession(workout), [{ type: "set_started" }, T0], [{ type: "rep", total: 2 }, T0], [{ type: "workout_finished" }, T0]);
    expect(s.phase).toBe("finished");
    expect(s.completed[0]).toMatchObject({ reps: 2, endedBy: "workout_finished" });
  });
  it("ignores everything once finished", () => {
    const s = run(createSession(workout), [{ type: "workout_finished" }, T0]);
    expect(applyEvent(s, { type: "set_started" }, T0)).toBe(s);
  });
  it("tracks last, max and average heart rate", () => {
    const s = run(createSession(workout), [{ type: "heart_rate", bpm: 100 }, T0], [{ type: "heart_rate", bpm: 140 }, T0], [{ type: "heart_rate", bpm: 120 }, T0], [{ type: "heart_rate", bpm: -5 }, T0]);
    expect(s.heartRate).toMatchObject({ last: 120, max: 140, count: 3 });
    expect(averageHeartRate(s)).toBe(120);
  });
});

describe("purity", () => {
  it("never mutates its input and survives a JSON round trip", () => {
    const s = createSession(workout);
    const snapshot = JSON.stringify(s);
    const next = applyEvent(s, { type: "set_started" }, T0);
    expect(JSON.stringify(s)).toBe(snapshot);
    const restored = JSON.parse(JSON.stringify(next)) as SessionState;
    expect(applyEvent(restored, { type: "rep", total: 1 }, T0).reps).toBe(1);
  });
});

describe("heart rate samples and set times", () => {
  it("keeps one sample every 4 s and the start and end of each set", () => {
    let s = createSession(workout);
    s = run(s, [{ type: "set_started" }, T0]);
    s = run(s, [{ type: "heart_rate", bpm: 100 }, T0 + 1000], [{ type: "heart_rate", bpm: 110 }, T0 + 2000], [{ type: "heart_rate", bpm: 120 }, T0 + 5000]);
    expect(s.hrSamples).toEqual([[T0 + 1000, 100], [T0 + 5000, 120]]);
    expect(s.heartRate.count).toBe(3); // the stats still use every value
    s = run(s, [{ type: "set_finished" }, T0 + 9000]);
    expect(s.completed[0]).toMatchObject({ startedAt: T0, endedAt: T0 + 9000 });
    expect(s.setStartedAt).toBeNull();
  });
});

describe("timed set", () => {
  const timed: Workout = { exercises: [{ name: "Plank", sets: [{ reps: 1, durationSec: 30, restSec: 45 }, { reps: 1, durationSec: 30, restSec: 45 }] }] };
  const started = () => run(createSession(timed), [{ type: "set_started" }, T0]);

  it("counts down from the start and stays there at zero until the user confirms", () => {
    const s = started();
    expect(view(s, T0).targetDurationSec).toBe(30);
    expect(view(s, T0 + 10_000).effortRemainingSec).toBe(20);
    const late = tick(s, T0 + 90_000);
    expect(late.phase).toBe("set");
    expect(view(late, T0 + 90_000).effortRemainingSec).toBe(0);
  });
  it("ends on confirmation, counted as one done set, then rests", () => {
    const s = run(started(), [{ type: "set_finished" }, T0 + 31_000]);
    expect(s.phase).toBe("rest");
    expect(s.completed[0]).toMatchObject({ reps: 1, endedBy: "manual" });
  });
  it("ignores reps, and keeps the remaining time through a pause", () => {
    const s = run(started(), [{ type: "rep", total: 1 }, T0 + 1000], [{ type: "pause" }, T0 + 10_000]);
    expect(s.phase).toBe("set");
    expect(view(s, T0 + 50_000).effortRemainingSec).toBe(20);
    const r = run(s, [{ type: "resume" }, T0 + 50_000]);
    expect(view(r, T0 + 55_000).effortRemainingSec).toBe(15);
  });
  it("a normal set has no timer", () => {
    expect(view(createSession(workout), T0).effortRemainingSec).toBeNull();
  });
});
