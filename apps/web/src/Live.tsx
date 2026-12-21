import { useEffect, useRef, useState } from "react";
import type { PlannedExercise, UpcomingSet } from "@workout/session";
import { api, fmtDuration } from "./api";
import { confirmDialog } from "./Dialog";
import { useCountdown, useElapsed, type Live, type Plan } from "./live";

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

const amountOf = (reps: number, durationSec: number | null | undefined) => (durationSec ? fmtDuration(durationSec) : String(reps));

/** The current exercise and set first (with what does not fit on the screen), then the rest of the session. */
function PlanSheet({ live, onClose }: { live: Live; onClose: () => void }) {
  const { plan, view: v } = live;
  if (!plan || !v || v.phase === "finished") return null;
  const w = plan.workout;
  // During a rest the set that matters is the one to prepare.
  const focus = v.phase === "rest" && v.next ? v.next : v;
  const exIndex = focus.exerciseNumber - 1;
  const ex = w.exercises[exIndex];
  const set = ex?.sets[focus.setNumber - 1];
  if (!ex || !set) return null;
  return (
    <div className="sheet" role="dialog" aria-label="Séance">
      <div className="sheet-body">
        <div className="sheet-head">
          <strong>{plan.name}</strong>
          <button onClick={onClose}>Fermer</button>
        </div>
        <div className="sub">Exercice {focus.exerciseNumber}/{v.exerciseCount}{ex.room ? ` · 📍 ${ex.room}` : ""}</div>
        <h2 className="sheet-ex">{ex.name}</h2>
        <div className="sheet-now">
          <span>Série {focus.setNumber}/{focus.setCount} {v.phase === "set" ? "en cours" : "à préparer"}</span>
          <b>
            {set.durationSec ? fmtDuration(set.durationSec) : v.phase === "set" ? `${v.reps} / ${set.reps} reps` : `${set.reps} reps`}
            {set.loadKg ? ` · ${set.loadKg} kg` : ""}
          </b>
        </div>
        <table className="sets">
          <thead><tr><th>Série</th><th>Prévu</th><th>Fait</th><th>Repos</th></tr></thead>
          <tbody>
            {ex.sets.map((x, j) => {
              const done = plan.done.find((d) => d.exerciseIndex === exIndex && d.setIndex === j);
              return (
                <tr key={j} className={done ? "done" : j === focus.setNumber - 1 ? "now" : ""}>
                  <td>{j + 1}</td>
                  <td>{amountOf(x.reps, x.durationSec)}{x.loadKg ? ` × ${x.loadKg} kg` : ""}</td>
                  <td>{done ? `✓ ${amountOf(done.reps, x.durationSec)}${done.loadKg ? ` × ${done.loadKg}` : ""}` : v.phase === "set" && j === focus.setNumber - 1 && !x.durationSec ? `${v.reps}…` : "–"}</td>
                  <td>{fmtDuration(x.restSec)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {set.note && <><h3>Note de la série</h3><p className="note pre">{set.note}</p></>}
        {ex.notes && <><h3>Consignes</h3><p className="pre">{ex.notes}</p></>}
        <h3>Séance</h3>
        {w.subtitle && <p className="sub">{w.subtitle}</p>}
        {w.objective && <p><strong>Objectif :</strong> {w.objective}</p>}
        {w.durationMin && <p><strong>Durée :</strong> {w.durationMin} min</p>}
        {w.notes && <p className="pre">{w.notes}</p>}
        {w.exercises.map((other, i) =>
          i === exIndex ? null : (
            <details key={i} className={i < exIndex ? "done" : ""}>
              <summary>{i < exIndex ? "✓ " : ""}{i + 1}. {other.name} · {summarize(other)}</summary>
              {other.room && <p className="sub">📍 {other.room}</p>}
              {other.notes && <p className="pre">{other.notes}</p>}
              {other.sets.some((x) => x.note) && <p className="note">{[...new Set(other.sets.map((x) => x.note).filter(Boolean))].join(" · ")}</p>}
            </details>
          ),
        )}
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

/** The set to load and get ready for: during the rest, and until it is started. */
function Prepare({ set, change, room }: { set: UpcomingSet; change: boolean; room?: string }) {
  return (
    <div className={`prepare${change ? " change" : ""}`}>
      <div className="prepare-label">{change ? "⇄ Changement d'exercice" : "À préparer"} · série {set.setNumber}/{set.setCount}</div>
      <div className="prepare-name">{set.exerciseName}</div>
      <div className="prepare-figures">
        {set.loadKg ? <span><b>{set.loadKg}</b> kg</span> : null}
        <span><b>{amountOf(set.reps, set.durationSec)}</b> {set.durationSec ? "" : "reps"}</span>
      </div>
      {set.note && <div className="prepare-note">{set.note}</div>}
      {room && <div>📍 {room}</div>}
    </div>
  );
}

/** Session screen for a phone or a TV: the number fills the screen, thumb-sized buttons at the bottom. */
export function LiveScreen({ live, onClose }: { live: Live; onClose: () => void }) {
  const v = live.view;
  const rest = useCountdown(v);
  const total = useElapsed(live);
  const [sheet, setSheet] = useState(false);
  /** The set whose load is being typed ("exercise.set"): the field stays closed otherwise. */
  const [editing, setEditing] = useState("");
  useWakeLock(!!v && v.phase !== "finished");
  if (!v) return <p className="empty">Aucune séance en cours. Lance-en une depuis « Séances ».</p>;
  const send = (e: Record<string, unknown>) => void api.event(e).catch(() => undefined);
  const exs = live.plan?.workout.exercises ?? [];
  const here = exs[v.exerciseNumber - 1];
  const last = live.plan?.done[live.plan.done.length - 1];
  const lastKey = last ? `${last.exerciseIndex}.${last.setIndex}` : "";
  const label = { ready: "Prêt", set: "Série", rest: "Repos", finished: "Terminée" }[v.phase];
  // Rest: the following set. Ready: the server has already moved on, so the current one.
  const target: UpcomingSet | null =
    v.phase === "rest"
      ? v.next
      : v.phase === "ready" && v.exerciseName !== null && v.targetReps !== null
        ? { exerciseName: v.exerciseName, exerciseNumber: v.exerciseNumber, setNumber: v.setNumber, setCount: v.setCount, reps: v.targetReps, durationSec: v.targetDurationSec, loadKg: v.loadKg, note: v.note, cue: null }
        : null;
  const previousExercise = v.phase === "rest" ? v.exerciseNumber : last ? last.exerciseIndex + 1 : undefined;
  const room = target ? exs[target.exerciseNumber - 1]?.room : undefined;
  const change = !!target && previousExercise !== undefined && target.exerciseNumber !== previousExercise;
  return (
    <div className={`live phase-${v.phase}`}>
      <div className="live-top">
        <span className="phase">{v.paused ? "Pause" : label}</span>
        {live.plan && v.phase !== "finished" && <button className="ghost small" onClick={() => setSheet(true)}>ℹ Séance</button>}
        {v.phase !== "finished" && total !== null && <span className="total" aria-label="Temps total de la séance">⏱ {fmtDuration(total)}</span>}
        <span className="hr">{v.heartRate ? `♥ ${v.heartRate}` : ""}</span>
        <span>{live.connected ? "●" : "○ reconnexion…"}</span>
      </div>
      {v.phase === "finished" ? (
        <>
          <h1 className="exercise">Bravo, séance terminée</h1>
          {total !== null && <div className="sub">Durée totale : <strong>{fmtDuration(total)}</strong></div>}
          {live.plan && <LastLoad plan={live.plan} sessionId={live.sessionId} />}
          <div className="controls"><button onClick={onClose}>Retour</button></div>
        </>
      ) : (
        <>
          {v.phase === "set" ? (
            <div className="live-body">
              <div className="live-head">
                <h1 className="exercise">{v.exerciseName}</h1>
                <div className="sub">
                  Série {v.setNumber}/{v.setCount}
                  {v.loadKg ? <> · <strong>{v.loadKg} kg</strong></> : null}
                </div>
                {v.note && <div className="note">{v.note}</div>}
              </div>
              <div className="huge" aria-live="polite">
                {v.targetDurationSec !== null ? (rest === null ? "—" : fmtDuration(rest)) : v.reps}
                <small>{v.targetDurationSec === null ? `sur ${v.targetReps} reps` : rest === 0 ? "temps écoulé" : `sur ${fmtDuration(v.targetDurationSec)}`}</small>
              </div>
              <div className="live-foot">
                {v.cue && <button className="ghost cue" onClick={() => setSheet(true)}><span>{v.cue}</span></button>}
                {v.next && v.next.exerciseNumber === v.exerciseNumber && (
                  <div className="sub then">
                    Ensuite : série {v.next.setNumber}/{v.next.setCount} · {v.next.loadKg ? `${v.next.loadKg} kg × ` : ""}{amountOf(v.next.reps, v.next.durationSec)}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="live-body">
              {v.phase === "rest" && <div className="huge" aria-live="polite">{rest === null ? "—" : fmtDuration(rest)}</div>}
              {target && <Prepare set={target} change={change} room={change || v.phase === "ready" ? room : undefined} />}
              <div className="live-foot">
                {last && live.plan && (
                  <div className="done-line">
                    <span>
                      Fait : {exs[last.exerciseIndex]?.name}, série {last.setIndex + 1} · {amountOf(last.reps, exs[last.exerciseIndex]?.sets[last.setIndex]?.durationSec)}{exs[last.exerciseIndex]?.sets[last.setIndex]?.durationSec ? "" : " reps"}
                      {last.loadKg !== null ? <> · <strong>{last.loadKg} kg</strong></> : null}
                    </span>
                    <button className="ghost small" aria-expanded={editing === lastKey} onClick={() => setEditing(editing === lastKey ? "" : lastKey)}>✎ Charge</button>
                  </div>
                )}
                {live.plan && editing === lastKey && <LastLoad plan={live.plan} sessionId={live.sessionId} />}
                {here?.notes && v.phase === "ready" && <button className="ghost cue" onClick={() => setSheet(true)}><span>{here.notes}</span></button>}
              </div>
            </div>
          )}
          <div className="controls">
            {v.phase === "ready" && <button className="main" onClick={() => send({ type: "set_started" })}>Démarrer la série</button>}
            {v.phase === "set" && (
              <>
                {v.targetDurationSec === null && <button className="main" onClick={() => send({ type: "rep", total: v.reps + 1 })}>+ 1 rep</button>}
                {v.targetDurationSec === null && <button className="ghost" onClick={() => send({ type: "rep_corrected", total: Math.max(0, v.reps - 1) })}>− 1</button>}
                <button className={v.targetDurationSec !== null ? "main" : "ghost"} onClick={() => send({ type: "set_finished" })}>Fin de série</button>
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
