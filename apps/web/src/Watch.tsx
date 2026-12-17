import { useCallback, useEffect, useRef, useState } from "react";
import type { SessionView } from "@workout/session";
import { fmtDuration, newId } from "./api";

interface QueuedEvent { id: string; seq: number; type: string; [k: string]: unknown }
interface Program { name: string; ex: { n: string; s: number[][] }[] }

const TOKEN_KEY = "watch-sim-token";

/** Watch simulator: speaks only the /watch HTTP protocol, like the real app will. */
export function WatchSimulator() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY) ?? "");
  const [code, setCode] = useState("");
  const [view, setView] = useState<SessionView | null>(null);
  const [program, setProgram] = useState<Program | null>(null);
  const [pending, setPending] = useState(0);
  const [offline, setOffline] = useState(false);
  const [latency, setLatency] = useState(800);
  const [auto, setAuto] = useState(false);
  const [bpm, setBpm] = useState(95);
  const [msg, setMsg] = useState("");
  const [now, setNow] = useState(Date.now());

  const queue = useRef<QueuedEvent[]>([]);
  const seq = useRef(0);
  const localReps = useRef(0);
  const sync = useRef({ offline, latency });
  sync.current = { offline, latency };
  const received = useRef({ at: Date.now(), sec: null as number | null, rev: -1 });
  const sending = useRef(false);

  const request = useCallback(
    async (method: string, path: string, body?: unknown) => {
      await new Promise((r) => setTimeout(r, sync.current.latency));
      if (sync.current.offline) throw new Error("offline");
      const res = await fetch(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: res.status, data };
    },
    [token],
  );

  const absorb = useCallback((s: SessionView, rev: number) => {
    if (rev < received.current.rev) return;
    received.current = { at: Date.now(), sec: s.phase === "set" ? s.effortRemainingSec : s.restRemainingSec, rev };
    if (s.phase !== "set") localReps.current = s.reps;
    setView(s);
  }, []);

  const flush = useCallback(async () => {
    if (sending.current || !token) return;
    sending.current = true;
    try {
      if (queue.current.length > 0) {
        const batch = queue.current.slice(0, 50);
        const r = await request("POST", "/watch/events", { events: batch });
        if (r.status === 200) {
          const ack = new Set(r.data.ack as string[]);
          queue.current = queue.current.filter((e) => !ack.has(e.id));
          absorb(r.data.s as SessionView, r.data.rev as number);
          setMsg("");
        } else if (r.status === 409) {
          queue.current = [];
          setView(null);
          setMsg("Plus de séance active.");
        } else if (r.status === 401) setMsg("Appareil révoqué : appaire-le à nouveau.");
        else if (r.status === 400) queue.current = queue.current.slice(batch.length);
      } else {
        const r = await request("GET", "/watch/state");
        if (r.status === 200) {
          absorb(r.data.s as SessionView, r.data.rev as number);
          setMsg("");
        } else if (r.status === 409) setView(null);
        else if (r.status === 401) setMsg("Appareil révoqué : appaire-le à nouveau.");
      }
    } catch {
      setMsg("Réseau coupé : les événements sont gardés et renvoyés.");
    } finally {
      sending.current = false;
      setPending(queue.current.length);
    }
  }, [request, absorb, token]);

  const emit = useCallback(
    (type: string, extra: Record<string, unknown> = {}) => {
      queue.current.push({ id: newId(), seq: seq.current++, type, ...extra });
      setPending(queue.current.length);
      void flush();
    },
    [flush],
  );

  // Poll every 3 s (the watch cannot be pushed to), and tick the local rest countdown.
  useEffect(() => {
    if (!token) return;
    void request("GET", "/watch/workout").then((r) => r.status === 200 && setProgram(r.data as unknown as Program)).catch(() => undefined);
    const poll = setInterval(() => void flush(), 3000);
    const tick = setInterval(() => setNow(Date.now()), 500);
    void flush();
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [token, flush, request]);

  // Reload the program when a new session starts.
  const sessionRev = view?.revision === 1 || view?.phase === "ready" && view.exerciseNumber === 1 && view.setNumber === 1;
  useEffect(() => {
    if (!token || !sessionRev) return;
    void request("GET", "/watch/workout").then((r) => r.status === 200 && setProgram(r.data as unknown as Program)).catch(() => undefined);
  }, [sessionRev, token, request]);

  // Automatic reps and heart rate, to look like a real workout.
  useEffect(() => {
    if (!auto || view?.phase !== "set" || view.targetDurationSec !== null) return;
    const t = setInterval(() => {
      localReps.current += 1;
      emit("rep", { total: localReps.current });
    }, 2200);
    return () => clearInterval(t);
  }, [auto, view?.phase, emit]);
  // Refs keep the 5 s timer running: depending on `view` would restart it at every session update.
  const viewRef = useRef(view);
  viewRef.current = view;
  const bpmRef = useRef(bpm);
  useEffect(() => {
    if (!token) return;
    const t = setInterval(() => {
      const v = viewRef.current;
      if (!v || v.phase === "finished") return;
      const next = Math.round(Math.min(175, Math.max(70, bpmRef.current + (v.phase === "set" ? 4 : -3) + (Math.random() * 4 - 2))));
      bpmRef.current = next;
      setBpm(next);
      emit("heart_rate", { bpm: next });
    }, 5000);
    return () => clearInterval(t);
  }, [token, emit]);

  const pair = async () => {
    setMsg("");
    const res = await fetch("/watch/pair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.trim().toUpperCase(), name: "Simulateur Venu 3" }) });
    const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
    if (res.ok && data.token) {
      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
      setCode("");
    } else setMsg(res.status === 429 ? "Trop d'essais, attends une minute." : "Code invalide ou expiré.");
  };

  if (!token)
    return (
      <div className="watch-wrap">
        <div className="watch"><div className="screen">
          <p>Entre le code d'appairage affiché sur le site (« Appareils »).</p>
          <input className="code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="123456" inputMode="numeric" />
          <button onClick={pair} disabled={code.length < 4}>Appairer</button>
          {msg && <p className="error">{msg}</p>}
        </div></div>
      </div>
    );

  const timed = view?.phase === "set" && view.targetDurationSec !== null;
  const counting = (view?.phase === "rest" || timed) && !view?.paused && received.current.sec !== null;
  const restLeft = counting
    ? Math.max(0, received.current.sec! - Math.floor((now - received.current.at) / 1000))
    : (timed ? view?.effortRemainingSec : view?.restRemainingSec) ?? null;
  const reps = view?.phase === "set" ? Math.max(view.reps, localReps.current) : (view?.reps ?? 0);

  return (
    <div className="watch-wrap">
      <div className="watch">
        <div className="screen">
          {!view ? (
            <p>{program ? `Programme chargé : ${program.name}` : "Aucune séance. Lance-en une sur le site."}</p>
          ) : view.phase === "finished" ? (
            <p>Séance terminée</p>
          ) : (
            <>
              <div className="w-name">{view.exerciseName}</div>
              <div className="w-small">{view.exerciseNumber}/{view.exerciseCount} · série {view.setNumber}/{view.setCount}</div>
              {view.phase === "rest" || timed ? <div className="w-big">{restLeft === null ? "—" : fmtDuration(restLeft)}</div> : <div className="w-big">{reps}<small>/{view.targetReps}</small></div>}
              <div className="w-small">♥ {bpm}{view.loadKg ? ` · ${view.loadKg} kg` : ""}{view.paused ? " · pause" : ""}</div>
              <div className="w-buttons">
                {view.phase === "ready" && <button onClick={() => { localReps.current = 0; emit("set_started"); }}>Start</button>}
                {view.phase === "set" && (<>
                  {!timed && <button onClick={() => { localReps.current += 1; emit("rep", { total: localReps.current }); }}>+1</button>}
                  <button onClick={() => emit("set_finished")}>Fin</button>
                </>)}
                {view.phase === "rest" && <button onClick={() => emit("rest_skipped")}>Passer</button>}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="panel">
        <label><input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} /> Couper le réseau</label>
        <label>Latence : {latency} ms<input type="range" min={0} max={3000} step={100} value={latency} onChange={(e) => setLatency(Number(e.target.value))} /></label>
        <label><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Répétitions automatiques</label>
        <p>{pending} événement(s) en attente d'envoi</p>
        {msg && <p className="error">{msg}</p>}
        <button className="ghost danger" onClick={() => { localStorage.removeItem(TOKEN_KEY); setToken(""); setView(null); queue.current = []; }}>Désappairer</button>
      </div>
    </div>
  );
}
