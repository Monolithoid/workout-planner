import { describe, expect, it } from "vitest";
import {
  AI_PROMPT_FR,
  FORMAT_SPEC_MD,
  equipmentDocSchema,
  equipmentJsonSchema,
  equipmentToDoc,
  exampleEquipment,
  exampleWorkout,
  exampleWorkoutMarkdown,
  homeInputSchema,
  parseEquipmentJson,
  parseRest,
  parseWorkoutJson,
  parseWorkoutMarkdown,
  parseWorkoutText,
  workoutInputSchema,
  workoutJsonSchema,
  workoutToDoc,
  workoutToMarkdown,
} from "../src/index";

const ok = <T>(r: { ok: boolean } & Record<string, unknown>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.value as T;
};

describe("workout JSON", () => {
  it("parses the published example, expanding repeated sets", () => {
    const w = ok<ReturnType<typeof workoutInputSchema.parse>>(parseWorkoutJson(JSON.stringify(exampleWorkout)));
    expect(w.name).toBe("Upper body strength");
    expect(w.workout.durationMin).toBe(45);
    expect(w.workout.exercises[0]!.sets).toHaveLength(4);
    expect(w.workout.exercises[1]!.sets).toHaveLength(4);
    expect(workoutInputSchema.safeParse(w).success).toBe(true); // what the API accepts
  });

  it("accepts a code fence around the document", () => {
    const text = "```json\n" + JSON.stringify(exampleWorkout) + "\n```";
    expect(parseWorkoutJson(text).ok).toBe(true);
  });

  it("explains what is wrong, with the field path", () => {
    const bad = { ...exampleWorkout, exercises: [{ name: "X", sets: [{ reps: "ten", restSec: 60 }, { restSec: 60 }] }], mood: "great" };
    const r = parseWorkoutJson(JSON.stringify(bad));
    expect(r.ok).toBe(false);
    const issues = r.ok ? [] : r.issues;
    expect(issues).toContainEqual({ path: "exercises[0].sets[0].reps", message: "attendu : un nombre" });
    expect(issues).toContainEqual({ path: "exercises[0].sets[1].reps", message: "champ obligatoire manquant" });
    expect(issues.some((i) => i.message.includes("champ inconnu : mood"))).toBe(true);
  });

  it("rejects a wrong format marker, invalid JSON and empty text", () => {
    const wrong = parseWorkoutJson(JSON.stringify({ ...exampleWorkout, format: "other@1" }));
    expect(wrong.ok ? [] : wrong.issues[0]!.message).toMatch(/valeur attendue/);
    expect(parseWorkoutJson("{ nope").ok).toBe(false);
    expect(parseWorkoutJson("   ").ok).toBe(false);
  });

  it("refuses more than 30 sets once repeats are expanded", () => {
    const r = parseWorkoutJson(JSON.stringify({ ...exampleWorkout, exercises: [{ name: "X", sets: [{ reps: 1, restSec: 0, count: 20 }, { reps: 1, restSec: 0, count: 20 }] }] }));
    expect(r.ok).toBe(false);
  });
});

describe("workout Markdown", () => {
  it("the published Markdown example means the same as the JSON example", () => {
    const fromMd = ok(parseWorkoutMarkdown(exampleWorkoutMarkdown));
    const fromJson = ok(parseWorkoutJson(JSON.stringify(exampleWorkout)));
    expect(fromMd).toEqual(fromJson);
  });

  it("round-trips through the writer", () => {
    const w = ok<ReturnType<typeof workoutInputSchema.parse>>(parseWorkoutJson(JSON.stringify(exampleWorkout)));
    const md = workoutToMarkdown(w.name, w.workout);
    expect(ok(parseWorkoutMarkdown(md))).toEqual(w);
  });

  it("reads the common spellings of loads and rests", () => {
    const md = "# T\n\n## A\n\n| Série | Reps | Charge | Repos |\n|---|---|---|---|\n| 1 | 8 reps | 42,5 kg | 1 min 30 |\n| 2 | 8 | PDC | 2 min |\n| 3 | 8 | - | 45 |\n";
    const w = ok<ReturnType<typeof workoutInputSchema.parse>>(parseWorkoutMarkdown(md));
    expect(w.workout.exercises[0]!.sets).toEqual([
      { reps: 8, restSec: 90, loadKg: 42.5 },
      { reps: 8, restSec: 120 },
      { reps: 8, restSec: 45 },
    ]);
  });

  it("points at the line of each problem", () => {
    const md = "# T\nHello there\n\n## A\n\n| Série | Reps | Repos |\n|---|---|---|\n| 1 | many | soon |\n";
    const r = parseWorkoutMarkdown(md);
    const issues = r.ok ? [] : r.issues;
    expect(issues).toContainEqual(expect.objectContaining({ path: "ligne 2", message: expect.stringContaining("ligne non reconnue") }));
    expect(issues.some((i) => i.path === "ligne 8" && i.message.includes("reps"))).toBe(true);
    expect(issues.some((i) => i.path === "ligne 8" && i.message.includes("repos illisible"))).toBe(true);
  });

  it("needs a title, and Reps and Repos columns", () => {
    expect(parseWorkoutMarkdown("## A\n").ok).toBe(false);
    const r = parseWorkoutMarkdown("# T\n\n## A\n\n| Série | Charge |\n|---|---|\n| 1 | 10 |\n");
    expect(r.ok ? [] : r.issues.map((i) => i.message).join()).toMatch(/Reps et Repos/);
  });

  it("detects the format by itself", () => {
    expect(parseWorkoutText(JSON.stringify(exampleWorkout)).ok).toBe(true);
    expect(parseWorkoutText(exampleWorkoutMarkdown).ok).toBe(true);
  });
});

describe("timed sets", () => {
  it("the plank of the example is timed, in JSON and in Markdown", () => {
    const j = ok<{ workout: { exercises: { sets: { reps: number; durationSec?: number }[] }[] } }>(parseWorkoutJson(JSON.stringify(exampleWorkout)));
    expect(j.workout.exercises[2]!.sets[0]).toMatchObject({ reps: 1, durationSec: 30 });
    const md = workoutToMarkdown("T", j.workout as never);
    expect(md).toContain("| Durée |");
    const back = ok<{ workout: { exercises: { sets: { durationSec?: number }[] }[] } }>(parseWorkoutMarkdown(md));
    expect(back.workout.exercises[2]!.sets[0]!.durationSec).toBe(30);
  });
  it("reads a Durée column without Reps, and refuses an unreadable duration", () => {
    expect(parseWorkoutMarkdown("# T\n## A\n\n| Durée | Repos |\n|---|---|\n| 1 min 30 | 60 s |\n").ok).toBe(true);
    expect(parseWorkoutMarkdown("# T\n## A\n\n| Durée | Repos |\n|---|---|\n| long | 60 s |\n").ok).toBe(false);
  });
});

describe("room of an exercise", () => {
  it("is read from JSON and from Markdown, and written back", () => {
    const fromJson = ok<{ workout: { exercises: { room?: string }[] } }>(parseWorkoutJson(JSON.stringify(exampleWorkout)));
    expect(fromJson.workout.exercises.map((e) => e.room)).toEqual(["garage", "hallway", "living room"]);
    const md = workoutToMarkdown("T", fromJson.workout as never);
    expect(md).toContain("Pièce: garage");
    const back = ok<{ workout: { exercises: { room?: string }[] } }>(parseWorkoutMarkdown(md));
    expect(back.workout.exercises.map((e) => e.room)).toEqual(["garage", "hallway", "living room"]);
    expect(workoutToDoc("T", back.workout as never).exercises[1]!.room).toBe("hallway");
  });
  it("is optional, and refused in the sheet header", () => {
    expect(parseWorkoutMarkdown("# T\n## A\n\n| Reps | Repos |\n|---|---|\n| 5 | 60 s |\n").ok).toBe(true);
    const r = parseWorkoutMarkdown("# T\nPièce: garage\n## A\n\n| Reps | Repos |\n|---|---|\n| 5 | 60 s |\n");
    expect(r.ok).toBe(false);
  });
  it("is explained to the AI in the specification and the prompt", () => {
    expect(FORMAT_SPEC_MD).toContain("`room`");
    expect(AI_PROMPT_FR).toContain("pièce");
  });
});

describe("rest durations", () => {
  it.each([["90", 90], ["90 s", 90], ["2 min", 120], ["1 min 30", 90], ["1m30", 90], ["1:30", 90], ["0", 0]])("%s", (t, s) => {
    expect(parseRest(t as string)).toBe(s);
  });
  it("rejects nonsense", () => expect(parseRest("soon")).toBeNull());
});

describe("equipment", () => {
  it("parses the published example and rejects unknown fields and categories", () => {
    const eq = ok<ReturnType<typeof homeInputSchema.parse>["equipment"]>(parseEquipmentJson(JSON.stringify(exampleEquipment)));
    expect(homeInputSchema.safeParse({ name: "H", equipment: eq }).success).toBe(true);
    expect(eq).not.toHaveProperty("format");
    const bad = { ...exampleEquipment, items: [{ name: "x", category: "magic", quantity: 1, colour: "red" }] };
    const r = parseEquipmentJson(JSON.stringify(bad));
    expect(r.ok).toBe(false);
  });

  it("keeps the room of each item", () => {
    const eq = ok<ReturnType<typeof homeInputSchema.parse>["equipment"]>(parseEquipmentJson(JSON.stringify(exampleEquipment)));
    expect(eq.items.map((i) => i.room)).toEqual(["garage", "garage", "hallway", "living room"]);
    expect(ok(parseEquipmentJson(JSON.stringify(equipmentToDoc(eq)))).items[0]?.room).toBe("garage");
  });

  it("exports and re-imports the same equipment", () => {
    const eq = ok<ReturnType<typeof homeInputSchema.parse>["equipment"]>(parseEquipmentJson(JSON.stringify(exampleEquipment)));
    expect(ok(parseEquipmentJson(JSON.stringify(equipmentToDoc(eq))))).toEqual(eq);
  });
});

describe("published documents", () => {
  it("the specification embeds the examples and the schemas describe the same documents", () => {
    expect(FORMAT_SPEC_MD).toContain(JSON.stringify(exampleWorkout, null, 2));
    expect(FORMAT_SPEC_MD).toContain(exampleWorkoutMarkdown);
    expect(equipmentDocSchema.safeParse(exampleEquipment).success).toBe(true);
    expect(workoutJsonSchema).toMatchObject({ type: "object", additionalProperties: false });
    expect(equipmentJsonSchema).toMatchObject({ type: "object" });
    expect(AI_PROMPT_FR.length).toBeGreaterThan(50);
  });
  it("a stored workout exports to a document the parser accepts", () => {
    const w = ok<ReturnType<typeof workoutInputSchema.parse>>(parseWorkoutJson(JSON.stringify(exampleWorkout)));
    expect(parseWorkoutJson(JSON.stringify(workoutToDoc(w.name, w.workout))).ok).toBe(true);
  });
});
