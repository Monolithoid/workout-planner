import { z } from "zod";

/** Workout definition, as stored and as played (same shape as @workout/session). */
export const setSchema = z.object({
  reps: z.number().int().min(1).max(500),
  /** Timed set (plank, battle rope...): effort length in seconds; `reps` is then 1. */
  durationSec: z.number().int().min(1).max(3600).optional(),
  restSec: z.number().int().min(0).max(1800),
  loadKg: z.number().min(0).max(1000).optional(),
  note: z.string().max(200).optional(),
});
export const exerciseSchema = z.object({
  name: z.string().min(1).max(80),
  /** Technique cues, intent of the exercise. Shown, never used by the session. */
  notes: z.string().max(500).optional(),
  /** Where the exercise is done: the room (as named in the home's equipment) where its equipment is. */
  room: z.string().min(1).max(60).optional(),
  sets: z.array(setSchema).min(1).max(30),
});
export const workoutSchema = z.object({
  /** Sheet header, shown only: the session logic ignores these. */
  subtitle: z.string().max(200).optional(),
  objective: z.string().max(300).optional(),
  durationMin: z.number().int().min(1).max(300).optional(),
  notes: z.string().max(2000).optional(),
  exercises: z.array(exerciseSchema).min(1).max(40),
});
export const workoutInputSchema = z.object({
  name: z.string().min(1).max(100),
  workout: workoutSchema,
});
export type WorkoutInput = z.infer<typeof workoutInputSchema>;

/** Unique id chosen by the sender; a resend keeps the same id. */
const eventId = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);
/** Per-device sequence number: fits a 32-bit integer (Monkey C). */
const seq = z.number().int().min(0).max(2_147_483_647);
const total = z.number().int().min(0).max(500);

function eventShapes<T extends z.ZodRawShape>(base: T) {
  return [
    z.object({ ...base, type: z.literal("set_started") }),
    z.object({ ...base, type: z.literal("rep"), total }),
    z.object({ ...base, type: z.literal("rep_corrected"), total }),
    z.object({ ...base, type: z.literal("set_finished") }),
    z.object({ ...base, type: z.literal("rest_skipped") }),
    z.object({ ...base, type: z.literal("heart_rate"), bpm: z.number().int().min(20).max(260) }),
    z.object({ ...base, type: z.literal("workout_finished") }),
  ] as const;
}

/** Events a watch may send (the same as the site, plus the per-device `seq`). */
export const watchEventSchema = z.discriminatedUnion("type", [
  ...eventShapes({ id: eventId, seq }),
  z.object({ id: eventId, seq, type: z.literal("pause") }),
  z.object({ id: eventId, seq, type: z.literal("resume") }),
]);
export type WatchEvent = z.infer<typeof watchEventSchema>;

export const watchBatchSchema = z.object({ events: z.array(watchEventSchema).min(1).max(50) });

/** Events the site may send: the watch events plus pause and resume. */
export const siteEventSchema = z.discriminatedUnion("type", [
  ...eventShapes({ id: eventId }),
  z.object({ id: eventId, type: z.literal("pause") }),
  z.object({ id: eventId, type: z.literal("resume") }),
]);
export type SiteEvent = z.infer<typeof siteEventSchema>;

/** Detection debug mode only: a few seconds of raw accelerometer samples of one set. */
const count = z.number().int().min(0).max(1_000_000);
export const debugChunkSchema = z.object({
  /** Chosen by the watch, one per set; `i` numbers its pieces, so a resend changes nothing. */
  set: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
  i: z.number().int().min(0).max(2000),
  sid: z.string().min(1).max(64),
  e: z.number().int().min(1).max(40),
  s: z.number().int().min(1).max(30),
  /** Index, within the set, of the first sample of this piece. */
  at: count,
  /** x, y, z, x, y, z… in milli-g. */
  d: z.array(z.number().int().min(-32768).max(32767)).max(900),
  /** Sample indexes at which the detector counted a rep. */
  r: z.array(count).max(100),
  cfg: z.object({ sens: z.number().int(), gap: z.number().int(), pk: z.number().int(), rate: z.number().int().min(1).max(200) }),
  /** Last piece of the set. `confirmed` is null when the set was not validated on the watch. */
  end: z.object({ detected: count, confirmed: count.nullish(), dropped: count, error: z.string().max(200).nullish() }).optional(),
});
export type DebugChunk = z.infer<typeof debugChunkSchema>;

export const pairRequestSchema = z.object({
  code: z.string().regex(/^[0-9]{6}$/),
  name: z.string().min(1).max(40).optional(),
});

export const startSessionSchema = z.object({ workoutId: z.string().min(1).max(64) });

// ---- homes and equipment ----

export const equipmentCategories = ["bench_support", "free_weights", "resistance", "cardio", "conditioning", "mobility", "other"] as const;
export type EquipmentCategory = (typeof equipmentCategories)[number];

export const equipmentItemSchema = z.object({
  name: z.string().min(1).max(80),
  category: z.enum(equipmentCategories),
  quantity: z.number().int().min(1).max(100),
  /** Weight of one unit, when it matters (a dumbbell, a weighted bag). */
  weightKg: z.number().min(0).max(500).optional(),
  /** Limits and details, e.g. "6 km/h max". */
  note: z.string().max(200).optional(),
  /** Where it is kept, e.g. "garage" or "living room". */
  room: z.string().min(1).max(60).optional(),
});
export const plateSchema = z.object({
  kg: z.number().positive().max(100),
  /** Number of plates owned in total (both sides together). */
  count: z.number().int().min(1).max(40),
});
export const equipmentSchema = z.object({
  /** Barbell weight; absent when there is no barbell. */
  barKg: z.number().min(0).max(100).optional(),
  plates: z.array(plateSchema).max(12),
  items: z.array(equipmentItemSchema).max(200),
});
export type Equipment = z.infer<typeof equipmentSchema>;

export const homeInputSchema = z.object({
  name: z.string().min(1).max(80),
  equipment: equipmentSchema,
});
export type HomeInput = z.infer<typeof homeInputSchema>;
export const memberInputSchema = z.object({ email: z.string().email().max(200) });

/**
 * Loads that can be put on ONE side of a barbell with the plates owned, in kg, ascending.
 * Plates go in pairs, so each weight can be used `floor(count / 2)` times per side.
 * The total on the bar, bar excluded, is twice that.
 */
export function feasibleSideLoads(plates: readonly { kg: number; count: number }[]): number[] {
  const GRAM = 1000;
  let sums = new Set<number>([0]);
  for (const p of plates) {
    const g = Math.round(p.kg * GRAM);
    const next = new Set(sums);
    for (const s of sums) for (let n = 1; n <= Math.floor(p.count / 2); n++) next.add(s + g * n);
    sums = next;
    if (sums.size > 50_000) break;
  }
  return [...sums].sort((a, b) => a - b).map((g) => g / GRAM);
}
