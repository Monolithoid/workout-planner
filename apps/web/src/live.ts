import { useEffect, useRef, useState } from "react";
import type { SessionView } from "@workout/session";

export interface Live { view: SessionView | null; connected: boolean }

/** State pushed by the server over WebSocket; reconnects by itself. */
export function useLive(): Live {
  const [live, setLive] = useState<Live>({ view: null, connected: false });
  useEffect(() => {
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/api/ws`);
      ws.onopen = () => setLive((l) => ({ ...l, connected: true }));
      ws.onmessage = (m) => {
        const msg = JSON.parse(String(m.data)) as { type: string; view?: SessionView };
        setLive({ view: msg.type === "state" ? (msg.view ?? null) : null, connected: true });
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

/** Rest countdown: the server sends a duration; count down locally from its arrival. */
export function useCountdown(view: SessionView | null): number | null {
  const base = useRef<{ rev: number; at: number; sec: number | null }>({ rev: -1, at: 0, sec: null });
  const [, force] = useState(0);
  if (view && base.current.rev !== view.revision) base.current = { rev: view.revision, at: Date.now(), sec: view.restRemainingSec };
  const running = view?.phase === "rest" && !view.paused && base.current.sec !== null;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => force((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [running]);
  if (!view || base.current.sec === null) return null;
  if (!running) return base.current.sec;
  return Math.max(0, base.current.sec - Math.floor((Date.now() - base.current.at) / 1000));
}
