import { useState } from "react";
import { parseWorkoutText, workoutToDoc, workoutToMarkdown, type WorkoutInput } from "@workout/shared";
import { api, type Workout } from "./api";
import { Issues, restLabel } from "./Import";

type Format = "markdown" | "json";

const render = (w: Workout, format: Format) => (format === "markdown" ? workoutToMarkdown(w.name, w.workout) : JSON.stringify(workoutToDoc(w.name, w.workout), null, 2) + "\n");

/** The sheet as the site reads the text: what will be saved. */
function Rendered({ w }: { w: WorkoutInput }) {
  const { subtitle, objective, durationMin, notes, exercises } = w.workout;
  return (
    <>
      <h3>{w.name}</h3>
      {subtitle && <p>{subtitle}</p>}
      {objective && <p><span className="hint">Objectif :</span> {objective}</p>}
      {durationMin && <p><span className="hint">Durée :</span> {durationMin} min</p>}
      {notes && <p className="pre">{notes}</p>}
      {exercises.map((e, i) => {
        const timed = e.sets.some((s) => s.durationSec);
        return (
          <section key={i}>
            <h4>{e.name}</h4>
            {e.room && <p><span className="hint">Pièce :</span> {e.room}</p>}
            {e.notes && <p className="pre">{e.notes}</p>}
            <table>
              <thead><tr><th>Série</th><th>Reps</th>{timed && <th>Durée</th>}<th>Charge</th><th>Repos</th><th>Note</th></tr></thead>
              <tbody>
                {e.sets.map((s, k) => (
                  <tr key={k}>
                    <td>{k + 1}</td>
                    <td>{s.reps}</td>
                    {timed && <td>{s.durationSec ? restLabel(s.durationSec) : ""}</td>}
                    <td>{s.loadKg === undefined ? "" : `${s.loadKg} kg`}</td>
                    <td>{restLabel(s.restSec)}</td>
                    <td>{s.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </>
  );
}

/** A workout edited as text, in the same Markdown or JSON the AI produces; saved over the existing one. */
export function TextEditor({ initial, onDone }: { initial: Workout; onDone: () => void }) {
  const [format, setFormat] = useState<Format>("markdown");
  const [text, setText] = useState(() => render(initial, "markdown"));
  const [valid, setValid] = useState<WorkoutInput>(initial); // last text that could be read
  const [showPreview, setShowPreview] = useState(false); // narrow screens show one side at a time
  const [error, setError] = useState("");
  const result = parseWorkoutText(text);
  const issues = result.ok ? [] : result.issues;

  const edit = (next: string) => {
    setText(next);
    const r = parseWorkoutText(next);
    if (r.ok) setValid(r.value);
  };

  const switchTo = (next: Format) => {
    if (next === format || !result.ok) return; // nothing is converted from invalid text
    setFormat(next);
    setText(render({ id: initial.id, ...result.value }, next));
  };

  const save = async () => {
    setError("");
    if (!result.ok) return;
    try {
      await api.update(initial.id, result.value);
      onDone();
    } catch {
      setError("Enregistrement impossible.");
    }
  };

  return (
    <div className="editor">
      <h2>Modifier « {initial.name} »</h2>
      <div className="row">
        <span className="row">
          <button className={format === "markdown" ? "" : "ghost"} onClick={() => switchTo("markdown")} disabled={!result.ok && format !== "markdown"}>Markdown</button>
          <button className={format === "json" ? "" : "ghost"} onClick={() => switchTo("json")} disabled={!result.ok && format !== "json"}>JSON</button>
        </span>
        <button className="ghost editor-toggle" onClick={() => setShowPreview((p) => !p)}>{showPreview ? "Voir le texte" : "Voir l'aperçu"}</button>
      </div>
      <div className={showPreview ? "editor-panes show-preview" : "editor-panes"}>
        <textarea value={text} spellCheck={false} aria-label="Texte de la séance" onChange={(e) => edit(e.target.value)} />
        <div className={result.ok ? "rendered" : "rendered stale"} aria-label="Aperçu de la séance">
          {!result.ok && <p className="error">Aperçu de la dernière version lisible.</p>}
          <Rendered w={valid} />
        </div>
      </div>
      {issues.length > 0 && (<><p className="error">{issues.length} problème(s) à corriger :</p><Issues issues={issues} /></>)}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button onClick={() => void save()} disabled={!result.ok}>Enregistrer</button>
        <button className="ghost" onClick={onDone}>Annuler</button>
      </div>
    </div>
  );
}
