import { useEffect, useState } from "react";
import {
  AI_PROMPT_FR,
  equipmentToDoc,
  parseEquipmentJson,
  parseWorkoutText,
  type Equipment,
  type FormatIssue,
  type WorkoutInput,
} from "@workout/shared";
import { api, type HomeSummary } from "./api";

export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function Issues({ issues }: { issues: FormatIssue[] }) {
  return (
    <ul className="issues">
      {issues.map((i, k) => (
        <li key={k}>{i.path && <code>{i.path}</code>} {i.message}</li>
      ))}
    </ul>
  );
}

export const restLabel = (s: number) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : s > 60 ? `${Math.floor(s / 60)} min ${s % 60}` : `${s} s`);

function WorkoutPreview({ w }: { w: WorkoutInput }) {
  return (
    <div className="preview">
      <strong>{w.name}</strong>
      {(w.workout.subtitle || w.workout.objective || w.workout.durationMin) && (
        <div className="hint">{[w.workout.subtitle, w.workout.objective, w.workout.durationMin && `${w.workout.durationMin} min`].filter(Boolean).join(" · ")}</div>
      )}
      {w.workout.exercises.map((e, i) => (
        <div key={i}>
          <em>{e.name}</em> : {e.sets.length} série(s) — {e.sets.map((s) => `${s.reps}${s.loadKg ? ` × ${s.loadKg} kg` : ""} (repos ${restLabel(s.restSec)})`).join(", ")}
        </div>
      ))}
    </div>
  );
}

function ImportWorkout() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ReturnType<typeof parseWorkoutText> | null>(null);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const check = () => { setSaved(""); setError(""); setResult(parseWorkoutText(text)); };
  const save = async () => {
    if (!result?.ok) return;
    try {
      await api.create(result.value);
      setSaved(`« ${result.value.name} » est enregistrée dans « Séances ».`);
      setText("");
      setResult(null);
    } catch {
      setError("Enregistrement impossible.");
    }
  };
  return (
    <fieldset>
      <legend>Fiche de séance</legend>
      <p className="hint">Colle du JSON ou du Markdown préparé par ton IA. Le format est détecté tout seul.</p>
      <textarea rows={10} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} placeholder={'{ "format": "workout-planner/workout@1", … }  ou  # Titre …'} />
      <div className="row">
        <button onClick={check} disabled={!text.trim()}>Vérifier</button>
        {result?.ok && <button onClick={save}>Enregistrer la séance</button>}
      </div>
      {result && !result.ok && (<><p className="error">{result.issues.length} problème(s) à corriger :</p><Issues issues={result.issues} /></>)}
      {result?.ok && (<><p className="ok">Format valide.</p><WorkoutPreview w={result.value} /></>)}
      {saved && <p className="ok">{saved}</p>}
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}

function merge(base: Equipment, add: Equipment): Equipment {
  const plates = [...base.plates.filter((p) => !add.plates.some((q) => q.kg === p.kg)), ...add.plates].sort((a, b) => b.kg - a.kg);
  const key = (i: Equipment["items"][number]) => `${i.category}|${i.name.trim().toLowerCase()}`;
  const items = [...base.items.filter((i) => !add.items.some((j) => key(j) === key(i))), ...add.items];
  return { ...(add.barKg !== undefined ? { barKg: add.barKg } : base.barKg !== undefined ? { barKg: base.barKg } : {}), plates, items };
}

function ImportEquipment() {
  const [homes, setHomes] = useState<HomeSummary[]>([]);
  const [homeId, setHomeId] = useState("");
  const [text, setText] = useState("");
  const [result, setResult] = useState<ReturnType<typeof parseEquipmentJson> | null>(null);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  useEffect(() => void api.homes().then((h) => { setHomes(h); setHomeId(h[0]?.id ?? ""); }), []);

  const apply = async (mode: "replace" | "merge") => {
    if (!result?.ok || !homeId) return;
    setError("");
    try {
      const home = await api.home(homeId);
      await api.updateHome(homeId, { name: home.name, equipment: mode === "replace" ? result.value : merge(home.equipment, result.value) });
      setSaved(`Matériel ${mode === "replace" ? "remplacé" : "ajouté"} dans « ${home.name} ».`);
      setText("");
      setResult(null);
    } catch {
      setError("Enregistrement impossible.");
    }
  };
  if (homes.length === 0) return <fieldset><legend>Matériel</legend><p className="hint">Crée d'abord une maison dans « Maisons et matériel ».</p></fieldset>;
  return (
    <fieldset>
      <legend>Matériel d'une maison</legend>
      <label>Maison
        <select value={homeId} onChange={(e) => setHomeId(e.target.value)}>
          {homes.map((h) => <option key={h.id} value={h.id}>{h.name}{h.role === "member" ? " (partagée)" : ""}</option>)}
        </select>
      </label>
      <textarea rows={8} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} placeholder={'{ "format": "workout-planner/equipment@1", … }'} />
      <div className="row">
        <button onClick={() => { setSaved(""); setResult(parseEquipmentJson(text)); }} disabled={!text.trim()}>Vérifier</button>
        {result?.ok && <button onClick={() => void apply("replace")}>Remplacer le matériel</button>}
        {result?.ok && <button className="ghost" onClick={() => void apply("merge")}>Ajouter à l'existant</button>}
      </div>
      {result && !result.ok && (<><p className="error">{result.issues.length} problème(s) à corriger :</p><Issues issues={result.issues} /></>)}
      {result?.ok && <p className="ok">Format valide : {result.value.plates.length} type(s) de disque, {result.value.items.length} matériel(s){result.value.barKg !== undefined ? `, barre de ${result.value.barKg} kg` : ""}.</p>}
      {saved && <p className="ok">{saved}</p>}
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}

export function Import() {
  const [copied, setCopied] = useState(false);
  const [homes, setHomes] = useState<HomeSummary[]>([]);
  const [homeId, setHomeId] = useState("");
  useEffect(() => void api.homes().then((h) => { setHomes(h); setHomeId(h[0]?.id ?? ""); }), []);
  // The prompt, the specification and, when a home is chosen, its equipment with the rooms:
  // the AI then builds sessions within the limits of that home and names the room of each exercise.
  const copyPrompt = async () => {
    let text = `${AI_PROMPT_FR}\n\nSpécification : ${location.origin}/format.md`;
    if (homeId) {
      const home = await api.home(homeId);
      text += `\n\nMatériel de la maison « ${home.name} » :\n\n${JSON.stringify(equipmentToDoc(home.equipment), null, 2)}`;
    }
    setCopied(await copy(text));
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      <h2>Importer</h2>
      <p className="hint">
        Demande à ton IA de préparer le texte, puis colle-le ici. Le site vérifie chaque champ avant d'enregistrer.{" "}
        <a href="/format" target="_blank" rel="noreferrer">Voir le format</a>
      </p>
      <p className="hint">Importe d'abord le matériel de ta maison (en bas de la page) : il est joint au texte copié, pour que l'IA reste dans ses limites et indique la pièce de chaque exercice.</p>
      <div className="row">
        {homes.length > 0 && (
          <select value={homeId} onChange={(e) => setHomeId(e.target.value)} aria-label="Maison dont le matériel est joint">
            {homes.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            <option value="">Sans matériel</option>
          </select>
        )}
        <button className="ghost" onClick={() => void copyPrompt()}>{copied ? "Copié" : "Copier le texte à donner à l'IA"}</button>
      </div>
      <ImportWorkout />
      <ImportEquipment />
    </>
  );
}
