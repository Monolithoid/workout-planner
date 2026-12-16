import { useEffect } from "react";
import { api, fmtDuration } from "./api";
import { useCountdown, type Live } from "./live";

/** Keep the screen on while a session is shown (phone propped up, TV). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const take = () => void navigator.wakeLock.request("screen").then((l) => (lock = l)).catch(() => undefined);
    take();
    const again = () => document.visibilityState === "visible" && take();
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      void lock?.release();
    };
  }, [on]);
}

/** Session screen for a phone or a TV: the number fills the screen, thumb-sized buttons at the bottom. */
export function LiveScreen({ live, onClose }: { live: Live; onClose: () => void }) {
  const v = live.view;
  const rest = useCountdown(v);
  useWakeLock(!!v && v.phase !== "finished");
  if (!v) return <p className="empty">Aucune séance en cours. Lance-en une depuis « Séances ».</p>;
  const send = (e: Record<string, unknown>) => void api.event(e).catch(() => undefined);
  const label = { ready: "Prêt", set: "Série en cours", rest: "Repos", finished: "Terminée" }[v.phase];
  return (
    <div className={`live phase-${v.phase}`}>
      <div className="live-top">
        <span>{label}{v.paused ? " · pause" : ""}</span>
        <span className="hr">{v.heartRate ? `♥ ${v.heartRate}` : ""}</span>
        <span>{live.connected ? "●" : "○ reconnexion…"}</span>
      </div>
      {v.phase === "finished" ? (
        <>
          <h1 className="exercise">Bravo, séance terminée</h1>
          <div className="controls"><button onClick={onClose}>Retour</button></div>
        </>
      ) : (
        <>
          <div className="live-head">
            <h1 className="exercise">{v.exerciseName}</h1>
            <div className="sub">
              Série {v.setNumber}/{v.setCount} · exercice {v.exerciseNumber}/{v.exerciseCount}
              {v.loadKg ? ` · ${v.loadKg} kg` : ""}
            </div>
            {v.note && <div className="note">{v.note}</div>}
          </div>
          <div className="huge" aria-live="polite">
            {v.phase === "rest" ? (rest === null ? "—" : fmtDuration(rest)) : v.reps}
            {v.phase !== "rest" && <small>sur {v.targetReps}</small>}
          </div>
          <div className="sub next">{v.nextUp ? `Ensuite : ${v.nextUp}` : ""}</div>
          <div className="controls">
            {v.phase === "ready" && <button className="main" onClick={() => send({ type: "set_started" })}>Démarrer la série</button>}
            {v.phase === "set" && (
              <>
                <button className="main" onClick={() => send({ type: "rep", total: v.reps + 1 })}>+ 1 rep</button>
                <button onClick={() => send({ type: "rep_corrected", total: Math.max(0, v.reps - 1) })}>− 1</button>
                <button onClick={() => send({ type: "set_finished" })}>Fin de série</button>
              </>
            )}
            {v.phase === "rest" && <button className="main" onClick={() => send({ type: "rest_skipped" })}>Passer le repos</button>}
            <button className="ghost" onClick={() => send({ type: v.paused ? "resume" : "pause" })}>{v.paused ? "Reprendre" : "Pause"}</button>
            <button className="ghost danger" onClick={() => confirm("Terminer la séance ?") && send({ type: "workout_finished" })}>Arrêter</button>
          </div>
        </>
      )}
    </div>
  );
}
