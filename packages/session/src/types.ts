/** Planned workout, as composed on the site. */
export interface PlannedSet {
  /** Target repetitions: the set ends automatically when reached. For a timed set, use 1. */
  reps: number;
  /**
   * Timed set (plank, battle rope...): length of the effort in seconds. The watch and the site count
   * it down and signal the end, but the set only ends when the user confirms (no automatic end).
   */
  durationSec?: number;
  /** Rest after this set, in seconds. */
  restSec: number;
  /** Optional load in kg (total). Absent = bodyweight or not specified. */
  loadKg?: number;
  /** Free text shown with the set (e.g. an abs superset). */
  note?: string;
}

export interface PlannedExercise {
  name: string;
  /** Technique cues; shown only, never used by the session logic. */
  notes?: string;
  /** Room where the exercise is done; shown only. */
  room?: string;
  sets: PlannedSet[];
}

export interface Workout {
  /** Sheet header; shown only, never used by the session logic. */
  subtitle?: string;
  objective?: string;
  durationMin?: number;
  notes?: string;
  exercises: PlannedExercise[];
}

/** `ready`: waiting for the user to start the next set. */
export type Phase = "ready" | "set" | "rest" | "finished";

export type EndedBy = "target" | "manual" | "workout_finished";

export interface CompletedSet {
  exerciseIndex: number;
  setIndex: number;
  targetReps: number;
  reps: number;
  loadKg?: number;
  endedBy: EndedBy;
  /** Epoch ms: when the set started and ended (absent in sessions recorded before this was kept). */
  startedAt?: number;
  endedAt?: number;
}

export interface HeartRateStats {
  last: number | null;
  max: number | null;
  sum: number;
  count: number;
}

/**
 * Whole session state. Plain data (JSON-serialisable) so the server can
 * persist it. Times are absolute epoch milliseconds and stay server-side:
 * the watch API only ever sees relative durations (see `view`).
 */
export interface SessionState {
  workout: Workout;
  phase: Phase;
  paused: boolean;
  exerciseIndex: number;
  setIndex: number;
  /** Repetitions counted in the current set. */
  reps: number;
  /** End of the rest, while resting and not paused. */
  restEndsAt: number | null;
  /** Remaining rest, only while paused during a rest. */
  restRemainingMs: number | null;
  /** End of the effort of a timed set, while it runs and is not paused. */
  effortEndsAt?: number | null;
  /** Remaining effort, only while paused during a timed set. */
  effortRemainingMs?: number | null;
  completed: CompletedSet[];
  heartRate: HeartRateStats;
  /** Epoch ms when the current set started (`set_started`); null outside a set. */
  setStartedAt?: number | null;
  /** Heart rate over time, `[epoch ms, bpm]`, at most one every 4 s: for the charts. */
  hrSamples?: [number, number][];
  /** Incremented on every change; echoed in every API response. */
  revision: number;
}

export type SessionEvent =
  | { type: "set_started" }
  /** `total` is the running total for the set, so a resend never double counts. */
  | { type: "rep"; total: number }
  | { type: "rep_corrected"; total: number }
  | { type: "set_finished" }
  | { type: "rest_skipped" }
  | { type: "heart_rate"; bpm: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "workout_finished" };

export interface UpcomingSet {
  exerciseName: string;
  exerciseNumber: number;
  setNumber: number;
  setCount: number;
  reps: number;
  durationSec: number | null;
  loadKg: number | null;
  note: string | null;
  /** Cues of that exercise, only when it differs from the current one (keeps the watch response short). */
  cue: string | null;
}

/** What clients display. No absolute timestamp, only durations. */
export interface SessionView {
  phase: Phase;
  paused: boolean;
  revision: number;
  exerciseName: string | null;
  exerciseNumber: number;
  exerciseCount: number;
  setNumber: number;
  setCount: number;
  targetReps: number | null;
  reps: number;
  loadKg: number | null;
  note: string | null;
  restRemainingSec: number | null;
  /** Timed set: planned length and what is left (0 = time is up, waiting for the user). */
  targetDurationSec: number | null;
  effortRemainingSec: number | null;
  nextUp: string | null;
  /** Technique cues of the current exercise. */
  cue: string | null;
  /** Rest planned after the current set. */
  restSec: number | null;
  /** The set that follows the current one (during a rest: the one to prepare). Null on the last set. */
  next: UpcomingSet | null;
  heartRate: number | null;
}
