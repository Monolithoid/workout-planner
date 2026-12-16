import { api, fmtDuration } from "./api";
import { useCountdown, type Live } from "./live";

/** Session screen meant for a TV or a phone propped up: very large type. */
export function LiveScreen({ live, onClose }: { live: Live; onClose: () => void }) {
  const v = live.view;
  const rest = useCountdown(v);
  if (!v) return <p className="empty">Aucune séance en cours. Lance-en une depuis « Séances ».</p>;
  const send = (e: Record<string, unknown>) => void api.event(e).catch(() => undefined);
  const label = { ready: "Prêt", set: "En cours", rest: "Repos", finished: "Terminée" }[v.phase];
  return (
    <div className={`live phase-${v.phase}`}>
      <div className="live-top">
        <span>{label}{v.paused ? " · en pause" : ""}</span>
        <span>{live.connected ? "● connecté" : "○ reconnexion…"}</span>
      </div>
      {v.phase === "finished" ? (
        <>
          <h1 className="big">Bravo, séance terminée</h1>
          <button onClick={onClose}>Retour</button>
        </>
      ) : (
        <>
          <h1 className="exercise">{v.exerciseName}</h1>
          <div className="sub">
            Exercice {v.exerciseNumber}/{v.exerciseCount} · série {v.setNumber}/{v.setCount}
            {v.loadKg ? ` · ${v.loadKg} kg` : ""}
          </div>
          {v.phase === "rest" ? (
            <div className="huge">{rest === null ? "—" : fmtDuration(rest)}</div>
          ) : (
            <div className="huge">
              {v.reps}
              <small> / {v.targetReps}</small>
            </div>
          )}
          {v.note && <div className="note">{v.note}</div>}
          {v.nextUp && <div className="sub">Ensuite : {v.nextUp}</div>}
          <div className="hr">{v.heartRate ? `♥ ${v.heartRate}` : "♥ —"}</div>
          <div className="controls">
            {v.phase === "ready" && <button onClick={() => send({ type: "set_started" })}>Démarrer la série</button>}
            {v.phase === "set" && (
              <>
                <button onClick={() => send({ type: "rep_corrected", total: Math.max(0, v.reps - 1) })}>− 1</button>
                <button onClick={() => send({ type: "rep", total: v.reps + 1 })}>+ 1 rep</button>
                <button onClick={() => send({ type: "set_finished" })}>Terminer la série</button>
              </>
            )}
            {v.phase === "rest" && <button onClick={() => send({ type: "rest_skipped" })}>Passer le repos</button>}
            <button className="ghost" onClick={() => send({ type: v.paused ? "resume" : "pause" })}>{v.paused ? "Reprendre" : "Pause"}</button>
            <button className="ghost danger" onClick={() => confirm("Terminer la séance ?") && send({ type: "workout_finished" })}>Arrêter</button>
          </div>
        </>
      )}
    </div>
  );
}
