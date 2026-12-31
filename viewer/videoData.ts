/**
 * The template of figures: cream pages with wide pale ribbons, a deep green cover, a small line of capitals above large
 * dark headings, white and mint cards without borders, green figures with a soft glow, thin rings with two dots.
 */
type Pt = { label: string; value: number };
type Txt = { px: number; l: string[] };
export interface Tools {
  g: CanvasRenderingContext2D;
  W: number;
  H: number;
  /** One unit of a 1080 picture; margin. */
  u: number;
  M: number;
  style: { background: string; text_color: string; accent: string; second: string; serif?: string };
  palette: string[];
  font: (px: number, weight?: number) => unknown;
  fit: (text: string, px: number, weight: number, max: number, lines: number, min?: number) => Txt;
  block: (text: string, y: number, px: number, weight: number, color: string, t: number, o?: { x?: number; w?: number; lines?: number; lead?: number; right?: boolean; mid?: boolean }) => number;
  mix: (a: string, b: string, k: number) => string;
  alpha: (c: string, a: number) => string;
  /** Beat `n` of the scene, and the strength of the low notes now. */
  beat: (n: number) => number;
  pulse: () => number;
  clock: () => number;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;
const easeInOut = (x: number) => ((x = clamp(x)) < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
const liquid = (t: number) => (t <= 0 ? 0 : 1 - Math.exp(-4.6 * t) * Math.cos(6.2 * t));
const arabic = (s: string) => /[\u0590-\u08ff]/.test(s);
import { nice } from "./figure.ts";
const TAU = Math.PI * 2;

/** "Water: 12 new wells" → its two parts. */
const parts = (s: string): [string, string] => {
  const m = /^(.{2,44}?)\s*(?::|\s[–—-]\s)\s*(.+)$/s.exec(s.trim());
  return m && !/^\d{1,2}$/.test(m[1].trim()) && !/https?$/i.test(m[1]) ? [m[1].trim(), m[2].trim()] : ["", s.trim()];
};
/** The drawing of a line, from its words. The order counts: the first that fits. */
const ICONS: [string, RegExp][] = [
  ["drop", /\b(water|eau|well|puits|irrigat|barrage|dam)|ماء|الماء|مياه|بئر|آبار|سقي|سد\b/i],
  ["road", /\b(road|route|piste|transport|pont|bridge)|طريق|طرق|مسالك|مسلك|نقل|قنطرة/i],
  ["school", /\b(school|[ée]cole|educat|[ée]ducat|coll[èe]ge|lyc[ée]e|universit|form|train)|مدرس|تعليم|تكوين|جامعة|داخلية|ثانوية/i],
  ["health", /\b(health|sant[ée]|hospital|h[ôo]pital|medic|m[ée]dic|clinic)|صح[ةي]|مستشفى|طب/i],
  ["coins", /\b(budget|money|cost|co[ûu]t|dirham|mdh|financ|invest|recette|d[ée]pense)|ميزانية|درهم|مالية|تمويل|استثمار|كلفة/i],
  ["people", /\b(people|population|inhabitant|habitant|citizen|citoyen|famil|m[ée]nage|jeune|youth|women|femmes?)|سكان|نسمة|ساكنة|مواطن|أسر|شباب|نساء/i],
  ["leaf", /\b(farm|agric|crop|c[ée]r[ée]al|olive|green|environ|tree|arbre)|فلاح|زراع|زيتون|بيئة|أشجار|حبوب/i],
  ["pin", /\b(place|site|zone|map|carte|region|r[ée]gion|rural|urban|urbain)|موقع|خريطة|جهة|قروي|حضري/i],
  ["bars", /\b(data|figure|chiffre|growth|croissance|increase|hausse|rate|taux|result|r[ée]sultat|%)|نمو|ارتفاع|نسبة|معدل|نتائج|أرقام|٪/i],
  ["target", /\b(goal|target|objecti|priorit|plan)|هدف|أهداف|أولوي|برنامج|مخطط/i],
];

export function dataTemplate({ g, W, H, u, M, style, palette, font, fit, block, mix, alpha, beat, pulse, clock }: Tools) {
  // A square has the layout of a tall picture: there is no room beside.
  const wide = W > H * 1.2;
  const lum = [1, 3, 5].reduce((n, i, k) => n + parseInt(style.background.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0);
  const light = lum > 128;
  const ink = style.text_color;
  const green = style.accent;
  /** The green of figures and words: readable on a white card and on a dark page. */
  const leaf = light ? mix(green, "#000000", 0.1) : mix(green, "#ffffff", 0.35);
  const white = light ? "#ffffff" : mix(style.background, "#ffffff", 0.09);
  const mint = light ? mix("#ffffff", green, 0.2) : mix(style.background, green, 0.38);
  const pale = light ? mix("#ffffff", green, 0.42) : mix(style.background, green, 0.6);
  const soft = mix(ink, style.background, 0.32);
  const caps = (s: string) => (arabic(s) ? s : s.toLocaleUpperCase());
  const FLOOR = H - M * 0.8;
  /** Where the content ends: higher when the scene has its message in the band at the bottom. */
  let B = FLOOR;

  const flat = () => {
    g.shadowColor = "transparent";
    g.shadowBlur = g.shadowOffsetY = 0;
  };
  const card = (x: number, y: number, w: number, h: number, k = 1, r = 32, fill = white) => {
    if (k <= 0 || w <= 0 || h <= 0) return;
    g.save();
    g.globalAlpha = clamp(k * 1.6);
    g.translate(x + w / 2, y + h / 2 + (1 - clamp(k)) * 44 * u);
    g.shadowColor = alpha("#26352e", light ? 0.06 : 0.3);
    g.shadowBlur = 36 * u;
    g.shadowOffsetY = 10 * u;
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(-w / 2, -h / 2, w, h, Math.min(r * u, h / 2));
    g.fill();
    g.restore();
  };
  const words = (text: string, x: number, y: number, c: string, align: CanvasTextAlign, px: number, weight = 600, max?: number) => {
    font(px, weight);
    g.fillStyle = c;
    g.textAlign = align;
    g.textBaseline = "middle";
    g.direction = arabic(text) ? "rtl" : "ltr";
    g.fillText(text, x, y + 0.04 * px * u, max);
  };
  const dot = (x: number, y: number, r: number, c: string) => {
    if (r <= 0) return;
    g.fillStyle = c;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  };
  /** The soft green light behind a figure. */
  const glow = (x: number, y: number, r: number, k: number, squash = 0.8) => {
    if (k <= 0) return;
    g.save();
    g.translate(x, y);
    g.scale(1, squash);
    const R = r * (1 + 0.07 * pulse()) * (0.6 + 0.4 * k);
    const l = g.createRadialGradient(0, 0, 0, 0, 0, R);
    l.addColorStop(0, alpha(green, 0.42 * k));
    l.addColorStop(0.5, alpha(green, 0.24 * k));
    l.addColorStop(1, alpha(green, 0));
    g.fillStyle = l;
    g.fillRect(-R, -R, 2 * R, 2 * R);
    g.restore();
  };
  /** Thin circle drawn around, with two dots on it. */
  const ring = (x: number, y: number, r: number, k: number, c = ink, w = 2.5) => {
    if (k <= 0) return;
    g.strokeStyle = c;
    g.lineWidth = w * u;
    g.beginPath();
    g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(k));
    g.stroke();
    const turn = clock() * 0.22;
    for (const a of [-1.3, 0.18]) dot(x + Math.cos(a + turn) * r, y + Math.sin(a + turn) * r, r * 0.145 * clamp(k * 2 - 0.8) * (1 + 0.12 * pulse()), green);
  };
  const icon = (name: string, x: number, y: number, r: number, k: number, c: string) => {
    if (k <= 0) return;
    g.save();
    g.translate(x, y);
    g.scale((r / 12) * k, (r / 12) * k);
    g.strokeStyle = c;
    g.lineWidth = 1.5;
    g.lineCap = g.lineJoin = "round";
    const paths: Record<string, string> = {
      drop: "M0-10C4-4 7 0 7 4A7 7 0 0 1-7 4C-7 0-4-4 0-10ZM-3.5 4.5A3.5 3.5 0 0 0 0 8",
      road: "M-4-10L-10 10M4-10L10 10M0-9V-6M0-2V2M0 6V10",
      school: "M-11-3L0-8L11-3L0 2ZM-6.5-.5V6C-3 9 3 9 6.5 6V-.5M11-3V4",
      health: "M-3-9H3V-3H9V3H3V9H-3V3H-9V-3H-3Z",
      coins: "M-8-6A8 3.2 0 1 0 8-6A8 3.2 0 1 0-8-6M-8-6V0A8 3.2 0 0 0 8 0V-6M-8 0V6A8 3.2 0 0 0 8 6V0",
      people: "M-7.5-4.5A3.5 3.5 0 1 0-.5-4.5A3.5 3.5 0 1 0-7.5-4.5M-10.5 8C-10.5 3-8 1.5-4 1.5S2.5 3 2.5 8M3-7.8A3.3 3.3 0 0 1 3-1.3M5.5 2C9 2.6 10.5 4.5 10.5 8",
      leaf: "M-8 8C-10-4-2-9 9-9C9 3 4 10-6 6M-8 9C-5 3-1-1 4-4",
      pin: "M0 10C-5 4-7.5 1-7.5-2.5A7.5 7.5 0 0 1 7.5-2.5C7.5 1 5 4 0 10ZM-2.8-2.5A2.8 2.8 0 1 0 2.8-2.5A2.8 2.8 0 1 0-2.8-2.5",
      bars: "M-9 9H9M-7.5 9V3H-4V9M-1.7 9V-2H1.7V9M4 9V-8H7.5V9",
      target: "M-9 0A9 9 0 1 0 9 0A9 9 0 1 0-9 0M-4.5 0A4.5 4.5 0 1 0 4.5 0A4.5 4.5 0 1 0-4.5 0M0 0L8-8M8-8V-11M8-8H11",
    };
    g.stroke(new Path2D(paths[name]));
    g.restore();
  };

  /** Wide pale ribbons which cross the page and move slowly. */
  const ribbons = (c: string) => {
    const s = Math.max(W, H);
    const m = Math.sin(clock() * 0.16) * 0.012 * s;
    g.save();
    g.strokeStyle = c;
    g.lineWidth = s * 0.092;
    g.lineCap = "butt";
    const go = (p: number[]) => {
      g.beginPath();
      g.moveTo(p[0] * W, p[1] * H + m);
      for (let i = 2; i < p.length; i += 6) g.bezierCurveTo(p[i] * W + m, p[i + 1] * H, p[i + 2] * W - m, p[i + 3] * H + m, p[i + 4] * W, p[i + 5] * H + m);
      g.stroke();
    };
    // Two ribbons which come from the top, cross in the middle and turn at the bottom.
    go([0.09, -0.15, 0.13, 0.28, 0.27, 0.42, 0.43, 0.6, 0.56, 0.74, 0.6, 0.9, 0.61, 1.2]);
    go([1.08, -0.12, 0.9, 0.28, 0.72, 0.4, 0.5, 0.56, 0.3, 0.7, 0.13, 0.86, 0.1, 1.2]);
    go([0.36, -0.12, 0.45, 0.2, 0.68, 0.36, 0.84, 0.52, 0.97, 0.66, 1.02, 0.86, 1.12, 1.1]);
    g.restore();
  };
  const backdrop = () => {
    B = FLOOR;
    g.fillStyle = style.background;
    g.fillRect(0, 0, W, H);
    ribbons(light ? mix(style.background, green, 0.075) : mix(style.background, green, 0.2));
  };

  /** Small capitals above the heading, in the letters of a book. */
  const kicker = (text: string, x: number, y: number, right: boolean, t: number, c = leaf, px = 32) => {
    if (!text) return 0;
    g.globalAlpha = easeOut(t / 0.5);
    font(px, 400);
    g.font = `400 ${Math.round(px * u * (arabic(text) ? 1.12 : 1))}px ${style.serif ?? "Georgia, serif"}`;
    g.fillStyle = c;
    g.textAlign = right ? "right" : "left";
    g.textBaseline = "middle";
    g.direction = arabic(text) ? "rtl" : "ltr";
    g.letterSpacing = arabic(text) ? "0px" : `${2 * u}px`;
    g.fillText(caps(text), x, y);
    g.letterSpacing = "0px";
    g.globalAlpha = 1;
    return px * 1.5 * u;
  };
  /** What a scene shows, in its own language, when the scene does not say it. */
  const kind = (type: string, sample: string) => {
    const k = arabic(sample) ? 0 : /[éèàêçùîô]|\b(le|la|les|des|du|une?|et|par|de|sur|pour)\b/i.test(sample) ? 1 : 2;
    return ({ number: ["الرقم الأساسي", "Chiffre clé", "Key figure"], chart: ["معطيات", "Données", "Data"], bullets: ["نقاط أساسية", "Points clés", "Key points"], image: ["صورة", "Image", "Picture"], text: ["سياق", "Contexte", "Context"] } as Record<string, string[]>)[type]?.[k] ?? "";
  };
  /** The heading and the number of the page. Gives where the rest begins. */
  const heading = (s: { type: string; title?: string; kicker?: string; text?: string }, t: number, n: number, of: number) => {
    const sample = `${s.title ?? ""} ${s.text ?? ""}`;
    const rtl = arabic(s.title || sample);
    const y = M * 0.78;
    const x = rtl ? W - M : M;
    kicker(s.kicker || kind(s.type, sample), x, y + 14 * u, rtl, t);
    g.globalAlpha = easeOut(t / 0.5);
    const at = rtl ? M : W - M;
    const total = `/ ${of}`;
    font(26, 500);
    const tw = g.measureText(total).width + 12 * u;
    font(30, 800);
    const nw = g.measureText(`${n}`).width;
    words(`${n}`, rtl ? at : at - tw - nw, y + 14 * u, leaf, "left", 30, 800);
    words(total, rtl ? at + nw + 12 * u : at - tw + 12 * u, y + 14 * u, soft, "left", 26, 500);
    g.globalAlpha = 1;
    if (!s.title) return y + 78 * u;
    const h = block(caps(s.title), y + 46 * u, wide ? 70 : 72, 700, ink, t - 0.05, { x: M, w: W - 2 * M, lines: wide ? 2 : 3, lead: 1.2, right: rtl });
    return y + 46 * u + h + 40 * u;
  };
  /** The message of a scene, in the mint band at the bottom. */
  const note = (text: string | undefined, t: number) => {
    if (!text) return;
    const rtl = arabic(text);
    const w = W - 2 * M;
    const f = fit(text, wide ? 36 : 40, 600, w - 200 * u, wide ? 2 : 3, 26);
    const h = f.l.length * f.px * 1.36 * u + 48 * u;
    B = FLOOR - h - 26 * u;
    const at = t - beat(2);
    card(M, FLOOR - h, w, h, easeOut(at / 0.5), 26, mint);
    block(text, FLOOR - h + 24 * u, f.px, 600, ink, at - 0.1, { x: M + (rtl ? 120 : 44) * u, w: w - 164 * u, lines: wide ? 2 : 3, lead: 1.36, right: rtl, mid: false });
  };

  /** The first and the last picture, on the deep green. `figures`: the main figures of the video. */
  const title = (text: string, sub: string, t: number, o: { kicker?: string; figures?: { value: string; label: string }[] } = {}) => {
    const rtl = arabic(text);
    const paper = "#ffffff";
    g.fillStyle = green;
    g.fillRect(0, 0, W, H);
    ribbons(mix(green, "#ffffff", 0.06));
    const x = rtl ? W - M : M;
    const dir = rtl ? -1 : 1;
    const top = M * (wide ? 0.95 : 1.15);
    if (sub) {
      const w = (wide ? W * 0.56 : W - 2 * M - 130 * u);
      const f = fit(sub, wide ? 36 : 40, 500, w, wide ? 2 : 4, 26);
      const h = f.l.length * f.px * 1.45 * u;
      block(sub, top + 40 * u - Math.min(h / 2, f.px * 1.45 * u), f.px, 500, paper, t - beat(1), { x: rtl ? x - 130 * u - w : x + 130 * u, w, lines: wide ? 2 : 4, lead: 1.45, right: rtl, mid: false });
    }
    const figs = (o.figures ?? []).slice(0, 3);
    const foot = figs.length ? (wide ? 210 : 230) * u : 0;
    const lines = wide ? 3 : 5;
    // Between the words at the top and the figures at the bottom.
    const [from, to] = [top + (o.kicker ? 215 : 160) * u, H - M - foot - 40 * u];
    let f = fit(text, wide ? 150 : 132, 700, W - 2 * M, lines, 54);
    for (let q = f.px; q > 54 && f.l.length * f.px * 1.16 * u > to - from; ) f = fit(text, (q *= 0.95), 700, W - 2 * M, lines, 54);
    const h = f.l.length * f.px * 1.16 * u;
    const y = Math.max(from, Math.min(to - h, (H - h) / 2 - (figs.length ? 30 * u : 0)));
    if (o.kicker) block(caps(o.kicker), y - 66 * u, 38, 700, paper, t - 0.1, { x: M, w: W - 2 * M, lines: 1, right: rtl, mid: false });
    block(text, y, f.px, 700, paper, t - 0.05, { x: M, w: W - 2 * M, lines, lead: 1.16, right: rtl, mid: false });
    // The figures, with thin lines between them.
    const cell = Math.min((W - 2 * M) / Math.max(1, figs.length), wide ? 440 * u : W);
    const base = H - M - foot;
    figs.forEach((v, i) => {
      const at = t - beat(1.5 + i / 2);
      const cx = x + dir * i * cell;
      const pad = i ? 34 * u : 0;
      const room = cell - pad - 24 * u;
      const box = { x: rtl ? cx - pad - room : cx + pad, w: room, right: rtl, mid: false };
      if (i) {
        const k = easeInOut(at / 0.5);
        g.fillStyle = alpha(paper, 0.32);
        g.fillRect(cx, base + foot * (1 - k), 2 * u, foot * k * 0.9);
      }
      block(v.value, base, 76, 700, paper, at, { ...box, lines: 1, lead: 1.2 });
      if (v.label) block(v.label, base + 104 * u, 31, 500, paper, at - 0.12, { ...box, lines: wide ? 2 : 3, lead: 1.34 });
    });
  };

  /** The main figure with its light; a percentage goes around it. `shown` is the figure while it counts. */
  const number = (value: string, shown: string, percent: number | null, text: string, t: number, y: number) => {
    const area = B - y;
    const rtl = arabic(text || value);
    const side = wide && Boolean(text);
    const gap = 30 * u;
    const w = side ? (W - 2 * M - gap) * 0.6 : W - 2 * M;
    const h = side || !text ? area : area * 0.6;
    const x = side && rtl ? W - M - w : M;
    card(x, y, w, h, easeOut(t / 0.5));
    const [cx, cy] = [x + w / 2, y + h / 2];
    const R = Math.min(h * 0.4, w * 0.4);
    const big = fit(value, (percent !== null ? R / u : Math.min(300, h / u)) * 0.62, 700, percent !== null ? R * 1.5 : w - 100 * u, 1, 40);
    glow(cx, cy, percent !== null ? R * 0.92 : Math.min(w * 0.46, h * 0.52), easeOut((t - 0.2) / 0.8), 0.86);
    if (percent !== null) {
      g.strokeStyle = mint;
      g.lineWidth = R * 0.12;
      g.lineCap = "round";
      g.beginPath();
      g.arc(cx, cy, R, 0, TAU);
      g.globalAlpha = easeOut(t / 0.4);
      g.stroke();
      g.globalAlpha = 1;
      const len = (Math.min(100, percent) / 100) * TAU * easeInOut((t - beat(1)) / 1.2);
      if (len > 0.01) {
        const end = -Math.PI / 2 + len * (rtl ? -1 : 1);
        g.strokeStyle = green;
        g.beginPath();
        g.arc(cx, cy, R, -Math.PI / 2, end, rtl);
        g.stroke();
        dot(cx + Math.cos(end) * R, cy + Math.sin(end) * R, R * (0.1 + 0.015 * pulse()), leaf);
      }
    }
    g.save();
    g.translate(cx, cy);
    const z = (0.86 + 0.14 * Math.max(0, liquid(t - beat(0.5)))) * (1 + 0.02 * pulse());
    g.scale(z, z);
    g.globalAlpha = easeOut((t - 0.1) / 0.4);
    words(shown, 0, 0, leaf, "center", big.px, 700, w - 60 * u);
    g.restore();
    g.globalAlpha = 1;
    if (!text) return;
    const [bx, by, bw, bh] = side ? [rtl ? M : x + w + gap, y, W - 2 * M - gap - w, h] : [M, y + h + gap, W - 2 * M, area - h - gap];
    const at = t - beat(1.5);
    card(bx, by, bw, bh, easeOut(at / 0.5), 32, green);
    const r = side ? 30 * u : 26 * u;
    const room = bh - (side ? 190 : 170) * u;
    let px = side ? 54 : 56;
    let f = fit(text, px, 700, bw - 88 * u, 7, 28);
    while (px > 28 && f.l.length * f.px * 1.36 * u > room) f = fit(text, (px *= 0.94), 700, bw - 88 * u, 7, 28);
    block(text, side ? by + 48 * u : by + 128 * u, f.px, 700, "#ffffff", at - 0.12, { x: bx + 44 * u, w: bw - 88 * u, lines: 7, lead: 1.36, right: rtl, mid: false });
  };

  const bullets = (all: string[], t: number, y: number) => {
    const items = all.slice(0, 8);
    const n = items.length;
    const rtl = items.filter(arabic).length * 2 >= n;
    const area = B - y;
    const split = items.map(parts);
    const sign = items.map((i) => ICONS.find(([, re]) => re.test(i))?.[0]);
    // All with a drawing, or all with their number.
    const drawn = sign.every(Boolean) && new Set(sign).size === n;
    const badge = (i: number, x: number, cy: number, r: number, at: number) => {
      ring(x, cy, r, easeInOut(at / 0.6), ink, r > 50 * u ? 3 : 2.5);
      const k = Math.max(0, liquid(at - 0.15));
      if (drawn) icon(sign[i]!, x, cy, r * 0.5, k, leaf);
      else if (k > 0) words(String(i + 1), x, cy, leaf, "center", (r / u) * 0.86 * Math.min(1.1, k), 700);
    };
    if (wide && n >= 2 && n <= 4 && items.every((i) => i.length <= 150)) {
      // A road with its steps: a drawing, a name, the graduated line, the details.
      const gap = 56 * u;
      const w = (W - 2 * M - gap * (n - 1)) / n;
      const titled = split.every(([a]) => a);
      const r = Math.min(84 * u, area * 0.13);
      const px = Math.min(...split.map(([a, b]) => fit(titled ? b : items[split.findIndex((q) => q[1] === b && q[0] === a)], titled ? 40 : 46, titled ? 500 : 600, w - 10 * u, 6, 26).px));
      const hx = titled ? Math.min(...split.map(([a]) => fit(a, 46, 700, w - 10 * u, 2, 28).px)) : 0;
      const hl = titled ? Math.max(...split.map(([a]) => fit(a, hx, 700, w - 10 * u, 2, 28).l.length)) : 0;
      const head = hl * hx * 1.25 * u;
      const deep = Math.max(...split.map(([, b], i) => fit(titled ? b : items[i], px, titled ? 500 : 600, w - 10 * u, 6, 26).l.length)) * px * 1.4 * u;
      const total = r * 2 + 40 * u + head + 34 * u + 52 * u + deep;
      const top = y + Math.max(10 * u, (area - total) * 0.42);
      const rail = top + r * 2 + 40 * u + head + 34 * u;
      const X = (i: number) => (rtl ? W - M - i * (w + gap) : M + i * (w + gap));
      const dir = rtl ? -1 : 1;
      const run = easeInOut((t - beat(0.5)) / (beat(1) + n * 0.35)) * (W - 2 * M);
      g.fillStyle = leaf;
      g.fillRect(rtl ? W - M - run : M, rail - 1.5 * u, run, 3 * u);
      for (let q = 0; q < run; q += 27 * u) g.fillRect(X(0) + dir * q, rail - 15 * u, 1.6 * u, 14 * u);
      items.forEach((it, i) => {
        const at = t - beat(1 + i / 2);
        const cx = X(i) + dir * r;
        badge(i, cx, top + r, r, at);
        const box = { x: rtl ? X(i) - w : X(i), w, right: rtl, mid: false };
        if (titled) block(split[i][0], rail - 34 * u - head, hx, 700, leaf, at - 0.1, { ...box, lines: 2, lead: 1.25 });
        // The node of the step: a ring in four pieces.
        const k = Math.max(0, liquid(at));
        if (k > 0) {
          dot(X(i) + dir * 15 * u, rail, 21 * u * k, style.background);
          g.strokeStyle = leaf;
          g.lineWidth = 6 * u;
          g.lineCap = "butt";
          g.setLineDash([(TAU * 14 * u) / 4 - 7 * u, 7 * u]);
          g.beginPath();
          g.arc(X(i) + dir * 15 * u, rail, 14 * u * k, clock() * 0.5, clock() * 0.5 + TAU);
          g.stroke();
          g.setLineDash([]);
        }
        block(titled ? split[i][1] : it, rail + 44 * u, px, titled ? 500 : 600, ink, at - 0.18, { ...box, lines: 6, lead: 1.4 });
      });
      return;
    }
    const cols = wide && n > 3 ? 2 : 1;
    const rows = Math.ceil(n / cols);
    const gap = 26 * u;
    const w = (W - 2 * M - (cols - 1) * gap) / cols;
    const h = Math.min((area - gap * (rows - 1)) / rows, (wide ? 210 : 250) * u);
    const top = y + (area - rows * h - gap * (rows - 1)) * 0.45;
    const r = Math.min(h * 0.3, 52 * u);
    const room = w - r * 2 - 116 * u;
    const tall = h > 150 * u;
    const titled = tall && split.every(([a]) => a);
    let px = titled ? 38 : 46;
    const high = (i: number, p: number) => {
      const a = titled ? fit(split[i][0], p * 1.12, 700, room, 1, 20) : null;
      const b = fit(titled ? split[i][1] : items[i], p, titled ? 500 : 600, room, titled ? 2 : 3, 20);
      return { a, b, h: (a ? a.px * 1.42 * u : 0) + b.l.length * b.px * 1.34 * u, ok: b.px >= p * 0.99 && (!a || a.px >= p * 1.1) };
    };
    while (px > 21 && items.some((_, i) => { const q = high(i, px); return !q.ok || q.h > h * 0.8; })) px *= 0.95;
    items.forEach((it, i) => {
      const at = t - beat(1 + (i * Math.min(0.5, 3 / n)));
      // In the order of reading: line by line.
      const [c, q] = [i % cols, Math.floor(i / cols)];
      // Alone in the last line: it takes the whole width.
      const cw = cols === 2 && i === n - 1 && c === 0 ? W - 2 * M : w;
      const x = rtl ? W - M - cw - c * (w + gap) : M + c * (w + gap);
      const cy = top + q * (h + gap) + h / 2;
      card(x, cy - h / 2, cw, h, easeOut(at / 0.5), 28, (q + c) % 2 ? mint : white);
      const bx = rtl ? x + cw - r - 34 * u : x + r + 34 * u;
      badge(i, bx, cy, r, at - 0.05);
      const f = high(i, px);
      const o = { x: rtl ? x + 44 * u : bx + r + 38 * u, w: room + cw - w, right: rtl, mid: false };
      let yy = cy - f.h / 2;
      if (f.a) yy += block(split[i][0], yy, f.a.px, 700, leaf, at - 0.08, { ...o, lines: 1, lead: 1.42 });
      block(titled ? split[i][1] : it, yy, f.b.px, titled ? 500 : 600, ink, at - 0.12, { ...o, lines: titled ? 2 : 3, lead: 1.34 });
    });
  };

  const bars = (list: Pt[], t: number, y: number) => {
    const data = list.slice(0, wide ? 10 : 12);
    const top = Math.max(...data.map((d) => Math.abs(d.value)), 1e-9);
    const best = data.reduce((b, d, i) => (Math.abs(d.value) > Math.abs(data[b].value) ? i : b), 0);
    const rtl = data.filter((d) => arabic(d.label)).length * 2 >= data.length;
    const n = data.length;
    card(M, y, W - 2 * M, B - y, easeOut(t / 0.5));
    const cell = (W - 2 * M - 80 * u) / n;
    const name = data.map((d) => fit(d.label, 34, 600, cell - 18 * u, 2, 12));
    if (n <= (wide ? 8 : 5) && name.every((f) => f.px >= 23 && f.l.length <= 2)) {
      const px = Math.min(...name.map((f) => f.px));
      const w = Math.min(cell * 0.5, 130 * u);
      const bottom = B - 50 * u - px * 2.5 * u;
      const full = bottom - y - 150 * u;
      g.fillStyle = mint;
      g.fillRect(M + 40 * u, bottom, (W - 2 * M - 80 * u) * easeInOut(t / 0.7), 3 * u);
      data.forEach((d, i) => {
        const cx = rtl ? W - M - 40 * u - cell * (i + 0.5) : M + 40 * u + cell * (i + 0.5);
        const at = t - beat(1 + i * Math.min(0.5, 3 / n));
        const h = (Math.abs(d.value) / top) * full * Math.max(0, liquid(at)) * (i === best ? 1 + 0.01 * pulse() : 1);
        if (i === best) glow(cx, bottom - h - 38 * u, Math.min(cell * 0.62, 150 * u), easeOut((at - 0.2) / 0.6), 0.62);
        if (h > 0.5) {
          g.fillStyle = i === best ? green : pale;
          g.beginPath();
          g.roundRect(cx - w / 2, bottom - h, w, h, [Math.min(18 * u, h), Math.min(18 * u, h), 0, 0]);
          g.fill();
        }
        g.globalAlpha = easeOut(at / 0.4);
        words(nice(d.value * easeOut(at / 0.9)), cx, bottom - h - 38 * u, i === best ? leaf : ink, "center", i === best ? 50 : 38, 700, cell);
        g.globalAlpha = easeOut((t - i * 0.06) / 0.5);
        const f = fit(d.label, px, 600, cell - 18 * u, 2, 12);
        f.l.forEach((l, q) => words(l, cx, bottom + (26 + px * 0.6 + q * px * 1.25) * u, i === best ? ink : soft, "center", f.px, 600));
        g.globalAlpha = 1;
      });
      return;
    }
    const pad = 48 * u;
    const row = Math.min((wide ? 130 : 190) * u, (B - y - pad) / n);
    // On a phone the name is above its bar, which has then the whole width.
    const above = !wide && row > 84 * u;
    const y0 = y + (B - y - row * n) / 2;
    const px = Math.min(36, (row / u) * 0.4);
    font(px, 600);
    const nameW = above ? 0 : Math.min((W - 2 * M) * 0.32, Math.max(...data.map((d) => g.measureText(d.label).width)) + 26 * u);
    font(px, 700);
    const valW = Math.max(...data.map((d) => g.measureText(nice(d.value)).width)) + 34 * u;
    const full = W - 2 * M - 2 * pad - nameW - valW;
    const h = Math.min(row * (above ? 0.3 : 0.46), 40 * u);
    data.forEach((d, i) => {
      const cy = y0 + row * (i + (above ? 0.7 : 0.5));
      const at = t - beat(1 + (i * 3) / Math.max(6, n));
      const start = rtl ? W - M - pad : M + pad;
      const dir = rtl ? -1 : 1;
      const x = start + dir * nameW;
      g.globalAlpha = easeOut((t - i * 0.05) / 0.5);
      words(d.label, start, above ? cy - h / 2 - px * 0.72 * u : cy, ink, rtl ? "right" : "left", px, i === best ? 700 : 600, above ? full : nameW - 14 * u);
      // Thin line between two rows, as in a table.
      if (i && !above) (g.fillStyle = alpha(ink, 0.07)), g.fillRect(M + pad, cy - row / 2, W - 2 * M - 2 * pad, 2 * u);
      g.globalAlpha = 1;
      const w = (Math.abs(d.value) / top) * full * Math.min(1.02, Math.max(0, liquid(at)));
      if (w > 0.5) {
        const e = Math.min(h / 2, w);
        g.fillStyle = i === best ? green : pale;
        g.beginPath();
        g.roundRect(rtl ? x - w : x, cy - h / 2, w, h, rtl ? [e, 0, 0, e] : [0, e, e, 0]);
        g.fill();
      }
      g.globalAlpha = easeOut(at / 0.4);
      words(nice(d.value * easeOut(at / 0.9)), x + dir * (w + 20 * u), cy, i === best ? leaf : ink, rtl ? "right" : "left", px * (i === best ? 1.1 : 1), 700);
      g.globalAlpha = 1;
    });
  };

  const pie = (list: Pt[], t: number, y: number) => {
    const all = list.filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
    const slices = all.length > 6 ? [...all.slice(0, 5), { label: arabic(all[0].label) ? "أخرى" : "Other", value: all.slice(5).reduce((x, d) => x + d.value, 0) }] : all;
    if (!slices.length) return;
    const total = slices.reduce((x, d) => x + d.value, 0) || 1;
    const rtl = slices.filter((d) => arabic(d.label)).length * 2 >= slices.length;
    const color = (i: number) => (i === 5 && all.length > 6 ? mix(style.background, ink, 0.35) : i === 0 ? green : palette[i]);
    const share = (v: number) => `${((100 * v) / total).toFixed(1)}%`;
    const area = B - y;
    const gap = 30 * u;
    const lw = wide ? (W - 2 * M - gap) * 0.54 : W - 2 * M;
    const dw = wide ? W - 2 * M - gap - lw : W - 2 * M;
    const dh = wide ? area : area * 0.52;
    const dx = wide && rtl ? W - M - dw : M;
    card(dx, y, dw, dh, easeOut(t / 0.5));
    const R = Math.min(dw, dh) * 0.4;
    const [cx, cy] = [dx + dw / 2, y + dh / 2];
    glow(cx, cy, R * 0.75, easeOut((t - beat(1)) / 0.7), 1);
    const sweep = easeInOut((t - beat(0.5)) / 1.3) * TAU;
    let a = -Math.PI / 2;
    const dir = rtl ? -1 : 1;
    slices.forEach((d, i) => {
      const len = (d.value / total) * sweep;
      const cut = Math.min(0.014, len / 4);
      if (len > 0.002) {
        const [from, to] = [a + dir * cut, a + dir * (len - cut)];
        g.fillStyle = color(i);
        g.beginPath();
        g.arc(cx, cy, R * (i ? 1 : 1.045 + 0.015 * pulse()), from, to, rtl);
        g.arc(cx, cy, R * 0.66, to, from, !rtl);
        g.fill();
      }
      a += dir * len;
    });
    g.globalAlpha = easeOut((t - beat(1.5)) / 0.4);
    words(share(slices[0].value), cx, cy, leaf, "center", (R / u) * 0.29, 700);
    g.globalAlpha = 1;
    const lx = wide ? (rtl ? M : dx + dw + gap) : M;
    const ly = wide ? y : y + dh + gap;
    const lh = B - ly;
    card(lx, ly, lw, lh, easeOut((t - beat(0.5)) / 0.5));
    // Two columns when there is little height below the ring (a square).
    const cols = !wide && (lh - 40 * u) / slices.length < 62 * u ? 2 : 1;
    const rows = Math.ceil(slices.length / cols);
    const pad = 44 * u;
    const cw = (lw - 2 * pad - (cols - 1) * 40 * u) / cols;
    const row = Math.min(130 * u, (lh - 40 * u) / rows);
    const y0 = ly + (lh - row * rows) / 2;
    const px = Math.min(40, (row / u) * 0.42);
    font(px, 700);
    const valW = Math.max(...slices.map((d) => g.measureText(share(d.value)).width));
    slices.forEach((d, i) => {
      const at = t - beat(1.5 + (i * 3) / Math.max(6, slices.length));
      const c = y0 + row * ((i % rows) + 0.5);
      const col = Math.floor(i / rows);
      const bx = lx + pad + (rtl ? cols - 1 - col : col) * (cw + 40 * u);
      const k = easeOut(at / 0.45);
      g.globalAlpha = k;
      if (i % rows) (g.fillStyle = alpha(ink, 0.09)), g.fillRect(rtl ? bx + cw * (1 - k) : bx, c - row / 2, cw * k, 2 * u);
      dot(rtl ? bx + cw - 14 * u : bx + 14 * u, c, Math.min(14 * u, row * 0.18) * Math.max(0, liquid(at)), color(i));
      words(d.label, rtl ? bx + cw - 46 * u : bx + 46 * u, c, ink, rtl ? "right" : "left", px, i ? 600 : 700, cw - 66 * u - valW);
      words(share(d.value), rtl ? bx : bx + cw, c, i ? ink : leaf, rtl ? "left" : "right", px, 700);
      g.globalAlpha = 1;
    });
  };

  const line = (data: Pt[], t: number, y: number) => {
    card(M, y, W - 2 * M, B - y, easeOut(t / 0.5));
    if (!data.length) return;
    const lo = Math.min(0, ...data.map((d) => d.value));
    const hi = Math.max(...data.map((d) => d.value), lo + 1e-9);
    const best = data.reduce((b, d, i) => (d.value > data[b].value ? i : b), 0);
    const [x0, x1, yb, yt] = [M + 130 * u, W - M - 130 * u, B - 104 * u, y + 130 * u];
    const X = (i: number) => (data.length < 2 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (data.length - 1));
    // The graduated line of the design carries the names.
    const base = easeInOut(t / 0.8) * (x1 - x0 + 120 * u);
    g.fillStyle = leaf;
    g.fillRect(x0 - 60 * u, yb - 1.5 * u, base, 3 * u);
    for (let q = 0; q < base; q += 27 * u) g.fillRect(x0 - 60 * u + q, yb - 13 * u, 1.6 * u, 12 * u);
    const pts = data.map((d, i) => [X(i), yb - ((d.value - lo) / (hi - lo)) * (yb - yt)]);
    // The curve is drawn from one side to the other, over three beats.
    const draw = clamp((t - beat(1)) / 2);
    const reach = x0 + (x1 - x0) * easeInOut(draw);
    const curve = () => pts.forEach(([x, q], i) => (i ? g.bezierCurveTo((pts[i - 1][0] + x) / 2, pts[i - 1][1], (pts[i - 1][0] + x) / 2, q, x, q) : g.moveTo(x, q)));
    glow(X(best), pts[best][1] - 56 * u, 170 * u, easeOut((reach - X(best)) / (90 * u)), 0.75);
    g.save();
    g.beginPath();
    g.rect(0, 0, reach + 5 * u, H);
    g.clip();
    g.beginPath();
    curve();
    g.lineTo(X(data.length - 1), yb);
    g.lineTo(X(0), yb);
    const area = g.createLinearGradient(0, yt, 0, yb);
    area.addColorStop(0, alpha(green, 0.3));
    area.addColorStop(1, alpha(green, 0.02));
    g.fillStyle = area;
    g.fill();
    g.beginPath();
    curve();
    g.strokeStyle = green;
    g.lineWidth = 7 * u;
    g.lineJoin = g.lineCap = "round";
    g.stroke();
    g.restore();
    const every = Math.ceil(data.length / (wide ? 9 : 5));
    const each = data.length <= (wide ? 9 : 5);
    data.forEach((d, i) => {
      const k = draw <= 0 ? 0 : clamp((reach + 90 * u * easeOut((t - beat(1) - 1.85) / 0.4) - X(i)) / (90 * u));
      const last = i === data.length - 1;
      if (last || (i % every === 0 && data.length - 1 - i >= every * 0.6)) words(d.label, X(i), yb + 46 * u, i === best ? ink : soft, "center", 32, 600, (x1 - x0) / Math.min(data.length, wide ? 9 : 5));
      if (k <= 0 || !(each || i === best || last)) return;
      const r = (i === best ? 15 + 3 * pulse() : 10) * u * k;
      dot(X(i), pts[i][1], r + 5 * u * k, white);
      dot(X(i), pts[i][1], r, i === best ? leaf : green);
      g.globalAlpha = k;
      words(nice(d.value), X(i), pts[i][1] - (i === best ? 60 : 44) * u, i === best ? leaf : ink, "center", i === best ? 54 : 34, 700);
      g.globalAlpha = 1;
    });
  };

  const text = (body: string, titled: boolean, t: number, y: number) => {
    const rtl = arabic(body);
    const w = W - 2 * M;
    const pad = (wide ? 90 : 60) * u;
    const lines = wide ? 6 : 10;
    const px = body.length < 90 ? 78 : 62;
    let f = fit(body, px, 600, w - pad * 2, lines, 32);
    for (let q = f.px; q > 32 && f.l.length * f.px * 1.42 * u + 210 * u > B - y; ) f = fit(body, (q *= 0.95), 600, w - pad * 2, lines + 2, 32);
    const h = Math.min(B - y, f.l.length * f.px * 1.42 * u + 210 * u);
    const top = y + (B - y - h) * (titled ? 0.42 : 0.5);
    card(M, top, w, h, easeOut(t / 0.5), 36);
    block(body, top + 138 * u, f.px, 600, ink, t - beat(1), { x: M + pad, w: w - pad * 2 + 2, lines: lines + 2, lead: 1.42, right: rtl, mid: false });
  };

  /** What is under a picture: the white card, leaned as a photograph for photos. Draws `picture` on it. */
  const print = (x: number, y: number, w: number, h: number, photo: boolean, t: number, picture: () => void) => {
    const k = easeOut(t / 0.7);
    g.save();
    if (photo) {
      g.translate(x + w / 2, y + h / 2);
      g.rotate((-0.022 + 0.05 * (1 - k)) * (1 + 0.1 * pulse()));
      g.scale(0.94, 0.94);
      g.translate(-x - w / 2, -y - h / 2);
    }
    card(x - 20 * u, y - 20 * u, w + 40 * u, h + (photo ? 76 : 40) * u, k, photo ? 10 : 36);
    picture();
    g.restore();
    flat();
  };

  return { backdrop, heading, title, number, bullets, bars, pie, line, text, print, note };
}
