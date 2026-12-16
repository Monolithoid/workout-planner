import { useEffect, useMemo, useRef, useState } from "react";
import { fmtDuration, type HrDetail } from "./api";

const H = 260;
const M = { l: 38, r: 12, t: 26, b: 24 };
const GAP_SEC = 30; // no line across a hole longer than this: the watch was not sending

type Set = HrDetail["sets"][number];
interface Span { k: number; set: Set; a: number; b: number }

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.max(260, Math.floor(el.clientWidth)));
    const ro = new ResizeObserver(() => setW(Math.max(260, Math.floor(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceStep(range: number, max: number, steps: number[]) {
  return steps.find((s) => range / s <= max) ?? steps[steps.length - 1]!;
}

const stats = (samples: [number, number][], a: number, b: number) => {
  const v = samples.filter(([t]) => t >= a && t <= b).map(([, bpm]) => bpm);
  return v.length ? { avg: Math.round(v.reduce((x, y) => x + y, 0) / v.length), max: Math.max(...v) } : null;
};

/** Heart rate over the whole session (exercise bands, set spans) or zoomed on one set. */
export function HeartRateChart({ d }: { d: HrDetail }) {
  const [ref, W] = useWidth();
  const [sel, setSel] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<{ t: number; bpm: number } | null>(null);

  const spans: Span[] = useMemo(
    () => d.sets.flatMap((s, k) => (s.startSec !== null && s.endSec !== null ? [{ k, set: s, a: s.startSec, b: s.endSec }] : [])),
    [d],
  );
  const label = (s: Set) => `${d.exercises[s.exerciseIndex]?.name ?? "?"} · série ${s.setIndex + 1}/${d.exercises[s.exerciseIndex]?.sets ?? "?"}`;

  if (d.samples.length === 0) return <p className="empty">Pas de fréquence cardiaque enregistrée pour cette séance.</p>;

  // ---- view window ----
  const chosen = sel === null ? undefined : spans.find((x) => x.k === sel);
  const next = chosen ? spans.find((x) => x.k > chosen.k) : undefined;
  const t0 = chosen ? Math.max(0, chosen.a - 15) : 0;
  const t1 = chosen ? (next ? next.a : Math.min(d.durationSec, chosen.b + 90)) : Math.max(d.durationSec, d.samples[d.samples.length - 1]![0]);
  const pts = d.samples.filter(([t]) => t >= t0 && t <= t1);
  const bpms = (pts.length ? pts : d.samples).map(([, v]) => v);
  const lo0 = Math.floor((Math.min(...bpms) - 5) / 10) * 10;
  const hi0 = Math.ceil((Math.max(...bpms) + 5) / 10) * 10;
  const lo = Math.max(0, hi0 - lo0 < 20 ? lo0 - 10 : lo0);
  const hi = hi0 - lo0 < 20 ? hi0 + 10 : hi0;
  const pw = W - M.l - M.r;
  const ph = H - M.t - M.b;
  const x = (t: number) => M.l + ((t - t0) / Math.max(1, t1 - t0)) * pw;
  const y = (v: number) => M.t + (1 - (v - lo) / (hi - lo)) * ph;

  const yStep = niceStep(hi - lo, 5, [10, 20, 25, 50]);
  const yTicks: number[] = [];
  for (let v = Math.ceil(lo / yStep) * yStep; v <= hi; v += yStep) yTicks.push(v);
  const xStep = niceStep(t1 - t0, Math.max(3, Math.floor(pw / 70)), [10, 30, 60, 120, 300, 600, 900, 1800]);
  const xTicks: number[] = [];
  for (let t = Math.ceil(t0 / xStep) * xStep; t <= t1; t += xStep) xTicks.push(t);

  // Line, broken across long holes.
  const segs: string[] = [];
  let cur: string[] = [];
  let last = -Infinity;
  for (const [t, v] of pts) {
    if (t - last > GAP_SEC && cur.length) { segs.push(cur.join(" ")); cur = []; }
    cur.push(`${cur.length ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`);
    last = t;
  }
  if (cur.length) segs.push(cur.join(" "));
  const avg = pts.length ? Math.round(pts.reduce((s, [, v]) => s + v, 0) / pts.length) : null;

  // Exercise bands: from the first set of an exercise to the first set of the next one.
  const firstOf = new globalThis.Map<number, number>();
  for (const s of spans) if (!firstOf.has(s.set.exerciseIndex)) firstOf.set(s.set.exerciseIndex, s.a);
  const order = [...firstOf.entries()].sort((p, q) => p[1] - q[1]);
  const bands = order.map(([ex, a], i) => ({ ex, a, b: order[i + 1]?.[1] ?? t1 }));

  const context = (t: number) => {
    const s = spans.find((z) => t >= z.a && t <= z.b);
    if (s) return label(s.set);
    const b = bands.find((z) => t >= z.a && t < z.b);
    return b ? `${d.exercises[b.ex]?.name ?? "?"} · repos` : "";
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = t0 + ((e.clientX - r.left - M.l) / pw) * (t1 - t0);
    let best: [number, number] | null = null;
    for (const p of pts) if (best === null || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
    setHover(best ? { t: best[0], bpm: best[1] } : null);
  };

  const hx = hover ? x(hover.t) : 0;
  const rows = spans.map((s) => ({ s, st: stats(d.samples, s.a, s.b) }));

  return (
    <div className="hr-chart" ref={ref}>
      <div className="row">
        <strong>{chosen ? label(chosen.set) : "Toute la séance"}</strong>
        <span className="row">
          {chosen && <button className="ghost" onClick={() => setSel(null)}>Toute la séance</button>}
          <button className="ghost" onClick={() => setTable((v) => !v)}>{table ? "Courbe" : "Tableau"}</button>
        </span>
      </div>
      {!table && (
        <div className="hr-plot">
          <svg width={W} height={H} role="img" aria-label={`Fréquence cardiaque, de ${Math.min(...bpms)} à ${Math.max(...bpms)} battements par minute`} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
            {bands.map((b, i) => {
              const a = Math.max(x(b.a), M.l);
              const z = Math.min(x(b.b), W - M.r);
              if (z <= a) return null;
              return (
                <g key={b.ex}>
                  <rect x={a} y={M.t} width={z - a} height={ph} className={i % 2 ? "band" : "band alt"} />
                  {z - a > 46 && (
                    <svg x={a} y={0} width={z - a} height={M.t}>
                      <text x={4} y={M.t - 9} className="lbl">{d.exercises[b.ex]?.name}</text>
                    </svg>
                  )}
                </g>
              );
            })}
            {yTicks.map((v) => (
              <g key={v}>
                <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} className="grid" />
                <text x={M.l - 6} y={y(v) + 4} textAnchor="end" className="axis">{v}</text>
              </g>
            ))}
            {xTicks.map((t) => (
              <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="axis">{fmtDuration(t)}</text>
            ))}
            {spans.map((s) => {
              const a = Math.max(x(s.a), M.l);
              const z = Math.min(x(s.b), W - M.r);
              if (z <= a) return null;
              return (
                <g key={s.k}>
                  <rect x={a} y={M.t} width={z - a} height={ph} className={s.k === sel ? "span on" : "span"} onClick={() => setSel(s.k === sel ? null : s.k)}>
                    <title>{label(s.set)}</title>
                  </rect>
                  {z - a > 22 && <text x={(a + z) / 2} y={M.t + 12} textAnchor="middle" className="axis" pointerEvents="none">S{s.set.setIndex + 1}</text>}
                </g>
              );
            })}
            {avg !== null && (
              <g pointerEvents="none">
                <line x1={M.l} x2={W - M.r} y1={y(avg)} y2={y(avg)} className="ref" />
                <text x={W - M.r - 2} y={y(avg) - 4} textAnchor="end" className="axis">moy. {avg}</text>
              </g>
            )}
            {segs.map((p, i) => <path key={i} d={p} className="line" />)}
            {hover && (
              <g pointerEvents="none">
                <line x1={hx} x2={hx} y1={M.t} y2={H - M.b} className="cross" />
                <circle cx={hx} cy={y(hover.bpm)} r={4} className="dot" />
              </g>
            )}
          </svg>
          {hover && (
            <div className="hr-tip" style={{ left: hx > W / 2 ? undefined : hx + 10, right: hx > W / 2 ? W - hx + 10 : undefined }}>
              <strong>♥ {hover.bpm}</strong>
              <span>{fmtDuration(hover.t)} · {context(hover.t) || "—"}</span>
            </div>
          )}
          <p className="hint">Touche une série pour la voir de près.</p>
        </div>
      )}
      {table && (
        <table>
          <thead><tr><th>Exercice</th><th>Série</th><th>Reps</th><th>Durée</th><th>♥ moy.</th><th>♥ max</th><th /></tr></thead>
          <tbody>
            {rows.map(({ s, st }) => (
              <tr key={s.k}>
                <td>{d.exercises[s.set.exerciseIndex]?.name}</td>
                <td>{s.set.setIndex + 1}</td>
                <td>{s.set.reps}/{s.set.targetReps}{s.set.loadKg ? ` · ${s.set.loadKg} kg` : ""}</td>
                <td>{fmtDuration(s.b - s.a)}</td>
                <td>{st?.avg ?? "–"}</td>
                <td>{st?.max ?? "–"}</td>
                <td><button className="ghost" onClick={() => { setSel(s.k); setTable(false); }}>Voir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
