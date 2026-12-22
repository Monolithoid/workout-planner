import { useEffect, useRef, useState } from "react";
import type { SessionView, Workout } from "@workout/session";

/** The whole workout of the running session (header, notes, exercises): site only, not sent to the watch. */
export interface Plan {
  name: string;
  workout: Workout;
  /** Sets already done, with the load really used (null = none given). */
  done: { exerciseIndex: number; setIndex: number; reps: number; loadKg: number | null }[];
}
export interface Live {
  sessionId?: string;
  view: SessionView | null;
  plan: Plan | null;
  connected: boolean;
  /** Total time of the session when the last state arrived, and when that was. */
  elapsed?: { sec: number; at: number };
}

/** State pushed by the server over WebSocket; reconnects by itself. */
export function useLive(): Live {
  const [live, setLive] = useState<Live>({ view: null, plan: null, connected: false });
  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/ws`);
      ws.onopen = () => setLive((l) => ({ ...l, connected: true }));
      ws.onmessage = (m) => {
        const msg = JSON.parse(String(m.data)) as { type: string; sessionId?: string; view?: SessionView; plan?: Plan; elapsedSec?: number };
        const state = msg.type === "state";
        setLive({ sessionId: state ? msg.sessionId : undefined, view: state ? (msg.view ?? null) : null, plan: state ? (msg.plan ?? null) : null, connected: true, elapsed: state && msg.elapsedSec !== undefined ? { sec: msg.elapsedSec, at: Date.now() } : undefined });
      };
      ws.onclose = () => {
        setLive((l) => ({ ...l, connected: false }));
        if (!closed) timer = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, []);
  return live;
}

/** Rest countdown, or effort countdown of a timed set: the server sends a duration; count down locally from its arrival. */
export function useCountdown(view: SessionView | null): number | null {
  const base = useRef<{ rev: number; at: number; sec: number | null }>({ rev: -1, at: 0, sec: null });
  const [, force] = useState(0);
  if (view && base.current.rev !== view.revision) base.current = { rev: view.revision, at: Date.now(), sec: view.phase === "set" ? view.effortRemainingSec : view.restRemainingSec };
  const running = (view?.phase === "rest" || (view?.phase === "set" && view.targetDurationSec !== null)) && !view.paused && base.current.sec !== null;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [running]);
  if (!view || base.current.sec === null) return null;
  if (!running) return base.current.sec;
  return Math.max(0, base.current.sec - Math.floor((Date.now() - base.current.at) / 1000));
}

/** Total time of the session, running until it is finished. */
export function useElapsed(live: Live): number | null {
  const [, force] = useState(0);
  const running = !!live.elapsed && live.view?.phase !== "finished";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [running]);
  if (!live.elapsed) return null;
  return live.elapsed.sec + (running ? Math.floor((Date.now() - live.elapsed.at) / 1000) : 0);
}
