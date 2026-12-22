import type { Equipment, HomeInput, WorkoutInput } from "@workout/shared";
import type { SessionView } from "@workout/session";

export interface WorkoutSummary { id: string; name: string; updatedAt: number }
export type WorkoutBody = WorkoutInput["workout"];
export interface Workout { id: string; name: string; workout: WorkoutBody }
export interface HistoryItem {
  id: string; workoutName: string; startedAt: number; endedAt: number | null; exercises: string[];
  completedSets: { exerciseIndex: number; setIndex: number; targetReps: number; reps: number; loadKg?: number }[];
  heartRateAvg: number | null; heartRateMax: number | null;
}
/** Heart rate of one session, lined up with its exercises and sets (times: seconds since the start). */
export interface HrDetail {
  id: string; workoutName: string; startedAt: number; durationSec: number;
  exercises: { name: string; sets: number }[];
  sets: { exerciseIndex: number; setIndex: number; reps: number; targetReps: number; loadKg: number | null; startSec: number | null; endSec: number | null }[];
  samples: [number, number][];
}
export interface Settings { repSensitivity: number; repGap: number; repPeaks: number; detectDebug: boolean }
export interface DebugSet { key: string; receivedAt: number; exerciseName: string | null; setNumber: number; detected: number; confirmed: number | null; recorded: number | null; complete: boolean; sampleCount: number }
export interface Device { id: string; name: string; createdAt: number; lastSeenAt: number | null; revoked: boolean }

export interface HomeSummary { id: string; name: string; role: "owner" | "member"; updatedAt: number }
export interface Home { id: string; name: string; role: "owner" | "member"; ownerEmail: string; members: { userId: string; email: string }[]; equipment: Equipment }

export interface Me { email: string; name: string | null; nickname: string | null; picture: string | null; role: "admin" | "user" }
export interface AdminUser { id: string; email: string; name: string | null; nickname: string | null; picture: string | null; role: "admin" | "user"; active: boolean; createdAt: number; lastLoginAt: number | null }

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
  homes: () => call<{ homes: HomeSummary[] }>("GET", "/api/homes").then((r) => r.homes),
  home: (id: string) => call<Home>("GET", `/api/homes/${id}`),
  createHome: (h: HomeInput) => call<Home>("POST", "/api/homes", h),
  updateHome: (id: string, h: HomeInput) => call<Home>("PUT", `/api/homes/${id}`, h),
  deleteHome: (id: string) => call<void>("DELETE", `/api/homes/${id}`),
  addMember: (id: string, email: string) => call<Home>("POST", `/api/homes/${id}/members`, { email }),
  removeMember: (id: string, userId: string) => call<void>("DELETE", `/api/homes/${id}/members/${userId}`),
  me: () => call<Me>("GET", "/api/me"),
  deleteAccount: () => call<void>("DELETE", "/api/me"),
  setNickname: (nickname: string | null) => call<Me>("PATCH", "/api/me", { nickname }),
  logout: () => call<void>("POST", "/auth/logout"),
  users: () => call<{ users: AdminUser[] }>("GET", "/api/admin/users").then((r) => r.users),
  invite: (email: string, role: "admin" | "user") => call<AdminUser>("POST", "/api/admin/users", { email, role }),
  patchUser: (id: string, patch: { active?: boolean; role?: "admin" | "user" }) => call<AdminUser>("PATCH", `/api/admin/users/${id}`, patch),
  removeUser: (id: string) => call<void>("DELETE", `/api/admin/users/${id}`),
  deleteSession: (id: string) => call<void>("DELETE", `/api/sessions/${id}`),
  heartRate: (id: string) => call<HrDetail>("GET", `/api/sessions/${id}/heart-rate`),
  history: () => call<{ sessions: HistoryItem[] }>("GET", "/api/sessions/history").then((r) => r.sessions),
  pairingCode: () => call<{ code: string; expiresInSec: number }>("POST", "/api/pairing-codes"),
  settings: () => call<Settings>("GET", "/api/settings"),
  saveSettings: (patch: Partial<Settings>) => call<Settings>("PUT", "/api/settings", patch),
  debugSets: () => call<{ sets: DebugSet[] }>("GET", "/api/debug/detection").then((r) => r.sets),
  clearDebug: () => call<void>("DELETE", "/api/debug/detection"),
  devices: () => call<{ devices: Device[] }>("GET", "/api/devices").then((r) => r.devices),
  setLoads: (id: string, sets: { exerciseIndex: number; setIndex: number; loadKg: number | null }[]) => call<{ id: string }>("PUT", `/api/sessions/${id}/loads`, { sets }),
  forgetDevice: (id: string) => call<void>("DELETE", `/api/devices/${id}/record`),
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
