import { EQUIPMENT_FORMAT, WORKOUT_FORMAT, equipmentJsonSchema, workoutJsonSchema, type EquipmentDoc, type WorkoutDoc } from "./format";

/** Invented examples (never a real person's equipment). The tests parse them, so they cannot go stale. */
export const exampleWorkout: WorkoutDoc = {
  format: WORKOUT_FORMAT,
  name: "Upper body strength",
  subtitle: "Home session",
  objective: "Strength and range of motion",
  durationMin: 45,
  notes: "Keep 2 reps in reserve. Warm up first with light sets.",
  exercises: [
    {
      name: "Incline dumbbell press",
      notes: "Elbows at 45 degrees, slow lowering.",
      room: "garage",
      sets: [
        { reps: 12, restSec: 60, loadKg: 10, note: "warm-up" },
        { reps: 6, restSec: 120, loadKg: 20, count: 3, note: "20 kg per dumbbell" },
      ],
    },
    { name: "Pull-ups", room: "hallway", sets: [{ reps: 6, restSec: 90, count: 4 }] },
    { name: "Plank", room: "living room", sets: [{ reps: 1, durationSec: 30, restSec: 45, count: 3 }] },
  ],
};

export const exampleWorkoutMarkdown = `# Upper body strength
Sous-titre: Home session
Objectif: Strength and range of motion
Durée: 45 min
Notes: Keep 2 reps in reserve. Warm up first with light sets.

## Incline dumbbell press
Pièce: garage
Notes: Elbows at 45 degrees, slow lowering.

| Série | Reps | Charge (kg) | Repos | Note |
|---|---|---|---|---|
| 1 | 12 | 10 | 1 min | warm-up |
| 2 | 6 | 20 | 2 min | 20 kg per dumbbell |
| 3 | 6 | 20 | 2 min | 20 kg per dumbbell |
| 4 | 6 | 20 | 2 min | 20 kg per dumbbell |

## Pull-ups
Pièce: hallway

| Séries | Reps | Charge (kg) | Repos |
|---|---|---|---|
| 4 | 6 | | 1 min 30 |

## Plank
Pièce: living room

| Séries | Durée | Repos |
|---|---|---|
| 3 | 30 s | 45 s |
`;

export const exampleEquipment: EquipmentDoc = {
  format: EQUIPMENT_FORMAT,
  barKg: 7,
  plates: [
    { kg: 5, count: 4 },
    { kg: 2, count: 4 },
    { kg: 1, count: 2 },
  ],
  items: [
    { name: "Adjustable bench", category: "bench_support", quantity: 1, room: "garage", note: "incline up to 45 degrees" },
    { name: "Dumbbell", category: "free_weights", quantity: 2, weightKg: 10, room: "garage" },
    { name: "Pull-up bar", category: "bench_support", quantity: 1, room: "hallway", note: "door frame, anchor point" },
    { name: "Resistance band", category: "resistance", quantity: 3, room: "living room" },
  ],
};

export const AI_PROMPT_FR = `Tu prépares des données pour l'application « workout planner ». Lis la spécification du format (adresse ci-dessous ou texte collé), puis réponds UNIQUEMENT avec le document demandé : un seul bloc de code, sans commentaire avant ni après. Respecte exactement les noms de champs ; n'invente aucun champ. Les charges sont en kg, les repos en secondes (JSON) ou « 90 s » / « 2 min » (Markdown). N'utilise que le matériel de la maison que je t'ai donné, et pour chaque exercice indique la pièce (\`room\`) où se trouve son matériel, telle qu'elle est nommée dans l'équipement. Un effort contre la montre (gainage, battle rope) se donne en \`durationSec\` (JSON) ou dans la colonne Durée (Markdown), avec 1 rep. Ce sont des suggestions générales, pas un avis médical.`;

export const FORMAT_SPEC_MD = `# workout planner — copy-and-paste formats

Two kinds of documents can be pasted into the site: a **workout sheet** and the **equipment of a home**.
Answer with exactly one document, in one code block, with no text around it. The site validates
every field and shows precise errors, so follow the names and types below exactly. Unknown fields are rejected.

Health content is general suggestion, not medical advice.

## 1. Workout sheet

Two equivalent forms: JSON (reference) or Markdown (more readable).

### JSON (\`${WORKOUT_FORMAT}\`)

\`\`\`json
${JSON.stringify(exampleWorkout, null, 2)}
\`\`\`

Fields:

- \`format\` (required): exactly \`"${WORKOUT_FORMAT}"\`.
- \`name\` (required, text, up to 100): title of the sheet.
- \`subtitle\`, \`objective\` (optional text), \`durationMin\` (optional integer, minutes), \`notes\` (optional text): header of the sheet, only displayed.
- \`exercises\` (required, 1 to 40): in the order they are done. Each has \`name\` (required, up to 80), \`notes\` (optional: technique, intent), \`room\` (optional, up to 60: the room where the exercise is done, written exactly as the \`room\` of its equipment in the home's equipment document; if it needs equipment from several rooms, give the room where most of the work happens) and \`sets\`.
- \`sets\` (required, 1 to 30 after expansion): in the order they are done, including warm-up sets. Each set has:
  - \`reps\` (required integer, 1 to 500): target repetitions. For a timed effort (plank, battle rope, wall sit), use \`1\` and give \`durationSec\`.
  - \`durationSec\` (optional integer, 1 to 3600): length of a timed effort in seconds. The watch and the site count it down and signal the end; the user then confirms. Use it for anything done against the clock, not for repetitions.
  - \`restSec\` (required integer, 0 to 1800): rest after this set, in seconds.
  - \`loadKg\` (optional number): total load in kg. Omit for bodyweight. With two dumbbells give the total here and say "per dumbbell" in \`note\`. With a barbell give the total including the bar.
  - \`note\` (optional text, up to 200): free text shown with the set (superset with abs, tempo, "per side").
  - \`count\` (optional integer, 1 to 30): repeat this set N times (4 identical sets = one set with \`count: 4\`).
- Circuits: one exercise per station, one set per round (\`count\` = number of rounds), \`restSec\` = rest after the station, effort time in \`durationSec\`.

### Markdown

\`\`\`markdown
${exampleWorkoutMarkdown}\`\`\`

Rules:

- First line: \`# Title\`. Then optional lines \`Sous-titre:\`, \`Objectif:\`, \`Durée:\` (minutes), \`Notes:\`.
- One \`## Exercise name\` per exercise, an optional \`Pièce:\` line (the room, same meaning as \`room\` in JSON), an optional \`Notes:\` line, then one table.
- Table columns (header names, any order): \`Série\` (ignored), \`Séries\` (repeat count), \`Reps\` (required unless \`Durée\` is given; then 1), \`Durée\` (timed effort: \`30 s\`, \`1 min\`), \`Charge (kg)\` (empty or \`PDC\` = bodyweight), \`Repos\` (required: \`90 s\`, \`2 min\`, \`1 min 30\`), \`Note\`.
- Any other line is an error.

## 2. Equipment of a home

JSON only (\`${EQUIPMENT_FORMAT}\`):

\`\`\`json
${JSON.stringify(exampleEquipment, null, 2)}
\`\`\`

Fields:

- \`format\` (required): exactly \`"${EQUIPMENT_FORMAT}"\`.
- \`barKg\` (optional number): weight of the barbell; omit if there is none.
- \`plates\` (required, up to 12): the plate inventory. \`kg\` is the weight of one plate and \`count\` how many plates in total (both sides together). Plates go in pairs, so 4 plates of 5 kg give 2 per side.
- \`items\` (required, up to 200): every other piece of equipment. Each has \`name\`, \`category\`, \`quantity\` (integer, at least 1), optional \`weightKg\` (one unit), \`room\` (where it is kept, e.g. "garage"; a workout then names this room on its exercises) and \`note\` (limits, details such as "6 km/h max").
- \`category\` is one of: \`bench_support\` (benches, racks, bars, anchor points), \`free_weights\` (dumbbells, kettlebells, weighted bags), \`resistance\` (bands, cables, straps), \`cardio\`, \`conditioning\` (ropes, boxes), \`mobility\` (mats, yoga), \`other\`.

## JSON Schemas

- Workout: \`/format/workout.schema.json\`
- Equipment: \`/format/equipment.schema.json\`
`;

export { workoutJsonSchema, equipmentJsonSchema };
