import { useState } from "react";
import { api, type Workout } from "./api";
import type { PlannedExercise } from "@workout/session";

const blankSet = () => ({ reps: 8, restSec: 90 });
const blankExercise = (): PlannedExercise => ({ name: "", sets: [blankSet()] });

export function Editor({ initial, onDone }: { initial: Workout | null; onDone: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [exercises, setExercises] = useState<PlannedExercise[]>(initial?.workout.exercises ?? [blankExercise()]);
  const [error, setError] = useState("");

  const patchEx = (i: number, fn: (e: PlannedExercise) => PlannedExercise) =>
    setExercises((xs) => xs.map((x, j) => (j === i ? fn(x) : x)));

  const save = async () => {
    setError("");
    const input = { name: name.trim(), workout: { exercises: exercises.map((e) => ({ ...e, name: e.name.trim() })) } };
    try {
      if (initial) await api.update(initial.id, input);
      else await api.create(input);
      onDone();
    } catch (e) {
      setError(e instanceof Error && e.message === "invalid_request" ? "Vérifie les noms, répétitions et repos." : "Enregistrement impossible.");
    }
  };

  return (
    <div className="editor">
      <label>Nom de la séance<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dips, pull-over, écartés" /></label>
      {exercises.map((ex, i) => (
        <fieldset key={i}>
          <legend>Exercice {i + 1}</legend>
          <div className="row">
            <input value={ex.name} onChange={(e) => patchEx(i, (x) => ({ ...x, name: e.target.value }))} placeholder="Nom de l'exercice" />
            <button className="ghost" disabled={i === 0} onClick={() => setExercises((xs) => { const c = [...xs]; [c[i - 1], c[i]] = [c[i]!, c[i - 1]!]; return c; })}>↑</button>
            <button className="ghost danger" disabled={exercises.length === 1} onClick={() => setExercises((xs) => xs.filter((_, j) => j !== i))}>Supprimer</button>
          </div>
          <table>
            <thead><tr><th>Série</th><th>Reps</th><th>Charge (kg)</th><th>Repos (s)</th><th>Note</th><th /></tr></thead>
            <tbody>
              {ex.sets.map((s, k) => (
                <tr key={k}>
                  <td>{k + 1}</td>
                  <td><input type="number" min={1} value={s.reps} onChange={(e) => patchEx(i, (x) => ({ ...x, sets: x.sets.map((y, m) => (m === k ? { ...y, reps: Number(e.target.value) } : y)) }))} /></td>
                  <td><input type="number" min={0} step={0.5} value={s.loadKg ?? ""} onChange={(e) => patchEx(i, (x) => ({ ...x, sets: x.sets.map((y, m) => { if (m !== k) return y; const { loadKg: _drop, ...rest } = y; return e.target.value === "" ? rest : { ...rest, loadKg: Number(e.target.value) }; }) }))} /></td>
                  <td><input type="number" min={0} step={5} value={s.restSec} onChange={(e) => patchEx(i, (x) => ({ ...x, sets: x.sets.map((y, m) => (m === k ? { ...y, restSec: Number(e.target.value) } : y)) }))} /></td>
                  <td><input value={s.note ?? ""} onChange={(e) => patchEx(i, (x) => ({ ...x, sets: x.sets.map((y, m) => { if (m !== k) return y; const { note: _drop, ...rest } = y; return e.target.value === "" ? rest : { ...rest, note: e.target.value }; }) }))} placeholder="ex. + gainage 30 s" /></td>
                  <td><button className="ghost" disabled={ex.sets.length === 1} onClick={() => patchEx(i, (x) => ({ ...x, sets: x.sets.filter((_, m) => m !== k) }))}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="ghost" onClick={() => patchEx(i, (x) => ({ ...x, sets: [...x.sets, { ...(x.sets.at(-1) ?? blankSet()) }] }))}>+ série</button>
        </fieldset>
      ))}
      <button className="ghost" onClick={() => setExercises((xs) => [...xs, blankExercise()])}>+ exercice</button>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button onClick={save} disabled={!name.trim() || exercises.some((e) => !e.name.trim())}>Enregistrer</button>
        <button className="ghost" onClick={onDone}>Annuler</button>
      </div>
    </div>
  );
}
