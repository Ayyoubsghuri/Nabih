import { useEffect, useRef, useState } from "react";

/**
 * Numbers that flow to their new values like a liquid: each one is a spring, and each starts a little after
 * the one before, so a change runs through the chart as a wave. `speed` is how fast each one is moving.
 */
export function useLiquid(target: number[], { from = 0, stagger = 0.022 } = {}): { value: number[]; speed: number[]; time: number } {
  const st = useRef<{ x: number[]; v: number[] }>({ x: [], v: [] });
  const [, draw] = useState(0);
  const time = useRef(0);
  const key = target.join("|");

  useEffect(() => {
    const s = st.current;
    const n = target.length;
    while (s.x.length < n) s.x.push(from), s.v.push(0);
    s.x.length = s.v.length = n;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      s.x = [...target];
      s.v = target.map(() => 0);
      draw((k) => k + 1);
      return;
    }
    const range = Math.max(1e-9, ...target.map((t, i) => Math.abs(t - s.x[i])), ...target.map(Math.abs));
    const start = performance.now();
    let last = start;
    let raf = 0;
    const step = Math.min(stagger, 0.5 / Math.max(1, n));
    const tick = (now: number) => {
      const total = (now - start) / 1000;
      let dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time.current += dt;
      let moving = false;
      for (; dt > 0; dt -= 0.008) {
        const h = Math.min(dt, 0.008);
        for (let i = 0; i < n; i++) {
          if (total < i * step) {
            moving = true;
            continue;
          }
          const a = (target[i] - s.x[i]) * 95 - s.v[i] * 11.5;
          s.v[i] += a * h;
          s.x[i] += s.v[i] * h;
          if (Math.abs(target[i] - s.x[i]) > range * 5e-4 || Math.abs(s.v[i]) > range * 5e-3) moving = true;
        }
      }
      if (!moving) {
        s.x = [...target];
        s.v = target.map(() => 0);
      }
      draw((k) => k + 1);
      if (moving) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const s = st.current;
  return { value: target.map((_, i) => s.x[i] ?? from), speed: target.map((_, i) => s.v[i] ?? 0), time: time.current };
}

/** Smooth curve through the points that never goes above or below the data (monotone cubic). */
export function curve(pts: Array<[number, number]>): string {
  const n = pts.length;
  if (!n) return "";
  if (n < 3) return `M${pts.map((p) => p.map((v) => v.toFixed(2)).join(",")).join("L")}`;
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0] || 1e-6);
  const sl = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / dx[i]);
  const m = pts.map((_, i) => (i === 0 ? sl[0] : i === n - 1 ? sl[n - 2] : sl[i - 1] * sl[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / sl[i - 1] + (dx[i] + 2 * dx[i - 1]) / sl[i])));
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(pts[i][0] + h).toFixed(2)},${(pts[i][1] + m[i] * h).toFixed(2)} ${(pts[i + 1][0] - h).toFixed(2)},${(pts[i + 1][1] - m[i + 1] * h).toFixed(2)} ${pts[i + 1][0].toFixed(2)},${pts[i + 1][1].toFixed(2)}`;
  }
  return d;
}

/** Round axis steps covering min..max. */
export function axis(min: number, max: number, count = 4): number[] {
  if (min === max) max = min + 1;
  const raw = (max - min) / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw)!;
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  return Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => Number((lo + i * step).toPrecision(12)));
}

export const fmt = (v: number) => (Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 }) : "–");
export const fmtAxis = (v: number, big: boolean) => (big ? Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v) : fmt(v));
