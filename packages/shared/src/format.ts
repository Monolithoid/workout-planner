import { z } from "zod";
import { equipmentItemSchema, equipmentSchema, plateSchema, type Equipment, type WorkoutInput } from "./core";

/**
 * Copy-and-paste formats: an AI (or a person) prepares a workout sheet or the equipment of a home
 * in a strict text format, and the site checks it before saving. JSON is the reference format;
 * workouts can also be written as Markdown (title, header lines, one table per exercise).
 */
export const WORKOUT_FORMAT = "workout-planner/workout@1";
export const EQUIPMENT_FORMAT = "workout-planner/equipment@1";

const docSet = z.strictObject({
  reps: z.number().int().min(1).max(500),
  durationSec: z.number().int().min(1).max(3600).optional(),
  restSec: z.number().int().min(0).max(1800),
  loadKg: z.number().min(0).max(1000).optional(),
  note: z.string().max(200).optional(),
  /** Repeat this set N times (e.g. 4 identical sets of 6). */
  count: z.number().int().min(1).max(30).optional(),
});
const docExercise = z.strictObject({
  name: z.string().min(1).max(80),
  notes: z.string().max(500).optional(),
  room: z.string().min(1).max(60).optional(),
  sets: z.array(docSet).min(1).max(30),
});
export const workoutDocSchema = z.strictObject({
  format: z.literal(WORKOUT_FORMAT),
  name: z.string().min(1).max(100),
  subtitle: z.string().max(200).optional(),
  objective: z.string().max(300).optional(),
  durationMin: z.number().int().min(1).max(300).optional(),
  notes: z.string().max(2000).optional(),
  exercises: z.array(docExercise).min(1).max(40),
});
export type WorkoutDoc = z.infer<typeof workoutDocSchema>;

export const equipmentDocSchema = z.strictObject({
  format: z.literal(EQUIPMENT_FORMAT),
  barKg: equipmentSchema.shape.barKg,
  plates: z.array(z.strictObject(plateSchema.shape)).max(12),
  items: z.array(z.strictObject(equipmentItemSchema.shape)).max(200),
});
export type EquipmentDoc = z.infer<typeof equipmentDocSchema>;

export const workoutJsonSchema = z.toJSONSchema(workoutDocSchema);
export const equipmentJsonSchema = z.toJSONSchema(equipmentDocSchema);

export interface FormatIssue {
  /** Where: a JSON path such as `exercises[0].sets[1].reps`, or `ligne 12` for Markdown. */
  path: string;
  message: string;
}
export type ParseResult<T> = { ok: true; value: T } | { ok: false; issues: FormatIssue[] };

const TYPE_FR: Record<string, string> = { number: "un nombre", int: "un nombre entier", string: "du texte", array: "une liste", object: "un objet", boolean: "vrai ou faux" };

function pathOf(p: PropertyKey[]): string {
  return p.reduce<string>((acc, k) => (typeof k === "number" ? `${acc}[${k}]` : acc ? `${acc}.${String(k)}` : String(k)), "");
}

function describe(issue: z.core.$ZodIssue): string {
  const i = issue as z.core.$ZodIssue & Record<string, unknown>;
  switch (issue.code) {
    case "invalid_type":
      if (/received undefined/.test(issue.message)) return "champ obligatoire manquant";
      return `attendu : ${TYPE_FR[String(i.expected)] ?? String(i.expected)}`;
    case "too_small":
      if (i.origin === "string") return Number(i.minimum) <= 1 ? "ne peut pas être vide" : `au moins ${i.minimum} caractères`;
      if (i.origin === "array") return `au moins ${i.minimum} élément(s)`;
      return `doit être au moins ${i.minimum}`;
    case "too_big":
      if (i.origin === "string") return `au plus ${i.maximum} caractères`;
      if (i.origin === "array") return `au plus ${i.maximum} éléments`;
      return `doit être au plus ${i.maximum}`;
    case "invalid_value":
      return `valeur attendue : ${(i.values as unknown[]).map((v) => JSON.stringify(v)).join(" ou ")}`;
    case "unrecognized_keys":
      return `champ inconnu : ${(i.keys as string[]).join(", ")}`;
    default:
      return issue.message;
  }
}

function fromZod(error: z.ZodError): FormatIssue[] {
  return error.issues.map((i) => ({ path: pathOf(i.path), message: describe(i) }));
}

/** An AI often wraps its answer in a code fence: accept that. */
export function stripFence(text: string): string {
  const t = text.trim();
  const m = /^```[a-zA-Z]*\s*\n([\s\S]*?)\n?```$/.exec(t);
  return (m ? m[1]! : t).trim();
}

function readJson(text: string): ParseResult<unknown> {
  const t = stripFence(text);
  if (!t) return { ok: false, issues: [{ path: "", message: "le texte est vide" }] };
  try {
    return { ok: true, value: JSON.parse(t) as unknown };
  } catch (e) {
    return { ok: false, issues: [{ path: "", message: `JSON invalide : ${e instanceof Error ? e.message : "erreur de syntaxe"}` }] };
  }
}

/** Document to what the API stores: identical sets are expanded, the format marker dropped. */
export function workoutFromDoc(doc: WorkoutDoc): ParseResult<WorkoutInput> {
  const issues: FormatIssue[] = [];
  const exercises = doc.exercises.map((ex, i) => {
    const sets = ex.sets.flatMap(({ count, ...s }) => Array.from({ length: count ?? 1 }, () => ({ ...s })));
    if (sets.length > 30) issues.push({ path: `exercises[${i}].sets`, message: "au plus 30 séries au total (répétitions `count` comprises)" });
    return { name: ex.name, ...(ex.notes ? { notes: ex.notes } : {}), ...(ex.room ? { room: ex.room } : {}), sets };
  });
  if (issues.length) return { ok: false, issues };
  const { subtitle, objective, durationMin, notes } = doc;
  return {
    ok: true,
    value: {
      name: doc.name,
      workout: { ...(subtitle ? { subtitle } : {}), ...(objective ? { objective } : {}), ...(durationMin ? { durationMin } : {}), ...(notes ? { notes } : {}), exercises },
    },
  };
}

export function parseWorkoutJson(text: string): ParseResult<WorkoutInput> {
  const raw = readJson(text);
  if (!raw.ok) return raw;
  const r = workoutDocSchema.safeParse(raw.value);
  return r.success ? workoutFromDoc(r.data) : { ok: false, issues: fromZod(r.error) };
}

export function workoutToDoc(name: string, w: WorkoutInput["workout"]): WorkoutDoc {
  return {
    format: WORKOUT_FORMAT,
    name,
    ...(w.subtitle ? { subtitle: w.subtitle } : {}),
    ...(w.objective ? { objective: w.objective } : {}),
    ...(w.durationMin ? { durationMin: w.durationMin } : {}),
    ...(w.notes ? { notes: w.notes } : {}),
    exercises: w.exercises.map((e) => ({ name: e.name, ...(e.notes ? { notes: e.notes } : {}), ...(e.room ? { room: e.room } : {}), sets: e.sets.map((s) => ({ ...s })) })),
  };
}

// ---- Markdown ----

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** `90`, `90 s`, `2 min`, `1 min 30`, `1m30`, `1:30` -> seconds. */
export function parseRest(cell: string): number | null {
  const t = norm(cell).replace(/\s+/g, " ");
  let m = /^(\d+)(?: ?(?:s|sec|secs|seconde|secondes))?$/.exec(t);
  if (m) return Number(m[1]);
  m = /^(\d+) ?(?:min|mn|m|minute|minutes)(?: ?(\d+)(?: ?(?:s|sec|secs))?)?$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2] ?? 0);
  m = /^(\d+):(\d{2})$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return null;
}

function fmtRest(sec: number): string {
  if (sec >= 60 && sec % 60 === 0) return `${sec / 60} min`;
  if (sec > 60) return `${Math.floor(sec / 60)} min ${sec % 60}`;
  return `${sec} s`;
}

const rowCells = (line: string) =>
  line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
const isTableLine = (l: string) => l.trim().startsWith("|");
const isSeparator = (l: string) => /^\|?[\s:|-]+\|?$/.test(l.trim()) && l.includes("-");

/** Header cell without its unit: `Charge (kg)` is the `charge` column. */
const colKey = (c: string) => norm(c.replace(/\(.*?\)/g, ""));

const COLUMNS: Record<string, "index" | "count" | "reps" | "duration" | "load" | "rest" | "note"> = {
  duree: "duration", duration: "duration", temps: "duration", time: "duration",
  serie: "index", set: "index", n: "index", "#": "index",
  series: "count", sets: "count", count: "count", nombre: "count",
  reps: "reps", rep: "reps", repetitions: "reps",
  charge: "load", load: "load", poids: "load", kg: "load",
  repos: "rest", rest: "rest", recuperation: "rest",
  note: "note", notes: "note", remarque: "note",
};

const META: Record<string, "subtitle" | "objective" | "durationMin" | "notes" | "format" | "room"> = {
  piece: "room", room: "room",
  "sous-titre": "subtitle", subtitle: "subtitle",
  objectif: "objective", objective: "objective",
  duree: "durationMin", duration: "durationMin",
  notes: "notes", note: "notes",
  format: "format",
};

export function parseWorkoutMarkdown(text: string): ParseResult<WorkoutInput> {
  const lines = stripFence(text).split(/\r?\n/);
  const issues: FormatIssue[] = [];
  const at = (n: number) => `ligne ${n + 1}`;
  const doc: Record<string, unknown> = { format: WORKOUT_FORMAT };
  const exercises: { name: string; notes?: string; room?: string; sets: Record<string, unknown>[] }[] = [];
  let cur: (typeof exercises)[number] | null = null;
  let cols: ("index" | "count" | "reps" | "duration" | "load" | "rest" | "note" | null)[] | null = null;

  let i = 0;
  while (i < lines.length && !lines[i]!.trim()) i++;
  const first = lines[i] ?? "";
  if (!/^#\s+\S/.test(first)) return { ok: false, issues: [{ path: at(i), message: "la première ligne doit être le titre : `# Nom de la séance`" }] };
  doc.name = first.replace(/^#\s+/, "").trim();

  for (i += 1; i < lines.length; i++) {
    const line = lines[i]!;
    const t = line.trim();
    if (!t) continue;
    const h2 = /^##\s+(\S.*)$/.exec(t);
    if (h2) {
      cur = { name: h2[1]!.trim(), sets: [] };
      exercises.push(cur);
      cols = null;
      continue;
    }
    const kv = /^([\p{L}-]+)\s*:\s*(.*)$/u.exec(t);
    if (isTableLine(t)) {
      if (!cur) { issues.push({ path: at(i), message: "un tableau doit suivre un titre d'exercice : `## Nom de l'exercice`" }); continue; }
      if (!cols) {
        cols = rowCells(t).map((c) => COLUMNS[colKey(c)] ?? null);
        const bad = rowCells(t).filter((c) => !COLUMNS[colKey(c)]);
        if (bad.length) issues.push({ path: at(i), message: `colonne inconnue : ${bad.join(", ")} (colonnes : Série, Séries, Reps, Durée, Charge, Repos, Note)` });
        if ((!cols.includes("reps") && !cols.includes("duration")) || !cols.includes("rest")) issues.push({ path: at(i), message: "le tableau doit avoir au moins les colonnes Reps et Repos (ou Durée et Repos pour un exercice chronométré)" });
        continue;
      }
      if (isSeparator(t)) continue;
      const cells = rowCells(t);
      const set: Record<string, unknown> = {};
      cols.forEach((kind, c) => {
        const cell = (cells[c] ?? "").trim();
        if (!kind || kind === "index") return;
        if (kind === "note") { if (cell && cell !== "-") set.note = cell; return; }
        if (kind === "load") {
          if (!cell || /^(-|pdc|poids du corps|bodyweight|bw)$/i.test(cell)) return;
          const m = /^(\d+(?:[.,]\d+)?)\s*(?:kg)?$/i.exec(cell);
          if (m) set.loadKg = Number(m[1]!.replace(",", "."));
          else issues.push({ path: at(i), message: `charge illisible : « ${cell} » (un nombre en kg, ou PDC / vide)` });
          return;
        }
        if (kind === "duration") {
          if (!cell || cell === "-") return;
          const s = parseRest(cell);
          if (s === null || s < 1) issues.push({ path: at(i), message: `durée illisible : « ${cell} » (ex. 30 s, 1 min, 1 min 30)` });
          else set.durationSec = s;
          return;
        }
        if (kind === "rest") {
          const s = parseRest(cell);
          if (s === null) issues.push({ path: at(i), message: `repos illisible : « ${cell} » (ex. 90 s, 2 min, 1 min 30)` });
          else set.restSec = s;
          return;
        }
        const m = /^(\d+)(?:\s*(?:reps?|fois|x))?$/i.exec(cell);
        if (m) set[kind === "count" ? "count" : "reps"] = Number(m[1]);
        else issues.push({ path: at(i), message: `${kind === "count" ? "séries" : "reps"} : un nombre entier attendu, pas « ${cell} »` });
      });
      if (set.durationSec !== undefined && set.reps === undefined) set.reps = 1;
      cur.sets.push(set);
      continue;
    }
    if (kv && META[norm(kv[1]!)]) {
      const key = META[norm(kv[1]!)]!;
      const value = kv[2]!.trim();
      if (cur) {
        if (key === "notes") cur.notes = value;
        else if (key === "room") cur.room = value;
        else issues.push({ path: at(i), message: `« ${kv[1]} » n'est pas permis dans un exercice (seulement Notes et Pièce)` });
      } else if (key === "room") {
        issues.push({ path: at(i), message: "« Pièce » se met sous un titre d'exercice (`## Nom`), pas dans l'en-tête" });
      } else if (key === "durationMin") {
        const m = /\d+/.exec(value);
        if (m) doc.durationMin = Number(m[0]);
        else issues.push({ path: at(i), message: "durée : un nombre de minutes attendu (ex. `Durée: 45 min`)" });
      } else if (key !== "format") doc[key] = value;
      continue;
    }
    issues.push({ path: at(i), message: `ligne non reconnue : « ${t.slice(0, 60)} » (titre, lignes Objectif/Durée/Sous-titre/Notes, puis ## exercice avec un tableau)` });
  }
  if (issues.length) return { ok: false, issues };
  doc.exercises = exercises;
  const r = workoutDocSchema.safeParse(doc);
  if (!r.success) {
    return {
      ok: false,
      issues: fromZod(r.error).map((x) => ({ path: x.path, message: x.message })),
    };
  }
  return workoutFromDoc(r.data);
}

export function workoutToMarkdown(name: string, w: WorkoutInput["workout"]): string {
  const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s*\n\s*/g, " ").trim();
  const out: string[] = [`# ${cell(name)}`];
  if (w.subtitle) out.push(`Sous-titre: ${cell(w.subtitle)}`);
  if (w.objective) out.push(`Objectif: ${cell(w.objective)}`);
  if (w.durationMin) out.push(`Durée: ${w.durationMin} min`);
  if (w.notes) out.push(`Notes: ${cell(w.notes)}`);
  for (const ex of w.exercises) {
    out.push("", `## ${cell(ex.name)}`);
    if (ex.room) out.push(`Pièce: ${cell(ex.room)}`);
    if (ex.notes) out.push(`Notes: ${cell(ex.notes)}`);
    if (ex.sets.some((s) => s.durationSec)) {
      out.push("", "| Série | Reps | Durée | Charge (kg) | Repos | Note |", "|---|---|---|---|---|---|");
      ex.sets.forEach((s, k) => out.push(`| ${k + 1} | ${s.reps} | ${s.durationSec ? fmtRest(s.durationSec) : ""} | ${s.loadKg ?? ""} | ${fmtRest(s.restSec)} | ${s.note ? cell(s.note) : ""} |`));
      continue;
    }
    out.push("", "| Série | Reps | Charge (kg) | Repos | Note |", "|---|---|---|---|---|");
    ex.sets.forEach((s, k) => out.push(`| ${k + 1} | ${s.reps} | ${s.loadKg ?? ""} | ${fmtRest(s.restSec)} | ${s.note ? cell(s.note) : ""} |`));
  }
  return out.join("\n") + "\n";
}

/** Either format: JSON starts with `{`, anything else is read as Markdown. */
export function parseWorkoutText(text: string): ParseResult<WorkoutInput> {
  return stripFence(text).startsWith("{") ? parseWorkoutJson(text) : parseWorkoutMarkdown(text);
}

// ---- equipment ----

export function parseEquipmentJson(text: string): ParseResult<Equipment> {
  const raw = readJson(text);
  if (!raw.ok) return raw;
  const r = equipmentDocSchema.safeParse(raw.value);
  if (!r.success) return { ok: false, issues: fromZod(r.error) };
  const { format: _f, ...equipment } = r.data;
  return { ok: true, value: equipment };
}

export function equipmentToDoc(eq: Equipment): EquipmentDoc {
  return { format: EQUIPMENT_FORMAT, ...(eq.barKg !== undefined ? { barKg: eq.barKg } : {}), plates: eq.plates.map((p) => ({ ...p })), items: eq.items.map((i) => ({ ...i })) };
}
