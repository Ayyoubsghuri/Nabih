import { useEffect, useId, useRef, useState } from "react";
import { ChartKind } from "@/src/types/chat";
import { OTHER, PALETTE } from "@/src/lib/palette";
import { axis, curve, fmt, fmtAxis, useLiquid } from "./motion";

export interface PlotSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
  /** Same series, period before: drawn dashed. */
  previous?: number[];
}

interface Props {
  kind: Exclude<ChartKind, "pie">;
  labels: string[];
  series: PlotSeries[];
  height?: number;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A column whose top is a liquid surface: it ripples while the level moves, then settles flat with rounded corners. */
function column(x: number, w: number, base: number, y: number, speed: number, time: number, phase: number): string {
  const h = base - y;
  const dir = h >= 0 ? 1 : -1;
  const amp = Math.min(9, Math.abs(speed) * 0.02, Math.abs(h) * 0.4);
  if (amp > 0.35) {
    const a = Math.sin(time * 15 + phase) * amp;
    return `M${x},${base}V${y + a}C${x + w * 0.3},${y - a * 1.6} ${x + w * 0.6},${y + a * 1.8} ${x + w},${y - a}V${base}Z`;
  }
  const r = Math.min(4, w / 2, Math.abs(h));
  return `M${x},${base}V${y + r * dir}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r * dir}V${base}Z`;
}

export function LiquidChart({ kind, labels, series, height = 290 }: Props) {
  const { ref, w } = useWidth();
  const uid = useId().replace(/\W/g, "");
  const [at, setAt] = useState<number | null>(null);
  const n = labels.length;

  const all = series.flatMap((s) => [...s.values, ...(s.previous ?? [])]).filter(Number.isFinite);
  const lo = Math.min(0, ...all);
  const hi = Math.max(0, ...all);
  const ticks = axis(lo, hi || 1);
  const [y0, y1] = [ticks[0], ticks[ticks.length - 1]];
  const big = Math.max(Math.abs(y0), Math.abs(y1)) >= 10000;

  const left = Math.max(...ticks.map((t) => fmtAxis(t, big).length)) * 6.4 + 12;
  const plotW = Math.max(10, w - left - 12);
  const slot = plotW / Math.max(1, kind === "bar" ? n : n - 1);
  // Names that do not fit side by side are written at an angle; when there are many, one in two, three...
  const longest = Math.max(1, ...labels.map((l) => Math.min(16, l.length))) * 6.1;
  const every = Math.max(1, Math.ceil((longest + 10) / slot));
  const slanted = kind === "bar" && every > 1;
  const skip = slanted ? Math.max(1, Math.ceil(15 / slot)) : every;
  const bottom = slanted ? Math.min(82, longest * 0.68 + 20) : 26;
  const top = 14;
  const plotH = height - top - bottom;
  const Y = (v: number) => top + plotH - ((v - y0) / (y1 - y0)) * plotH;
  const X = (i: number) => (kind === "bar" ? left + slot * (i + 0.5) : n < 2 ? left + plotW / 2 : left + slot * i);
  const base = Y(0);

  // Heights in pixels above the zero line, all in one spring system: series, then points.
  const target = series.flatMap((s) => s.values.map((v) => base - Y(Number.isFinite(v) ? v : 0)));
  const { value, speed, time } = useLiquid(w ? target : target.map(() => 0));
  const height_ = (si: number, i: number) => value[si * n + i] ?? 0;

  const gap = 2;
  const barW = Math.max(2, Math.min(24, (slot * 0.68 - gap * (series.length - 1)) / Math.max(1, series.length)));
  const groupW = barW * series.length + gap * (series.length - 1);

  const move = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left - left;
    setAt(Math.max(0, Math.min(n - 1, kind === "bar" ? Math.floor(px / slot) : Math.round(px / slot))));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    setAt((a) => Math.max(0, Math.min(n - 1, (a ?? (e.key === "ArrowRight" ? -1 : n)) + (e.key === "ArrowRight" ? 1 : -1))));
  };
  const peak = at !== null ? Math.min(...series.map((s) => Y(s.values[at] ?? 0))) : 0;

  return (
    <div
      ref={ref}
      className="relative w-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height }}
      tabIndex={0}
      role="group"
      aria-label={`${series.map((s) => s.label).join(", ")}: ${n} points. Use the arrow keys to read the values.`}
      onPointerMove={move}
      onPointerLeave={() => setAt(null)}
      onBlur={() => setAt(null)}
      onKeyDown={onKey}
    >
      {w > 0 && (
        <svg data-chart width={w} height={height} className="block overflow-visible" style={{ fontFamily: "var(--font-sans)" }}>
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`${uid}g${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={s.color} stopOpacity={0.24} />
                <stop offset="1" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {kind !== "bar" && labels.map((_, i) => (i % skip === 0 ? <line key={i} x1={X(i)} x2={X(i)} y1={top} y2={top + plotH} stroke="var(--border)" /> : null))}
          {ticks.map((t) => (
            <g key={t}>
              {(kind === "bar" || t === 0) && <line x1={left} x2={left + plotW} y1={Y(t)} y2={Y(t)} stroke={t === 0 ? "var(--border-strong)" : "var(--border)"} />}
              <text x={left - 9} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--subtle-foreground)">
                {fmtAxis(t, big)}
              </text>
            </g>
          ))}
          {labels.map((l, i) =>
            i % skip ? null : slanted ? (
              <text key={i} transform={`translate(${X(i) + 3},${top + plotH + 14}) rotate(-38)`} textAnchor="end" direction="ltr" fontSize="11" fill="var(--subtle-foreground)">
                {cut(l, 16)}
              </text>
            ) : (
              <text key={i} x={X(i)} y={height - 6} textAnchor={kind !== "bar" && n > 1 && i === n - 1 ? "end" : kind !== "bar" && i === 0 && longest / 2 > left ? "start" : "middle"} direction="ltr" fontSize="11" fill="var(--subtle-foreground)">
                {cut(l, 16)}
              </text>
            )
          )}

          {kind === "bar"
            ? series.map((s, si) =>
                s.values.map((v, i) => (
                  <path
                    key={`${s.key}${i}`}
                    d={column(X(i) - groupW / 2 + si * (barW + gap), barW, base, base - height_(si, i), speed[si * n + i] ?? 0, time, i * 0.9 + si)}
                    fill={s.color}
                    opacity={at === null || at === i ? 1 : 0.42}
                    style={{ transition: "opacity 0.18s" }}
                  />
                ))
              )
            : series.map((s, si) => {
                const pts = s.values.map((_, i) => [X(i), base - height_(si, i)] as [number, number]);
                const line = curve(pts);
                return (
                  <g key={s.key}>
                    {(kind === "area" ? si === 0 || series.length < 3 : false) && pts.length > 1 && (
                      <path d={`${line}L${pts[pts.length - 1][0]},${base}L${pts[0][0]},${base}Z`} fill={`url(#${uid}g${si})`} />
                    )}
                    {s.previous && <path d={curve(s.previous.map((v, i) => [X(i), Y(v)] as [number, number]))} fill="none" stroke={s.color} strokeWidth="1.5" strokeDasharray="4 4" opacity="0.55" />}
                    <path d={line} fill="none" stroke={s.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    {pts.length === 1 && <circle cx={pts[0][0]} cy={pts[0][1]} r="4" fill={s.color} />}
                  </g>
                );
              })}

          {kind === "bar" && series.length === 1 && n > 1 && (() => {
            const i = series[0].values.indexOf(Math.max(...series[0].values));
            return i >= 0 && at === null ? (
              <text x={X(i)} y={base - height_(0, i) - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--foreground)">{fmt(series[0].values[i])}</text>
            ) : null;
          })()}

          {at !== null && kind !== "bar" && (
            <g>
              <line x1={X(at)} x2={X(at)} y1={top} y2={top + plotH} stroke="var(--foreground)" strokeDasharray="3 3" opacity="0.7" />
              {series.map((s, si) => (
                <circle key={s.key} cx={X(at)} cy={base - height_(si, at)} r="4.5" fill="var(--surface)" stroke={s.color} strokeWidth="2.5" />
              ))}
            </g>
          )}
        </svg>
      )}
      {at !== null && w > 0 && labels[at] !== undefined && (
        <div
          className="chart-tip"
          role="status"
          style={{
            transform: `translate(${X(at) > w / 2 ? `calc(${X(at) - 14}px - 100%)` : `${X(at) + 14}px`}, ${Math.max(0, Math.min(height - 40 - series.length * 24, peak - 20))}px)`,
          }}
        >
          <p dir="auto">{labels[at]}</p>
          {series.map((s) => (
            <div key={s.key}>
              <i style={{ background: s.color }} />
              <span dir="auto">{s.label}</span>
              <b>{fmt(s.values[at])}{s.previous?.[at] !== undefined && <em> / {fmt(s.previous[at])}</em>}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Ring split in rounded parts. More than six: the smallest are grouped. */
export function LiquidDonut({ items, height = 240 }: { items: Array<{ label: string; value: number }>; height?: number }) {
  const parts = foldParts(items);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const { value } = useLiquid(parts.map((p) => (total ? p.value / total : 0)), { stagger: 0.07 });
  const [on, setOn] = useState<number | null>(null);
  const R = 80;
  const W = 17;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const shown = on !== null ? parts[on] : null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
      <svg data-chart viewBox="0 0 200 200" width={height} height={height} style={{ fontFamily: "var(--font-sans)", maxWidth: "100%" }}>
        {parts.map((p, i) => {
          const f = Math.max(0, value[i]);
          const start = acc;
          acc += f;
          const len = f * C;
          // Round ends stick out by half the width: shorten the part so that a small gap stays.
          const inner = len - W - 3;
          const thin = inner < 0.5;
          return p.value > 0 && len > 0.4 ? (
            <circle
              key={p.label}
              cx="100"
              cy="100"
              r={R}
              fill="none"
              stroke={p.color}
              strokeWidth={on === i ? W + 5 : W}
              strokeLinecap={thin ? "butt" : "round"}
              strokeDasharray={`${thin ? Math.max(0.8, len - 2) : inner} ${C}`}
              strokeDashoffset={-(start * C + (thin ? 1 : W / 2 + 1.5))}
              transform="rotate(-90 100 100)"
              opacity={on === null || on === i ? 1 : 0.4}
              style={{ transition: "stroke-width .25s cubic-bezier(.3,1.8,.5,1), opacity .2s" }}
              onPointerEnter={() => setOn(i)}
              onPointerLeave={() => setOn(null)}
            />
          ) : null;
        })}
        <text x="100" y="102" textAnchor="middle" fontSize="25" fontWeight="600" fill="var(--foreground)">{shown ? `${((100 * shown.value) / total).toFixed(1)}%` : total >= 1e6 ? fmtAxis(total, true) : fmt(total)}</text>
        <text x="100" y="121" textAnchor="middle" fontSize="11" fill="var(--subtle-foreground)">{shown ? cut(shown.label, 20) : "Total"}</text>
      </svg>
      <ul className="min-w-[12rem] flex-1 space-y-1.5 text-[13px]">
        {parts.map((p, i) => (
          <li key={p.label} onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(null)} className="flex items-center gap-2.5 rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-surface-hover/60">
            <i className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} />
            <span dir="auto" className="min-w-0 truncate">{p.label}</span>
            <span className="mx-1 flex-1 border-b border-dotted border-border-strong" />
            <b className="font-semibold tabular-nums text-foreground">{fmt(p.value)}</b>
            <span className="w-12 text-right tabular-nums">{total ? ((100 * p.value) / total).toFixed(1) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One thin bar split in rounded parts. */
export function SplitBar({ items }: { items: Array<{ label: string; value: number }> }) {
  const parts = foldParts(items);
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const { value } = useLiquid(parts.map((p) => p.value / total), { stagger: 0.07 });
  return (
    <div className="flex h-2 gap-1" aria-hidden="true">
      {parts.map((p, i) => (p.value > 0 ? <i key={p.label} className="h-2 min-w-1 rounded-full" style={{ background: p.color, flex: `${Math.max(0.0001, value[i])} 1 0` }} /> : null))}
    </div>
  );
}

export function foldParts(items: Array<{ label: string; value: number }>) {
  const list = items.filter((i) => Number.isFinite(i.value) && i.value > 0).sort((a, b) => b.value - a.value);
  const head = list.length > 6 ? list.slice(0, 5) : list;
  const rest = list.slice(head.length);
  return [
    ...head.map((p, i) => ({ ...p, color: PALETTE[i] })),
    ...(rest.length ? [{ label: `Other · أخرى (${rest.length})`, value: rest.reduce((s, p) => s + p.value, 0), color: OTHER }] : []),
  ];
}

/** Small trend for a figure tile: columns for a few points, a filled line for more. */
export function Sparkline({ values, color = PALETTE[0], hot }: { values: number[]; color?: string; hot?: number }) {
  const W = 112;
  const H = 38;
  const min = Math.min(0, ...values);
  const max = Math.max(...values, min + 1e-9);
  const { value, speed, time } = useLiquid(values.map((v) => ((v - min) / (max - min || 1)) * (H - 6)), { stagger: 0.015 });
  const id = useId().replace(/\W/g, "");
  if (values.length < 2) return null;
  if (values.length > 26 || hot === undefined) {
    const pts = value.map((v, i) => [(i / (values.length - 1)) * (W - 8) + 2, H - 2 - v] as [number, number]);
    const d = curve(pts);
    const end = pts[pts.length - 1];
    return (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient>
        <path d={`${d}L${end[0]},${H}L${pts[0][0]},${H}Z`} fill={`url(#${id})`} />
        <path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" />
        <circle cx={end[0]} cy={end[1]} r="3" fill={color} />
      </svg>
    );
  }
  const slot = W / values.length;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {value.map((v, i) => (
        <path key={i} d={column(i * slot + slot * 0.14, slot * 0.72, H, H - Math.max(1.5, v), speed[i], time, i)} fill={i === hot ? color : "var(--border-strong)"} />
      ))}
    </svg>
  );
}

/** Ranked list: name, value, and a level that fills like a tube. */
export function RankList({ items }: { items: Array<{ label: string; value: number; note?: string }> }) {
  const top = Math.max(1e-9, ...items.map((i) => Math.abs(i.value)));
  const { value } = useLiquid(items.map((i) => Math.abs(i.value) / top), { stagger: 0.06 });
  return (
    <ol>
      {items.map((it, i) => (
        <li key={`${it.label}${i}`} className="border-t border-border py-2.5 first:border-t-0">
          <div className="flex items-baseline justify-between gap-3">
            <span dir="auto" className="truncate text-[13px] font-semibold text-foreground">{it.label}</span>
            <b className="text-[13px] font-semibold tabular-nums text-foreground">{fmt(it.value)}</b>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-muted">
            <i className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, value[i])) * 100}%`, background: PALETTE[0] }} />
          </div>
          {it.note && <p dir="auto" className="mt-1 truncate text-[11.5px] text-subtle-foreground">{it.note}</p>}
        </li>
      ))}
    </ol>
  );
}
