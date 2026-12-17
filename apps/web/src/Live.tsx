import { useEffect, useRef, useState } from "react";
import type { PlannedExercise } from "@workout/session";
import { api, fmtDuration } from "./api";
import { confirmDialog } from "./Dialog";
import { useCountdown, type Live, type Plan } from "./live";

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

/** "4 × 10 · 20 kg · repos 90 s" */
function summarize(ex: PlannedExercise): string {
  const first = ex.sets[0];
  if (!first) return "";
  const amount = (x: { reps: number; durationSec?: number }) => (x.durationSec ? fmtDuration(x.durationSec) : String(x.reps));
  const same = ex.sets.every((x) => amount(x) === amount(first) && x.loadKg === first.loadKg);
  const load = (kg?: number) => (kg ? ` · ${kg} kg` : "");
  return same ? `${ex.sets.length} × ${amount(first)}${load(first.loadKg)}` : ex.sets.map((x) => `${amount(x)}${load(x.loadKg)}`).join(" / ");
}

/** Everything about the session: header, notes, every exercise with its instructions. */
function PlanSheet({ live, onClose }: { live: Live; onClose: () => void }) {
  const { plan, view: v } = live;
  const cur = useRef<HTMLLIElement>(null);
  useEffect(() => {
    cur.current?.scrollIntoView({ block: "center" });
  }, []);
  if (!plan || !v) return null;
  const w = plan.workout;
  const at = v.phase === "finished" ? w.exercises.length : v.exerciseNumber - 1;
  return (
    <div className="sheet" role="dialog" aria-label="Séance">
      <div className="sheet-body">
        <div className="sheet-head">
          <h2>{plan.name}</h2>
          <button onClick={onClose}>Fermer</button>
        </div>
        {w.subtitle && <p className="sub">{w.subtitle}</p>}
        {w.objective && <p><strong>Objectif :</strong> {w.objective}</p>}
        {w.durationMin && <p><strong>Durée :</strong> {w.durationMin} min</p>}
        {w.notes && <p className="pre">{w.notes}</p>}
        <ol className="plan">
          {w.exercises.map((ex, i) => (
            <li key={i} ref={i === at ? cur : undefined} className={i < at ? "done" : i === at ? "now" : ""}>
              <div className="plan-title">{i < at ? "✓ " : i === at ? "▶ " : ""}{ex.name}</div>
              <div className="sub">{summarize(ex)}</div>
              {ex.room && <div className="sub">📍 {ex.room}</div>}
              {ex.notes && <div className="pre">{ex.notes}</div>}
              {ex.sets.some((s) => s.note) && <div className="note">{[...new Set(ex.sets.map((s) => s.note).filter(Boolean))].join(" · ")}</div>}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Load really used in the last finished set, typed here (never on the watch). Saved on OK, Enter or leaving the field. */
function LastLoad({ plan, sessionId }: { plan: Plan; sessionId?: string }) {
  const last = plan.done[plan.done.length - 1];
  const key = last ? `${last.exerciseIndex}.${last.setIndex}` : "";
  const planned = last?.loadKg === null || last === undefined ? "" : String(last.loadKg);
  const [val, setVal] = useState(planned);
  const [shownKey, setShownKey] = useState(key);
  if (key !== shownKey) { setShownKey(key); setVal(planned); }
  if (!last) return null;
  const base = plan.workout.exercises[last.exerciseIndex]?.sets[last.setIndex]?.loadKg ?? 0;
  const lo = Math.max(0, base - 10);
  const hi = base + 10;
  const save = (text = val) => {
    const n = Number(text.replace(",", "."));
    const loadKg = text.trim() === "" || !Number.isFinite(n) ? null : Math.min(1000, Math.max(0, n));
    if (loadKg === last.loadKg || !sessionId) return;
    void api.setLoads(sessionId, [{ exerciseIndex: last.exerciseIndex, setIndex: last.setIndex, loadKg }]).catch(() => undefined);
  };
  return (
    <label className="last-load">
      Charge utilisée, série {last.setIndex + 1} · {plan.workout.exercises[last.exerciseIndex]?.name}
      <input type="range" min={lo} max={hi} step={0.5} value={Math.min(hi, Math.max(lo, Number(val.replace(",", ".")) || base))} aria-label="Charge autour de la charge prévue" onChange={(e) => setVal(e.target.value)} onPointerUp={(e) => save(e.currentTarget.value)} onKeyUp={(e) => save(e.currentTarget.value)} />
      <small>{lo} – {hi} kg{base ? `, prévu ${base} kg` : ""}</small>
      <span className="row">
        <input type="number" inputMode="decimal" min={0} max={1000} step={0.5} value={val} onChange={(e) => setVal(e.target.value)} onBlur={() => save()} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /> kg
        <button className="ghost small" onClick={() => save()}>OK</button>
      </span>
    </label>
  );
}

/** Session screen for a phone or a TV: the number fills the screen, thumb-sized buttons at the bottom. */
export function LiveScreen({ live, onClose }: { live: Live; onClose: () => void }) {
  const v = live.view;
  const rest = useCountdown(v);
  const [sheet, setSheet] = useState(false);
  useWakeLock(!!v && v.phase !== "finished");
  if (!v) return <p className="empty">Aucune séance en cours. Lance-en une depuis « Séances ».</p>;
  const send = (e: Record<string, unknown>) => void api.event(e).catch(() => undefined);
  const exs = live.plan?.workout.exercises ?? [];
  const here = exs[v.exerciseNumber - 1];
  const upcoming = v.phase === "finished" ? undefined : exs[v.exerciseNumber];
  const label = { ready: "Prêt", set: "Série en cours", rest: "Repos", finished: "Terminée" }[v.phase];
  return (
    <div className={`live phase-${v.phase}`}>
      <div className="live-top">
        <span>{label}{v.paused ? " · pause" : ""}</span>
        {live.plan && <button className="ghost small" onClick={() => setSheet(true)}>ℹ Séance</button>}
        <span className="hr">{v.heartRate ? `♥ ${v.heartRate}` : ""}</span>
        <span>{live.connected ? "●" : "○ reconnexion…"}</span>
      </div>
      {v.phase === "finished" ? (
        <>
          <h1 className="exercise">Bravo, séance terminée</h1>
          {live.plan && <LastLoad plan={live.plan} sessionId={live.sessionId} />}
          <div className="controls"><button onClick={onClose}>Retour</button></div>
        </>
      ) : (
        <>
          <div className="live-head">
            <h1 className="exercise">{v.exerciseName}</h1>
            <div className="sub">
              Série {v.setNumber}/{v.setCount} · exercice {v.exerciseNumber}/{v.exerciseCount}
              {v.loadKg ? ` · ${v.loadKg} kg` : ""}
              {here?.room ? ` · 📍 ${here.room}` : ""}
            </div>
            {v.note && <div className="note">{v.note}</div>}
            {here?.notes && <button className="ghost cue" onClick={() => setSheet(true)}>{here.notes}</button>}
          </div>
          <div className="huge" aria-live="polite">
            {v.phase === "rest" || (v.phase === "set" && v.targetDurationSec !== null) ? (rest === null ? "—" : fmtDuration(rest)) : v.reps}
            {v.phase === "set" && v.targetDurationSec !== null && <small>{rest === 0 ? "temps écoulé" : `sur ${fmtDuration(v.targetDurationSec)}`}</small>}
            {v.phase !== "rest" && v.targetDurationSec === null && <small>sur {v.targetReps}</small>}
          </div>
          <div className="sub next">
            {v.nextUp ? `Ensuite : ${v.nextUp}` : ""}
            {upcoming && <div>Exercice suivant : <strong>{upcoming.name}</strong> · {summarize(upcoming)}{upcoming.room && upcoming.room !== here?.room ? ` · 📍 ${upcoming.room}` : ""}</div>}
            {!upcoming && v.exerciseNumber === v.exerciseCount && <div>Dernier exercice</div>}
          </div>
          {live.plan && (v.phase === "rest" || v.phase === "ready") && <LastLoad plan={live.plan} sessionId={live.sessionId} />}
          <div className="controls">
            {v.phase === "ready" && <button className="main" onClick={() => send({ type: "set_started" })}>Démarrer la série</button>}
            {v.phase === "set" && (
              <>
                {v.targetDurationSec === null && <button className="main" onClick={() => send({ type: "rep", total: v.reps + 1 })}>+ 1 rep</button>}
                {v.targetDurationSec === null && <button onClick={() => send({ type: "rep_corrected", total: Math.max(0, v.reps - 1) })}>− 1</button>}
                <button className={v.targetDurationSec !== null ? "main" : undefined} onClick={() => send({ type: "set_finished" })}>Fin de série</button>
              </>
            )}
            {v.phase === "rest" && <button className="main" onClick={() => send({ type: "rest_skipped" })}>Passer le repos</button>}
            <button className="ghost" onClick={() => send({ type: v.paused ? "resume" : "pause" })}>{v.paused ? "Reprendre" : "Pause"}</button>
            <button className="ghost danger" onClick={() => void confirmDialog("Terminer la séance ?", { okLabel: "Terminer", danger: true }).then((yes) => yes && send({ type: "workout_finished" }))}>Arrêter</button>
          </div>
        </>
      )}
      {sheet && <PlanSheet live={live} onClose={() => setSheet(false)} />}
    </div>
  );
}
