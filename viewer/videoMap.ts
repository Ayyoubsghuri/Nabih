/**
 * The map scenes of the videos: the world drawn from data/map, a camera that comes near, routes that advance, countries
 * and figures that light up. See server/videoMap.ts for what it is given.
 */
export interface MapScene {
  points: Array<{ name: string; x: number; y: number; value?: number }>;
  route: boolean;
  countries: string[];
  values?: Record<string, number>;
  unit?: string;
  view?: number[];
  shapes?: Array<{ kind: "point" | "line" | "area"; name: string; c: number[][][] }>;
  lang: "ar" | "fr" | "en";
}
interface Land { id: string; en: string; fr: string; ar: string; at: [number, number]; box: number[]; lo: number[][]; hi: number[][] }
export interface World { steps: number; countries: Land[] }
interface Kit {
  g: CanvasRenderingContext2D; W: number; H: number; u: number; M: number; world?: World;
  style: { background: string; text_color: string; accent: string; second: string; template: string };
  font: (px: number, weight?: number) => string;
  mix: (a: string, b: string, k: number) => string;
  alpha: (c: string, a: number) => string;
  clock: () => number;
  pulse: () => number;
}
type XY = [number, number];
interface Box { x: number; y: number; w: number; h: number }
const D = Math.PI / 180;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;
const smooth = (x: number) => ((x = clamp(x)), x * x * x * (x * (6 * x - 15) + 10));
const arabic = (s: string) => /[\u0590-\u08ff]/.test(s);
/** Near: the shapes of the countries are true. */
const mercator = (x: number, y: number): XY => [x, -Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, y)) * D) / 2)) / D];
/** The whole world: the north is not made larger than it is (Natural Earth projection). */
const whole = (x: number, y: number): XY => {
  const p = y * D, a = p * p, b = a * a;
  return [x * (0.8707 - 0.131979 * a + b * (-0.013791 + b * (0.003971 * a - 0.001529 * b))), (-p * (1.007226 + a * (0.015085 + b * (-0.044475 + 0.028874 * a - 0.005916 * b)))) / D];
};

export function mapPainter(k: Kit) {
  const { g, W, H, u, M, style, font, mix, alpha } = k;
  const dark = parseInt(style.background.slice(1, 3), 16) * 0.3 + parseInt(style.background.slice(3, 5), 16) * 0.59 + parseInt(style.background.slice(5, 7), 16) * 0.11 < 128;
  const land = mix(style.background, style.text_color, dark ? 0.17 : 0.16);
  const edge = mix(style.background, dark ? "#000000" : "#ffffff", 0.3);
  const byId = new Map((k.world?.countries ?? []).map((c) => [c.id, c]));

  /** The countries as paths, for one projection. Made once. */
  const shapes = new Map<boolean, Array<{ id: string; box: number[]; lo: Path2D; hi: () => Path2D }>>();
  const pathsOf = (flat: boolean) => {
    let all = shapes.get(flat);
    if (all) return all;
    const to = flat ? whole : mercator, st = k.world!.steps;
    const trace = (rings: number[][]) => {
      const p = new Path2D(), b = [1e9, 1e9, -1e9, -1e9];
      for (const r of rings) {
        let [x, y] = [0, 0];
        for (let i = 0; i < r.length; i += 2) {
          (x += r[i]), (y += r[i + 1]);
          const [a, c] = to(x / st, y / st);
          if (i) p.lineTo(a, c);
          else p.moveTo(a, c);
          (b[0] = Math.min(b[0], a)), (b[1] = Math.min(b[1], c)), (b[2] = Math.max(b[2], a)), (b[3] = Math.max(b[3], c));
        }
        p.closePath();
      }
      return { p, b };
    };
    all = k.world!.countries.map((c) => {
      const far = trace(c.lo.length ? c.lo : c.hi);
      let near: Path2D | null = null;
      return { id: c.id, box: far.b, lo: far.p, hi: () => (near ??= trace(c.hi).p) };
    });
    shapes.set(flat, all);
    return all;
  };

  const fmt = (v: number) => (Math.abs(v) >= 1e9 ? `${+(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 }));

  /** All that does not change during the scene. */
  const plan = (m: MapScene, box: Box, d: number, inset: number[]) => {
    // Places one after the other the short way round, also across the Pacific.
    const pts = m.points.map((p) => ({ ...p }));
    if (m.route) for (let i = 1; i < pts.length; i++) pts[i].x += 360 * Math.round((pts[i - 1].x - pts[i].x) / 360);
    const lit = [...new Set([...m.countries, ...Object.keys(m.values ?? {})])].map((id) => byId.get(id)).filter((c): c is Land => Boolean(c));
    const ll: number[][] = [];
    if (m.view) ll.push([m.view[0], m.view[1]], [m.view[2], m.view[3]]);
    else {
      for (const p of pts) ll.push([p.x, p.y]);
      for (const s of m.shapes ?? []) for (const r of s.c) for (const p of r) ll.push(p);
      // A country named with its towns: the towns decide what is seen.
      if (!pts.length && !m.shapes?.length) for (const c of lit) ll.push([c.box[0], c.box[1]], [c.box[2], c.box[3]]);
    }
    const lon = ll.map((p) => p[0]);
    const flat = !m.route && Math.max(...lon) - Math.min(...lon) > 170;
    const to = flat ? whole : mercator;
    const xy = pts.map((p) => to(p.x, p.y));
    const all = ll.map((p) => to(p[0], p[1]));
    // The legs of the route are arcs, bent to the north.
    const legs = m.route ? xy.slice(1).map((b, i) => {
      const a = xy[i], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), side = dx >= 0 ? 1 : -1;
      const c: XY = [(a[0] + b[0]) / 2 + (dy * 0.2 * side), (a[1] + b[1]) / 2 - dx * 0.2 * side];
      return { a, b, c, len };
    }) : [];
    for (const l of legs) all.push([(l.a[0] + l.b[0] + 2 * l.c[0]) / 4, (l.a[1] + l.b[1] + 2 * l.c[1]) / 4]);
    const span = (i: number) => [Math.min(...all.map((p) => p[i])), Math.max(...all.map((p) => p[i]))];
    const [[x0, x1], [y0, y1]] = [span(0), span(1)];
    const pad = m.view || (!pts.length && !m.shapes) ? 1.12 : 1.36;
    // Pixels for one degree. Alone, a town is seen with its country.
    const least = pts.length === 1 && !m.shapes ? 13 : 2.6;
    const scale = Math.min(box.w / Math.max(least, (x1 - x0) * pad), box.h / Math.max(least * 0.7, (y1 - y0) * pad));
    const near = { s: scale, x: (x0 + x1) / 2 - (box.x + box.w / 2 - W / 2) / scale, y: (y0 + y1) / 2 - (box.y + box.h / 2 - H / 2) / scale };
    const least0 = Math.max(W / 360, (H / 300) * 0.9);
    const far = { s: Math.max(Math.min(least0, scale), scale / 7), x: near.x, y: near.y };
    if (far.s > scale * 0.8) far.s = scale * 0.8;
    if (flat) far.x = far.x * 0.6;
    // Time: the camera comes, then each thing in its turn, then a moment to look.
    const come = Math.min(2.6, d * 0.32), begin = come * 0.72, end = Math.max(begin + 0.6, d - 1.7);
    const n = legs.length ? 0 : pts.length;
    const weight = legs.map((l) => Math.sqrt(l.len) + 0.6), sum = weight.reduce((a, b) => a + b, 0) || 1;
    let at = begin + 0.35;
    const times = legs.map((_, i) => { const t = ((end - begin - 0.35) * weight[i]) / sum, r = [at, at + t * 0.86]; at += t; return r; });
    const step = Math.min(0.62, (end - begin) / Math.max(1, n + lit.length));
    const litAt = new Map(lit.map((c, i) => [c.id, begin + (m.values ? 0.2 + (i * 1.4) / lit.length : i * step)]));
    const seen = pts.map((_, i) => (legs.length ? (i ? times[i - 1][1] : begin) : begin + (m.values ? 0 : lit.length * step) + i * step));
    const vals = Object.values(m.values ?? {}), lo = Math.min(...vals), hi = Math.max(...vals);
    const most = Math.max(1e-9, ...pts.map((p) => Math.abs(p.value ?? 0)));
    const radius = pts.map((p) => (p.value === undefined ? 11 * u : (12 + 58 * Math.sqrt(Math.abs(p.value) / most)) * u));

    // Where the names go, once the camera is there: no name over another.
    const screen = (p: XY): XY => [(p[0] - near.x) * near.s + W / 2, (p[1] - near.y) * near.s + H / 2];
    const taken: number[][] = [];
    /** Where the route goes, and the scale of the colours. */
    const lines: number[][] = [];
    for (const l of legs) for (let e = 0.04; e < 1; e += 0.05) {
      const [x, y] = screen([(1 - e) ** 2 * l.a[0] + 2 * e * (1 - e) * l.c[0] + e * e * l.b[0], (1 - e) ** 2 * l.a[1] + 2 * e * (1 - e) * l.c[1] + e * e * l.b[1]]);
      lines.push([x - 14 * u, y - 14 * u, x + 14 * u, y + 14 * u]);
    }
    if (vals.length) taken.push(m.lang === "ar" ? [W - M - 480 * u, box.y + box.h - 70 * u, W, H] : [0, box.y + box.h - 70 * u, M + 480 * u, H]);
    const over = (r: number[], of: number[][]) => of.reduce((n, q) => n + Math.max(0, Math.min(r[2], q[2]) - Math.max(r[0], q[0])) * Math.max(0, Math.min(r[3], q[3]) - Math.max(r[1], q[1])), 0);
    const hit = (r: number[]) => over(r, taken) + (r[0] < inset[0] || r[2] > W - inset[2] || r[1] < box.y - 20 * u || r[3] > H - inset[3] ? 1e7 : 0);
    xy.forEach((p, i) => { const [x, y] = screen(p), r = radius[i] + 3 * u; taken.push([x - r, y - r, x + r, y + r]); });
    const px = pts.length > 16 ? 28 : pts.length > 8 ? 33 : 40;
    const labels = pts.map((p, i) => {
      const text = [p.name, p.value === undefined ? "" : `${fmt(p.value)}${m.unit ? ` ${m.unit}` : ""}`].filter(Boolean);
      font(px, 700);
      const w = Math.max(...text.map((t) => g.measureText(t).width), 1), h = text.length * px * 1.2 * u, [x, y] = screen(xy[i]), r = radius[i] + 10 * u;
      const spots: Array<[number, number]> = [[r, -h / 2], [-r - w, -h / 2], [-w / 2, -r - h], [-w / 2, r], [r * 0.7, -r * 0.7 - h], [-r * 0.7 - w, -r * 0.7 - h], [r * 0.7, r * 0.7], [-r * 0.7 - w, r * 0.7]];
      const best = spots.map((s) => ({ s, bad: hit([x + s[0], y + s[1], x + s[0] + w, y + s[1] + h]), line: over([x + s[0], y + s[1], x + s[0] + w, y + s[1] + h], lines) })).reduce((a, b) => (b.bad * 4 + b.line < a.bad * 4 + a.line ? b : a));
      if (best.bad && pts.length > 12) return null;
      taken.push([x + best.s[0], y + best.s[1], x + best.s[0] + w, y + best.s[1] + h]);
      return { text, w, h, dx: best.s[0], dy: best.s[1] };
    });
    // The countries: those of the scene first, then the others that have room, in a light tone.
    const order = m.values ? [...lit].sort((a, b) => m.values![b.id] - m.values![a.id]) : lit;
    const signs: Array<{ c: Land; p: XY; px: number; text: string[]; on: boolean }> = [];
    const sign = (c: Land, on: boolean) => {
      const p = to(c.at[0], c.at[1]), [x, y] = screen(p);
      const wide = (to(c.box[2], c.at[1])[0] - to(c.box[0], c.at[1])[0]) * near.s;
      const size = on ? (order.length > 12 ? 27 : 38) : 25;
      const text = [c[m.lang], on && m.values ? `${fmt(m.values[c.id])}${m.unit ? ` ${m.unit}` : ""}` : ""].filter(Boolean);
      font(size, on ? 700 : 500);
      const w = Math.max(...text.map((t) => g.measureText(t).width)), h = text.length * size * 1.2 * u;
      if (!on && w > wide * 0.95) return;
      const r = [x - w / 2 - 4 * u, y - h / 2 - 2 * u, x + w / 2 + 4 * u, y + h / 2 + 2 * u];
      if (hit(r) + over(r, lines) && !(on && order.length <= 3 && !pts.length)) return;
      taken.push(r);
      signs.push({ c, p, px: size, text, on });
    };
    for (const c of order) sign(c, true);
    if (near.s > W / 200) for (const c of k.world!.countries) if (!litAt.has(c.id)) sign(c, false);
    // The user's own places: named when they are few.
    const own = (m.shapes ?? []).map((s) => {
      const c = s.c.map((r) => r.map((p) => to(p[0], p[1])));
      const r = c.reduce((a, b) => (b.length > a.length ? b : a), c[0]);
      const mid: XY = s.kind === "point" ? r[0] : s.kind === "line" ? r[r.length >> 1] : [(Math.min(...r.map((p) => p[0])) + Math.max(...r.map((p) => p[0]))) / 2, (Math.min(...r.map((p) => p[1])) + Math.max(...r.map((p) => p[1]))) / 2];
      let name = "", dy = 0;
      if (s.name && m.shapes!.length <= 60) {
        font(27, 600);
        const w = g.measureText(s.name).width, h = 32 * u, [x, y] = screen(mid);
        dy = s.kind === "area" ? 0 : -26 * u;
        const q = [x - w / 2, y + dy - h / 2, x + w / 2, y + dy + h / 2];
        if (!hit(q)) taken.push(q), (name = s.name);
      }
      return { kind: s.kind, c, mid, name, dy };
    });
    return { m, pts, xy, legs, times, seen, lit: litAt, lo, hi, near, far, come, begin, end, flat, radius, labels, px, signs, own };
  };

  const plans = new Map<MapScene, ReturnType<typeof plan>>();
  const word = (text: string, x: number, y: number, px: number, weight: number, color: string, halo: string, align: CanvasTextAlign = "center") => {
    font(px, weight);
    g.textAlign = align;
    g.textBaseline = "middle";
    g.direction = arabic(text) ? "rtl" : "ltr";
    g.lineJoin = "round";
    g.lineWidth = px * 0.2 * u;
    g.strokeStyle = halo;
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  };
  /** A plane seen from above, its nose to the right. */
  const plane = (x: number, y: number, a: number, r: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(r, r);
    g.beginPath();
    for (const [px, py] of [[1.1, 0], [0.75, 0.13], [0.28, 0.15], [-0.3, 0.98], [-0.52, 0.98], [-0.2, 0.15], [-0.68, 0.12], [-0.9, 0.4], [-1.06, 0.4], [-0.95, 0], [-1.06, -0.4], [-0.9, -0.4], [-0.68, -0.12], [-0.2, -0.15], [-0.52, -0.98], [-0.3, -0.98], [0.28, -0.15], [0.75, -0.13]]) g.lineTo(px, py);
    g.closePath();
    g.lineJoin = "round";
    g.lineWidth = 0.34;
    g.strokeStyle = style.background;
    g.stroke();
    g.fillStyle = style.text_color;
    g.fill();
    g.restore();
  };

  /** The map in the whole picture; `box` = the part free of words, `inset` = the frame of the template [left, top, right, bottom]. */
  return (m: MapScene, box: Box, t: number, d: number, inset: number[]) => {
    if (!k.world) return;
    let p = plans.get(m);
    if (!p) plans.set(m, (p = plan(m, box, d, inset)));
    const q = smooth(t / p.come);
    // Nearer by the same factor in each moment; what is in the middle at the end stays on its way there.
    const s = p.far.s * (p.near.s / p.far.s) ** q * (1 + 0.035 * clamp((t - p.come) / Math.max(1, d - p.come)));
    const w = p.near.s === p.far.s ? 1 : (1 / s - 1 / p.near.s) / (1 / p.far.s - 1 / p.near.s);
    const cx = p.near.x + (p.far.x - p.near.x) * clamp(w), cy = p.near.y + (p.far.y - p.near.y) * clamp(w);
    const X = (a: XY): XY => [(a[0] - cx) * s + W / 2, (a[1] - cy) * s + H / 2];
    g.save();
    g.beginPath();
    g.rect(inset[0], inset[1], W - inset[0] - inset[2], H - inset[1] - inset[3]);
    g.clip();
    const seenBox = [cx - W / 2 / s, cy - H / 2 / s, cx + W / 2 / s, cy + H / 2 / s];
    g.globalAlpha = easeOut(t / 0.5);
    for (const turn of p.flat ? [0] : [-360, 0, 360]) {
      if (180 + turn < seenBox[0] || -180 + turn > seenBox[2]) continue;
      g.save();
      g.translate(W / 2 - (cx - turn) * s, H / 2 - cy * s);
      g.scale(s, s);
      g.lineJoin = "round";
      for (const late of [false, true])
        for (const c of pathsOf(p.flat)) {
          const on = p.lit.get(c.id);
          if ((on !== undefined) !== late || c.box[0] + turn > seenBox[2] || c.box[2] + turn < seenBox[0] || c.box[1] > seenBox[3] || c.box[3] < seenBox[1]) continue;
          const path = s > 14 ? c.hi() : c.lo;
          let color = land;
          if (on !== undefined) {
            const v = m.values?.[c.id];
            const full = v === undefined ? 0.8 : p.hi > p.lo ? 0.2 + (0.8 * (v - p.lo)) / (p.hi - p.lo) : 0.9;
            color = mix(land, style.accent, full * easeOut((t - on) / 0.7));
          }
          g.fillStyle = color;
          g.fill(path, "evenodd");
          g.lineWidth = (on !== undefined ? 2.4 : 1.5) * (u / s);
          g.strokeStyle = edge;
          g.stroke(path);
        }
      g.restore();
    }
    g.globalAlpha = 1;
    const halo = alpha(style.background, 0.86);
    const calm = easeOut((t - p.come * 0.8) / 0.8);
    // The user's own places.
    p.own.forEach((o, i) => {
      const a = easeOut((t - p!.begin - (i / p!.own.length) * Math.min(3, p!.end - p!.begin)) / 0.5);
      if (a <= 0) return;
      g.globalAlpha = a;
      if (o.kind === "point") {
        const [x, y] = X(o.mid);
        g.beginPath();
        g.arc(x, y, (p!.own.length > 200 ? 5 : p!.own.length > 40 ? 8 : 12) * u * a, 0, 7);
        g.fillStyle = style.accent;
        g.fill();
        g.lineWidth = 2.5 * u;
        g.strokeStyle = style.background;
        g.stroke();
      } else {
        g.beginPath();
        for (const r of o.c) r.forEach((c, j) => { const [x, y] = X(c); j ? g.lineTo(x, y) : g.moveTo(x, y); });
        if (o.kind === "area") (g.fillStyle = alpha(style.accent, 0.42)), g.fill("evenodd");
        g.lineWidth = (o.kind === "line" ? 6 : 2.5) * u;
        g.lineJoin = g.lineCap = "round";
        g.strokeStyle = style.accent;
        g.stroke();
      }
    });
    g.globalAlpha = 1;
    for (const o of p.own) if (o.name) (g.globalAlpha = calm), word(o.name, X(o.mid)[0], X(o.mid)[1] + o.dy, 27, 600, style.text_color, halo);
    // The names of the countries.
    for (const o of p.signs) {
      const a = o.on ? easeOut((t - p.lit.get(o.c.id)! - 0.2) / 0.5) * (m.values ? calm : 1) : calm * 0.62;
      if (a <= 0) continue;
      g.globalAlpha = a;
      const [x, y] = X(o.p);
      o.text.forEach((line, i) => word(line, x, y + (i - (o.text.length - 1) / 2) * o.px * 1.2 * u, o.px, o.on ? 700 : 500, style.text_color, o.on ? halo : land));
    }
    g.globalAlpha = 1;
    // The route.
    const line = mix(style.accent, style.text_color, m.countries.length ? 0.55 : 0);
    let head: { x: number; y: number; a: number; far: boolean } | null = null;
    p.legs.forEach((l, i) => {
      const [from, to] = p!.times[i], f = smooth((t - from) / (to - from));
      const at = (e: number): XY => X([(1 - e) ** 2 * l.a[0] + 2 * e * (1 - e) * l.c[0] + e * e * l.b[0], (1 - e) ** 2 * l.a[1] + 2 * e * (1 - e) * l.c[1] + e * e * l.b[1]]);
      const draw = (upto: number, dash: number[], color: string, width: number) => {
        g.beginPath();
        for (let j = 0; j <= 60; j++) { const [x, y] = at((upto * j) / 60); j ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.setLineDash(dash);
        g.lineCap = "round";
        g.lineWidth = width;
        g.strokeStyle = color;
        g.stroke();
        g.setLineDash([]);
      };
      if (f <= 0) return;
      draw(f, [], halo, 13 * u);
      draw(f, [], line, 7 * u);
      if (f < 1 || i === p!.legs.length - 1) {
        const [a, b] = [at(Math.max(0, f - 0.01)), at(f)];
        const [c, e] = f < 0.01 ? [at(0), at(0.02)] : [a, b];
        head = { x: b[0], y: b[1], a: Math.atan2(e[1] - c[1], e[0] - c[0]), far: l.len > 7 };
      }
    });
    // The places: they come out as the line reaches them.
    p.xy.forEach((c, i) => {
      const age = t - p!.seen[i];
      if (age <= 0) return;
      const [x, y] = X(c), grow = 1 - Math.exp(-5 * age) * Math.cos(8 * age), r = p!.radius[i] * Math.max(0, grow), sized = p!.pts[i].value !== undefined;
      const ring = age % 2.2;
      if (ring < 1.1 && !sized) {
        g.beginPath();
        g.arc(x, y, r + 34 * u * easeOut(ring / 1.1), 0, 7);
        g.lineWidth = 3 * u;
        g.strokeStyle = alpha(line, 0.7 * (1 - ring / 1.1));
        g.stroke();
      }
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fillStyle = sized ? alpha(style.accent, 0.72) : style.background;
      g.fill();
      g.lineWidth = (sized ? 3 : 7) * u;
      g.strokeStyle = sized ? style.background : line;
      g.stroke();
    });
    if (head) {
      const h = head as { x: number; y: number; a: number; far: boolean };
      const gone = 1 - easeOut((t - p.times[p.times.length - 1][1] - 0.1) / 0.4);
      if (gone > 0.02) {
        if (h.far) plane(h.x, h.y, h.a, 34 * u * gone);
        else {
          g.beginPath();
          g.arc(h.x, h.y, (13 + 3 * k.pulse()) * u * gone, 0, 7);
          g.fillStyle = style.text_color;
          g.fill();
          g.lineWidth = 4 * u;
          g.strokeStyle = style.background;
          g.stroke();
        }
      }
    }
    p.labels.forEach((l, i) => {
      const a = easeOut((t - p!.seen[i] - 0.12) / 0.45);
      if (!l || a <= 0) return;
      g.globalAlpha = a;
      const [x, y] = X(p!.xy[i]);
      l.text.forEach((line, j) => word(line, x + l.dx + l.w / 2, y + l.dy + (j + 0.5) * p!.px * 1.2 * u + (1 - a) * 18 * u, p!.px, j ? 600 : 700, style.text_color, halo));
    });
    g.globalAlpha = 1;
    // The scale of the colours.
    if (m.values && p.hi > p.lo) {
      g.globalAlpha = calm;
      const w = Math.min(420 * u, W * 0.4), h = 20 * u, x = m.lang === "ar" ? W - Math.max(M, inset[2] + 40 * u) - w : Math.max(M, inset[0] + 40 * u), y = box.y + box.h - h;
      const [a, b] = [`${fmt(p.lo)}`, `${fmt(p.hi)}${m.unit ? ` ${m.unit}` : ""}`];
      const shade = g.createLinearGradient(x, 0, x + w, 0);
      shade.addColorStop(0, mix(land, style.accent, 0.2));
      shade.addColorStop(1, style.accent);
      g.fillStyle = shade;
      g.beginPath();
      g.roundRect(x, y, w, h, h / 2);
      g.fill();
      word(a, x, y - 26 * u, 28, 600, style.text_color, halo, "left");
      word(b, x + w, y - 26 * u, 28, 600, style.text_color, halo, "right");
      g.globalAlpha = 1;
    }
    g.restore();
  };
}
