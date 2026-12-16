import { useCallback, useEffect, useState } from "react";
import { api, type Device, type HistoryItem, type Workout, type WorkoutSummary } from "./api";
import { Editor } from "./Editor";
import { LiveScreen } from "./Live";
import { useLive } from "./live";
import { WatchSimulator } from "./Watch";

type Tab = "workouts" | "live" | "watch" | "history" | "devices";
const TABS: [Tab, string][] = [["workouts", "Séances"], ["live", "En direct"], ["watch", "Montre (simulateur)"], ["history", "Historique"], ["devices", "Appareils"]];

export function App() {
  const [tab, setTab] = useState<Tab>("workouts");
  const live = useLive();
  const active = live.view && live.view.phase !== "finished";
  return (
    <>
      <nav>
        <strong>Workout planner</strong>
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? "tab on" : "tab"} onClick={() => setTab(id)}>
            {label}{id === "live" && active ? " ●" : ""}
          </button>
        ))}
      </nav>
      <main>
        {tab === "workouts" && <Workouts onStarted={() => setTab("live")} />}
        {tab === "live" && <LiveScreen live={live} onClose={() => setTab("workouts")} />}
        {tab === "watch" && <WatchSimulator />}
        {tab === "history" && <History />}
        {tab === "devices" && <Devices />}
      </main>
      <footer>Suggestions générales, pas un avis médical.</footer>
    </>
  );
}

function Workouts({ onStarted }: { onStarted: () => void }) {
  const [list, setList] = useState<WorkoutSummary[] | null>(null);
  const [editing, setEditing] = useState<Workout | "new" | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => void api.workouts().then(setList).catch(() => setError("Impossible de charger les séances.")), []);
  useEffect(load, [load]);

  if (editing) return <Editor initial={editing === "new" ? null : editing} onDone={() => { setEditing(null); load(); }} />;
  const start = (id: string) => api.start(id).then(onStarted).catch((e: Error) => setError(e.message === "session_already_active" ? "Une séance est déjà en cours." : "Démarrage impossible."));
  return (
    <>
      <div className="row"><h2>Mes séances</h2><button onClick={() => setEditing("new")}>+ Nouvelle séance</button></div>
      {error && <p className="error">{error}</p>}
      {list?.length === 0 && <p className="empty">Aucune séance pour l'instant.</p>}
      <ul className="cards">
        {list?.map((w) => (
          <li key={w.id}>
            <strong>{w.name}</strong>
            <span className="row">
              <button onClick={() => start(w.id)}>Lancer</button>
              <button className="ghost" onClick={() => void api.workout(w.id).then(setEditing)}>Modifier</button>
              <button className="ghost" onClick={() => void api.duplicate(w.id).then(load)}>Dupliquer</button>
              <button className="ghost danger" onClick={() => confirm(`Supprimer « ${w.name} » ?`) && void api.remove(w.id).then(load)}>Supprimer</button>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function History() {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  useEffect(() => void api.history().then(setItems), []);
  if (!items) return null;
  if (items.length === 0) return <p className="empty">Aucune séance terminée pour l'instant.</p>;
  return (
    <ul className="cards">
      {items.map((h) => (
        <li key={h.id}>
          <strong>{h.workoutName}</strong>
          <span>
            {h.endedAt ? new Date(h.endedAt).toLocaleString("fr-FR") : ""} · {h.completedSets.length} séries · {h.completedSets.reduce((n, s) => n + s.reps, 0)} reps
            {h.heartRateAvg ? ` · ♥ moy. ${h.heartRateAvg}, max ${h.heartRateMax}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Devices() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [code, setCode] = useState<{ code: string; expiresInSec: number } | null>(null);
  const load = useCallback(() => void api.devices().then(setDevices), []);
  useEffect(load, [load]);
  return (
    <>
      <div className="row"><h2>Appareils</h2><button onClick={() => void api.pairingCode().then(setCode)}>Appairer une montre</button></div>
      {code && <p className="pair">Code : <strong>{code.code}</strong> (valable {code.expiresInSec / 60} min, usage unique). Saisis-le sur la montre ou dans le simulateur.</p>}
      <ul className="cards">
        {devices.map((d) => (
          <li key={d.id}>
            <strong>{d.name}</strong>
            <span className="row">
              {d.revoked ? "révoqué" : d.lastSeenAt ? `vu ${new Date(d.lastSeenAt).toLocaleString("fr-FR")}` : "jamais vu"}
              {!d.revoked && <button className="ghost danger" onClick={() => void api.revoke(d.id).then(load)}>Révoquer</button>}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
