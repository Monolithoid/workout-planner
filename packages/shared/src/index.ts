import { z } from "zod";

/** Workout definition, as stored and as played (same shape as @workout/session). */
export const setSchema = z.object({
  reps: z.number().int().min(1).max(500),
  restSec: z.number().int().min(0).max(1800),
  loadKg: z.number().min(0).max(1000).optional(),
  note: z.string().max(200).optional(),
});
export const exerciseSchema = z.object({
  name: z.string().min(1).max(80),
  sets: z.array(setSchema).min(1).max(30),
});
export const workoutSchema = z.object({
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

/** Events a watch may send. */
export const watchEventSchema = z.discriminatedUnion("type", [...eventShapes({ id: eventId, seq })]);
export type WatchEvent = z.infer<typeof watchEventSchema>;

export const watchBatchSchema = z.object({ events: z.array(watchEventSchema).min(1).max(50) });

/** Events the site may send: the watch events plus pause and resume. */
export const siteEventSchema = z.discriminatedUnion("type", [
  ...eventShapes({ id: eventId }),
  z.object({ id: eventId, type: z.literal("pause") }),
  z.object({ id: eventId, type: z.literal("resume") }),
]);
export type SiteEvent = z.infer<typeof siteEventSchema>;

export const pairRequestSchema = z.object({
  code: z.string().min(4).max(12),
  name: z.string().min(1).max(40).optional(),
});

export const startSessionSchema = z.object({ workoutId: z.string().min(1).max(64) });
