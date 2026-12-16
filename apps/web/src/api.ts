import type { WorkoutInput } from "@workout/shared";
import type { PlannedExercise, SessionView } from "@workout/session";

export interface WorkoutSummary { id: string; name: string; updatedAt: number }
export interface Workout { id: string; name: string; workout: { exercises: PlannedExercise[] } }
export interface HistoryItem {
  id: string; workoutName: string; startedAt: number; endedAt: number | null;
  completedSets: { exerciseIndex: number; setIndex: number; targetReps: number; reps: number; loadKg?: number }[];
  heartRateAvg: number | null; heartRateMax: number | null;
}
export interface Device { id: string; name: string; createdAt: number; lastSeenAt: number | null; revoked: boolean }

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? "error");
  return data as T;
}

export const api = {
  workouts: () => call<{ workouts: WorkoutSummary[] }>("GET", "/api/workouts").then((r) => r.workouts),
  workout: (id: string) => call<Workout>("GET", `/api/workouts/${id}`),
  create: (w: WorkoutInput) => call<Workout>("POST", "/api/workouts", w),
  update: (id: string, w: WorkoutInput) => call<Workout>("PUT", `/api/workouts/${id}`, w),
  remove: (id: string) => call<void>("DELETE", `/api/workouts/${id}`),
  duplicate: (id: string) => call<Workout>("POST", `/api/workouts/${id}/duplicate`),
  start: (workoutId: string) => call<{ id: string; view: SessionView }>("POST", "/api/sessions", { workoutId }),
  event: (e: Record<string, unknown>) =>
    call<{ id: string; view: SessionView }>("POST", "/api/sessions/active/events", { id: newId(), ...e }),
  history: () => call<{ sessions: HistoryItem[] }>("GET", "/api/sessions/history").then((r) => r.sessions),
  pairingCode: () => call<{ code: string; expiresInSec: number }>("POST", "/api/pairing-codes"),
  devices: () => call<{ devices: Device[] }>("GET", "/api/devices").then((r) => r.devices),
  revoke: (id: string) => call<void>("DELETE", `/api/devices/${id}`),
};

export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
