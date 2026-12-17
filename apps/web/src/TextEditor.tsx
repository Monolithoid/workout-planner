import { useState } from "react";
import { parseWorkoutText, workoutToDoc, workoutToMarkdown, type FormatIssue } from "@workout/shared";
import { api, type Workout } from "./api";
import { Issues } from "./Import";

type Format = "markdown" | "json";

const render = (w: Workout, format: Format) => (format === "markdown" ? workoutToMarkdown(w.name, w.workout) : JSON.stringify(workoutToDoc(w.name, w.workout), null, 2) + "\n");

/** A workout edited as text, in the same Markdown or JSON the AI produces; saved over the existing one. */
export function TextEditor({ initial, onDone }: { initial: Workout; onDone: () => void }) {
  const [format, setFormat] = useState<Format>("markdown");
  const [text, setText] = useState(() => render(initial, "markdown"));
  const [issues, setIssues] = useState<FormatIssue[]>([]);
  const [error, setError] = useState("");

  const switchTo = (next: Format) => {
    if (next === format) return;
    const r = parseWorkoutText(text);
    if (!r.ok) return setIssues(r.issues); // fix the text first: nothing is converted from invalid text
    setIssues([]);
    setFormat(next);
    setText(render({ id: initial.id, name: r.value.name, workout: r.value.workout }, next));
  };

  const save = async () => {
    setError("");
    const r = parseWorkoutText(text);
    if (!r.ok) return setIssues(r.issues);
    setIssues([]);
    try {
      await api.update(initial.id, r.value);
      onDone();
    } catch {
      setError("Enregistrement impossible.");
    }
  };

  return (
    <div className="editor">
      <h2>Modifier « {initial.name} »</h2>
      <div className="row">
        <button className={format === "markdown" ? "" : "ghost"} onClick={() => switchTo("markdown")}>Markdown</button>
        <button className={format === "json" ? "" : "ghost"} onClick={() => switchTo("json")}>JSON</button>
      </div>
      <textarea rows={22} value={text} spellCheck={false} aria-label="Texte de la séance" onChange={(e) => { setText(e.target.value); setIssues([]); }} />
      {issues.length > 0 && (<><p className="error">{issues.length} problème(s) à corriger :</p><Issues issues={issues} /></>)}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button onClick={() => void save()} disabled={!text.trim()}>Enregistrer</button>
        <button className="ghost" onClick={onDone}>Annuler</button>
      </div>
    </div>
  );
}
