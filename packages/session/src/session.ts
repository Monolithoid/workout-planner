import type {
  CompletedSet,
  EndedBy,
  SessionEvent,
  SessionState,
  SessionView,
  UpcomingSet,
  Workout,
} from "./types.js";

/** Throws if the workout cannot be played. */
export function validateWorkout(workout: Workout): void {
  if (workout.exercises.length === 0) throw new Error("workout has no exercise");
  for (const ex of workout.exercises) {
    if (ex.sets.length === 0) throw new Error(`exercise "${ex.name}" has no set`);
    for (const s of ex.sets) {
      if (!Number.isInteger(s.reps) || s.reps < 1) throw new Error("reps must be a positive integer");
      if (!Number.isInteger(s.restSec) || s.restSec < 0) throw new Error("restSec must be >= 0");
      if (s.durationSec !== undefined && (!Number.isInteger(s.durationSec) || s.durationSec < 1)) throw new Error("durationSec must be a positive integer");
    }
  }
}

export function createSession(workout: Workout): SessionState {
  validateWorkout(workout);
  return {
    workout,
    phase: "ready",
    paused: false,
    exerciseIndex: 0,
    setIndex: 0,
    reps: 0,
    restEndsAt: null,
    restRemainingMs: null,
    completed: [],
    heartRate: { last: null, max: null, sum: 0, count: 0 },
    setStartedAt: null,
    hrSamples: [],
    revision: 0,
  };
}

/** Chart samples: at most one every 4 s, 3000 at most (over 3 hours). Stats use every value. */
const HR_SAMPLE_GAP_MS = 4000;
const HR_SAMPLE_MAX = 3000;

function bump(s: SessionState): SessionState {
  return { ...s, revision: s.revision + 1 };
}

function currentSet(s: SessionState) {
  return s.workout.exercises[s.exerciseIndex]?.sets[s.setIndex];
}

function isTimed(s: SessionState): boolean {
  return currentSet(s)?.durationSec !== undefined;
}

function isLastSet(s: SessionState): boolean {
  const lastEx = s.workout.exercises.length - 1;
  return s.exerciseIndex === lastEx && s.setIndex === (s.workout.exercises[lastEx]?.sets.length ?? 0) - 1;
}

function record(s: SessionState, endedBy: EndedBy, now: number): CompletedSet {
  const set = currentSet(s);
  const done: CompletedSet = {
    exerciseIndex: s.exerciseIndex,
    setIndex: s.setIndex,
    targetReps: set?.reps ?? 0,
    // A timed set has no count: it is done once, whatever the clock said.
    reps: set?.durationSec !== undefined ? set.reps : s.reps,
    endedBy,
  };
  if (set?.loadKg !== undefined) done.loadKg = set.loadKg;
  if (typeof s.setStartedAt === "number") {
    done.startedAt = s.setStartedAt;
    done.endedAt = now;
  }
  return done;
}

/** End the current set: rest if there is a next set, otherwise finished. */
function endSet(s: SessionState, now: number, endedBy: EndedBy): SessionState {
  const completed = [...s.completed, record(s, endedBy, now)];
  if (isLastSet(s)) {
    return bump({ ...s, completed, phase: "finished", paused: false, reps: 0, restEndsAt: null, restRemainingMs: null, setStartedAt: null, effortEndsAt: null, effortRemainingMs: null });
  }
  const restSec = currentSet(s)?.restSec ?? 0;
  return bump({
    ...s,
    completed,
    phase: "rest",
    reps: 0,
    restEndsAt: now + restSec * 1000,
    restRemainingMs: null,
    setStartedAt: null,
    effortEndsAt: null,
    effortRemainingMs: null,
  });
}

/** Move to the next set, which waits for the user to start it. */
function nextSet(s: SessionState): SessionState {
  const ex = s.workout.exercises[s.exerciseIndex];
  const sameExercise = ex !== undefined && s.setIndex + 1 < ex.sets.length;
  return bump({
    ...s,
    phase: "ready",
    exerciseIndex: sameExercise ? s.exerciseIndex : s.exerciseIndex + 1,
    setIndex: sameExercise ? s.setIndex + 1 : 0,
    reps: 0,
    restEndsAt: null,
    restRemainingMs: null,
  });
}

/** Time passing: a rest whose end time has been reached moves on. Idempotent. */
export function tick(s: SessionState, now: number): SessionState {
  if (s.phase === "rest" && !s.paused && s.restEndsAt !== null && now >= s.restEndsAt) {
    return nextSet(s);
  }
  return s;
}

/**
 * Apply one event at time `now` (epoch ms). Pure: returns a new state, or the
 * very same object when the event changes nothing (so the revision only moves
 * on real changes). Events that do not fit the current phase are ignored.
 */
export function applyEvent(state: SessionState, event: SessionEvent, now: number): SessionState {
  return reduce(tick(state, now), event, now);
}

function reduce(s: SessionState, event: SessionEvent, now: number): SessionState {
  if (s.phase === "finished") return s;

  switch (event.type) {
    case "heart_rate": {
      const bpm = event.bpm;
      if (!Number.isFinite(bpm) || bpm <= 0) return s;
      const hr = s.heartRate;
      const samples = s.hrSamples ?? [];
      const prev = samples[samples.length - 1];
      const keep = prev === undefined || (now - prev[0] >= HR_SAMPLE_GAP_MS && samples.length < HR_SAMPLE_MAX);
      return bump({
        ...s,
        hrSamples: keep ? [...samples, [now, bpm]] : samples,
        heartRate: { last: bpm, max: hr.max === null ? bpm : Math.max(hr.max, bpm), sum: hr.sum + bpm, count: hr.count + 1 },
      });
    }
    case "workout_finished": {
      const completed = s.phase === "set" && (s.reps > 0 || isTimed(s)) ? [...s.completed, record(s, "workout_finished", now)] : s.completed;
      return bump({ ...s, completed, phase: "finished", paused: false, reps: 0, restEndsAt: null, restRemainingMs: null, setStartedAt: null, effortEndsAt: null, effortRemainingMs: null });
    }
    case "pause": {
      if (s.paused || (s.phase !== "set" && s.phase !== "rest")) return s;
      if (s.phase === "set" && s.effortEndsAt != null) {
        return bump({ ...s, paused: true, effortRemainingMs: Math.max(0, s.effortEndsAt - now), effortEndsAt: null });
      }
      if (s.phase === "rest" && s.restEndsAt !== null) {
        return bump({ ...s, paused: true, restRemainingMs: Math.max(0, s.restEndsAt - now), restEndsAt: null });
      }
      return bump({ ...s, paused: true });
    }
    case "resume": {
      if (!s.paused) return s;
      if (s.phase === "rest" && s.restRemainingMs !== null) {
        return bump({ ...s, paused: false, restEndsAt: now + s.restRemainingMs, restRemainingMs: null });
      }
      if (s.phase === "set" && s.effortRemainingMs != null) {
        return bump({ ...s, paused: false, effortEndsAt: now + s.effortRemainingMs, effortRemainingMs: null });
      }
      return bump({ ...s, paused: false });
    }
  }

  if (s.paused) return s;

  switch (event.type) {
    case "set_started":
      if (s.phase !== "ready") return s;
      const dur = currentSet(s)?.durationSec;
      return bump({ ...s, phase: "set", reps: 0, setStartedAt: now, effortEndsAt: dur === undefined ? null : now + dur * 1000, effortRemainingMs: null });
    case "rep": {
      const target = currentSet(s)?.reps;
      if (s.phase !== "set" || target === undefined || isTimed(s) || !Number.isInteger(event.total)) return s;
      // A stale or repeated total never lowers the count; use rep_corrected for that.
      if (event.total <= s.reps) return s;
      const reps = Math.min(event.total, target);
      return reps >= target ? endSet({ ...s, reps }, now, "target") : bump({ ...s, reps });
    }
    case "rep_corrected": {
      if (s.phase !== "set" || isTimed(s) || !Number.isInteger(event.total) || event.total < 0) return s;
      // A correction may go past the planned reps: the set ends with exactly this count.
      const target = currentSet(s)?.reps ?? 0;
      const reps = event.total;
      if (reps === s.reps) return s;
      return reps >= target ? endSet({ ...s, reps }, now, "target") : bump({ ...s, reps });
    }
    case "set_finished":
      return s.phase === "set" ? endSet(s, now, "manual") : s;
    case "rest_skipped":
      return s.phase === "rest" ? nextSet(s) : s;
  }
}

function describeNext(s: SessionState): string | null {
  if (s.phase === "finished") return null;
  const idx = s.phase === "rest" ? nextIndex(s) : null;
  if (idx === null) return null;
  const ex = s.workout.exercises[idx.exerciseIndex];
  return ex ? `${ex.name} · série ${idx.setIndex + 1}/${ex.sets.length}` : null;
}

function nextIndex(s: SessionState): { exerciseIndex: number; setIndex: number } | null {
  const ex = s.workout.exercises[s.exerciseIndex];
  if (!ex) return null;
  if (s.setIndex + 1 < ex.sets.length) return { exerciseIndex: s.exerciseIndex, setIndex: s.setIndex + 1 };
  if (s.exerciseIndex + 1 < s.workout.exercises.length) return { exerciseIndex: s.exerciseIndex + 1, setIndex: 0 };
  return null;
}

function upcoming(s: SessionState): UpcomingSet | null {
  if (s.phase === "finished") return null;
  const idx = nextIndex(s);
  const ex = idx === null ? undefined : s.workout.exercises[idx.exerciseIndex];
  const set = idx === null ? undefined : ex?.sets[idx.setIndex];
  if (!idx || !ex || !set) return null;
  return {
    exerciseName: ex.name,
    exerciseNumber: idx.exerciseIndex + 1,
    setNumber: idx.setIndex + 1,
    setCount: ex.sets.length,
    reps: set.reps,
    durationSec: set.durationSec ?? null,
    loadKg: set.loadKg ?? null,
    note: set.note ?? null,
    cue: idx.exerciseIndex === s.exerciseIndex ? null : (ex.notes ?? null),
  };
}

/** Client-facing view at time `now`. The countdown is computed from the end time. */
export function view(state: SessionState, now: number): SessionView {
  const s = tick(state, now);
  const ex = s.workout.exercises[s.exerciseIndex];
  const set = currentSet(s);
  const finished = s.phase === "finished";
  let restRemainingSec: number | null = null;
  if (s.phase === "rest") {
    const ms = s.paused ? s.restRemainingMs : s.restEndsAt === null ? null : s.restEndsAt - now;
    restRemainingSec = ms === null ? null : Math.max(0, Math.ceil(ms / 1000));
  }
  let effortRemainingSec: number | null = null;
  if (s.phase === "set" && set?.durationSec !== undefined) {
    const ms = s.paused ? (s.effortRemainingMs ?? null) : s.effortEndsAt == null ? null : s.effortEndsAt - now;
    effortRemainingSec = ms === null ? null : Math.max(0, Math.ceil(ms / 1000));
  }
  return {
    phase: s.phase,
    paused: s.paused,
    revision: s.revision,
    exerciseName: finished ? null : (ex?.name ?? null),
    exerciseNumber: s.exerciseIndex + 1,
    exerciseCount: s.workout.exercises.length,
    setNumber: s.setIndex + 1,
    setCount: ex?.sets.length ?? 0,
    targetReps: finished ? null : (set?.reps ?? null),
    reps: s.reps,
    loadKg: set?.loadKg ?? null,
    note: set?.note ?? null,
    restRemainingSec,
    targetDurationSec: finished ? null : (set?.durationSec ?? null),
    effortRemainingSec,
    nextUp: describeNext(s),
    cue: finished ? null : (ex?.notes ?? null),
    restSec: finished ? null : (set?.restSec ?? null),
    next: upcoming(s),
    heartRate: s.heartRate.last,
  };
}

export function averageHeartRate(s: SessionState): number | null {
  return s.heartRate.count === 0 ? null : Math.round(s.heartRate.sum / s.heartRate.count);
}
