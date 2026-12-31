/**
 * Draws a video, frame by frame, on a canvas and encodes it with the browser's own encoder (H.264 MP4 when the
 * computer has one, VP9 otherwise). Runs in a hidden page: see server/video.ts. Nothing is sent anywhere.
 *
 * The music is a loop of 5 bars at 90 beats a minute with its own ending (data/sound). It is already encoded, and a bar
 * is a whole number of its packets: the packets are only put one after the other, for a video of any length. The scenes
 * change on its beats, what appears in them appears on its beats, and the drawings move with its low notes.
 */
import { BufferTarget, CanvasSource, EncodedAudioPacketSource, EncodedPacket, Mp4OutputFormat, Output, QUALITY_HIGH, WebMOutputFormat, getFirstEncodableVideoCodec } from "mediabunny";

import { dataTemplate } from "./videoData.ts";
import { counted, nice, numbersOf } from "./figure.ts";
import { MapScene, World, mapPainter } from "./videoMap.ts";

interface Scene {
  type: string;
  title?: string;
  text?: string;
  items?: string[];
  value?: string;
  image?: string;
  /** News: photos of the first and last pictures. */
  gallery?: string[];
  /** A photograph: it may fill the picture (a map or a drawing is always shown whole). */
  photo?: boolean;
  /** News: the subject, above the headline; the paper and the date, at the bottom. */
  kicker?: string;
  foot?: string;
  chart?: string;
  data?: Array<{ label: string; value: number }>;
  map?: MapScene;
  duration: number;
}
interface Spec {
  width: number;
  height: number;
  fps: number;
  scenes: Scene[];
  style: { background: string; text_color: string; accent: string; second: string; font: string; head?: string; serif?: string; template: string };
  /** Word of the news bar, and what is written in it. */
  lang?: string;
  tag: string;
  about: string;
  /** The countries of the map, when a scene shows one. */
  world?: World;
  stills?: number[];
  part?: [number, number];
  /** The packets (ADTS) of the music, and how they are laid: see server/video.ts. */
  music?: { data: string; loop: number; join: number; tail: number; bars: number; pulse: number[]; end: number[] };
}

const PALETTES: Record<string, string[]> = {
  nabih: ["#e8501f", "#00929a", "#c98a12", "#5b6bb5", "#4f9a3c", "#b0406a"],
  official: ["#0b6b4f", "#b98f3a", "#2f7fa8", "#8a4b2d", "#7aa33c", "#56457f"],
  news: ["#f0592a", "#1c1d0c", "#8a8f6a", "#b9a58c", "#5d7a80", "#d9a441"],
  data: ["#5c8276", "#dd8a2e", "#7d5fbd", "#93992a", "#bf4f74", "#4472bd"],
  social: ["#ffd23f", "#ff4f8b", "#4be3ff", "#8dff9a", "#ff9a3c", "#c9b6ff"],
  heritage: ["#e39a45", "#b4532a", "#7fa37a", "#d8c08a", "#6f8fae", "#c4738a"],
  explain: ["#2563eb", "#f59e0b", "#10a37f", "#e4576b", "#8b5cf6", "#0ea5c6"],
  event: ["#dcb25f", "#b8566b", "#f3dca6", "#8c6f9e", "#7fa59a", "#d98a5b"],
};
const LEAD = [0.3, 0.1, 0.42, 0.56, 0.24, 0.62, 0.8, 0.4, 0.08, 0.28, 0.6, 0.5];
const WIPE = 0.9;
/** One beat of the music, in seconds. */
const BEAT = 2 / 3;
/** A scene begins a little before it is seen, under the change of picture. */
const EARLY = WIPE * 0.22;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;
const easeInOut = (x: number) => ((x = clamp(x)) < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** Liquid rise: goes a little over the level, then settles. */
const liquid = (t: number) => (t <= 0 ? 0 : 1 - Math.exp(-4.6 * t) * Math.cos(6.2 * t));
const arabic = (s: string) => /[\u0590-\u08ff]/.test(s);

function mix(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * clamp(k)).toString(16).padStart(2, "0")).join("")}`;
}

/** The packets of the music, for a video of `seconds`: whole bars of the loop, then its ending, on the last scene. */
async function play(sound: EncodedAudioPacketSource, m: NonNullable<Spec["music"]>, seconds: number) {
  const bytes = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0));
  const packets: Uint8Array[] = [];
  for (let i = 0; i + 7 < bytes.length; ) {
    const n = ((bytes[i + 3] & 3) << 11) | (bytes[i + 4] << 3) | (bytes[i + 5] >> 5);
    packets.push(bytes.subarray(i + 7, i + n));
    i += n;
  }
  const bar = 125;
  const [loop, end] = [packets.slice(0, m.loop), packets.slice(m.loop)];
  const n = m.bars * bar;
  const first = m.loop - (n % m.loop);
  // The loop begins where it must so that the ending comes just after its last bar.
  const all = n ? [...Array.from({ length: n - m.join }, (_, i) => loop[(first + i) % m.loop]), ...end] : end.slice(m.join);
  const step = 1024 / 48000;
  const config = { codec: "mp4a.40.2", numberOfChannels: 2, sampleRate: 48000, description: new Uint8Array([0x11, 0x90]) };
  for (let i = 0; i < all.length && i * step < seconds; i++) await sound.add(new EncodedPacket(all[i], "key", i * step, step), i ? undefined : { decoderConfig: config });
}

async function render(spec: Spec): Promise<{ data: string; ext: string; seconds: number; codec: string }> {
  const { width: W, height: H, fps, style } = spec;
  numbersOf(spec.lang);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d", { alpha: false })!;
  // Any CSS colour (name, rgb…) becomes #rrggbb.
  for (const [k, def] of [["background", "#e4d7ca"], ["text_color", "#2e2312"], ["accent", "#f2551f"], ["second", "#00929a"]] as const) {
    g.fillStyle = def;
    g.fillStyle = style[k];
    style[k] = String(g.fillStyle);
  }
  const u = Math.min(W, H) / 1080; // unit: sizes are written for a 1080 picture
  const wide = W >= H;
  const T = style.template;
  const M = (T === "event" ? (wide ? 170 : 130) : T === "social" ? 84 : 100) * u; // margin
  const B = M; // margin of the bottom
  /** News: height of the bar at the top of the page. */
  const BAR = 88 * u;
  const centred = T === "event" || T === "heritage";
  /** Time since the beginning of the video, for what never stops moving. */
  let clock = 0;
  let seconds = 1;
  /** Strength of the low notes of the music now, 0 to 1. */
  let pulse = 0;
  let begins = 0;
  /** Beat `n` of the scene, in the time of its drawing. */
  const beat = (n: number) => n * BEAT - begins;
  /** The nearest half beat: what comes in, comes in on the music. */
  const on = (d: number) => Math.max(0, beat(Math.max(0, Math.round((d + begins) / (BEAT / 2))) / 2));
  const strength = (time: number) => {
    const m = spec.music;
    if (!m) return 0;
    const f = Math.round(time * 30);
    const n = m.bars * 80;
    return (f < n ? m.pulse[(m.pulse.length - ((m.bars * 80) % m.pulse.length) + f) % m.pulse.length] : m.end[f - n]) ?? 0;
  };
  const fam = `${style.font}, "Segoe UI", Tahoma, sans-serif`;
  // The canvas does not wait for fonts: load them before the first frame.
  await Promise.all([...document.fonts].map((f) => f.load()));
  // The news has a tall narrow type for all that is bold, as in a magazine.
  const font = (px: number, weight = 500) => (g.font = `${weight} ${Math.round(px * u)}px ${style.head && weight >= 600 ? `${style.head}, ${fam}` : fam}`);
  const soft = mix(style.text_color, style.background, 0.38);
  const track = mix(style.background, style.text_color, 0.12);

  const images = new Map<string, HTMLImageElement>();
  for (const s of spec.scenes)
    for (const src of s.gallery ?? []) {
      const im = new Image();
      im.src = src;
      await im.decode().then(() => images.set(src, im), () => {});
    }
  for (const s of spec.scenes)
    if (s.image && !images.has(s.image)) {
      const im = new Image();
      im.src = s.image;
      try {
        await im.decode();
        images.set(s.image, im);
      } catch {
        // A damaged photo of the web: the words are shown without it.
        s.image = undefined;
        s.type = "text";
      }
    }

  const wrap = (text: string, max: number): string[] => {
    const out: string[] = [];
    for (const par of text.split(/\n+/)) {
      let line = "";
      for (const w of par.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${w}` : w;
        if (line && g.measureText(next).width > max) (out.push(line), (line = w));
        else line = next;
      }
      if (line) out.push(line);
    }
    return out;
  };
  /** Largest size (from `px` down) at which the text fits in the given width and number of lines. */
  const fit = (text: string, px: number, weight: number, max: number, lines: number, min = 26) => {
    for (; px > min; px *= 0.93) {
      font(px, weight);
      const l = wrap(text, max);
      if (l.length <= lines && l.every((x) => g.measureText(x).width <= max)) return { px, l };
    }
    font(min, weight);
    const l = wrap(text, max);
    return { px: min, l: l.length > lines ? [...l.slice(0, lines - 1), `${l[lines - 1]}…`] : l };
  };
  /** Lines of text, on the right for Arabic; each line rises into place. Returns the height used. */
  const block = (text: string, y: number, px: number, weight: number, color: string, t: number, o: { x?: number; w?: number; lines?: number; lead?: number; right?: boolean; mid?: boolean } = {}) => {
    const x = o.x ?? M;
    const w = o.w ?? W - 2 * M;
    const f = fit(text, px, weight, w, o.lines ?? 3);
    font(f.px, weight);
    const rtl = arabic(text);
    const right = o.right ?? rtl;
    g.direction = rtl ? "rtl" : "ltr";
    const mid = o.mid ?? centred;
    g.textAlign = mid ? "center" : right ? "right" : "left";
    g.textBaseline = "alphabetic";
    const lh = f.px * (o.lead ?? 1.28) * u;
    f.l.forEach((line, i) => {
      const k = easeOut((t - i * 0.09) / 0.7);
      g.globalAlpha = k;
      g.fillStyle = color;
      g.fillText(line, mid ? x + w / 2 : right ? x + w : x, y + f.px * u * 0.85 + i * lh + (1 - k) * 46 * u);
    });
    g.globalAlpha = 1;
    return f.l.length * lh;
  };

  // ---- What makes each template different: background, headings, title scene, change of scene.
  const alpha = (c: string, a: number) => c + Math.round(clamp(a) * 255).toString(16).padStart(2, "0");
  /** Eight-pointed star of the zellige. */
  const star = (x: number, y: number, R: number, turn = 0) => {
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + turn;
      const q = i % 2 ? R * 0.765 : R;
      g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    g.closePath();
  };
  const zellige = (x: number, y: number, w: number, h: number, size: number, line: string, fill = "") => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.lineWidth = Math.max(1, size * 0.045);
    for (let r = 0, cy = y + (h % size) / 2 - size / 2 + (h < size * 1.6 ? size / 2 : 0); cy < y + h + size; r++, cy += size)
      for (let cx = x; cx < x + w + size; cx += size) {
        star(cx, cy, size * 0.5, Math.PI / 8);
        if (fill) (g.fillStyle = fill), g.fill();
        g.strokeStyle = line;
        g.stroke();
        star(cx, cy, size * 0.24, 0);
        g.stroke();
      }
    g.restore();
  };
  const backdrop = () => {
    if (T === "official") {
      zellige(0, 0, W, 38 * u, 38 * u, style.second, style.accent);
      g.fillStyle = style.accent;
      g.fillRect(0, H - 12 * u, W, 12 * u);
      g.fillStyle = style.second;
      g.fillRect(0, H - 17 * u, W, 4 * u);
      g.strokeStyle = alpha(style.accent, 0.07);
      g.lineWidth = 3 * u;
      for (const k of [1, 0.72, 0.46]) star(W * 0.98, H * 0.96, 430 * u * k, clock * 0.03), g.stroke();
    } else if (T === "data") {
      figures.backdrop();
    } else if (T === "social") {
      const a = clock * 0.25;
      const light = g.createLinearGradient(W / 2 + (Math.cos(a) * W) / 2, 0, W / 2 - (Math.cos(a) * W) / 2, H);
      light.addColorStop(0, mix(style.background, "#120638", 0.18));
      light.addColorStop(0.55, style.background);
      light.addColorStop(1, mix(style.background, style.second, 0.72));
      g.fillStyle = light;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 4; i++) {
        const [x, y, R] = [W * (0.5 + 0.55 * Math.cos(a * 1.3 + i * 1.7)), H * (0.5 + 0.5 * Math.sin(a + i * 2.1)), (150 + i * 60) * u * (1 + 0.14 * pulse)];
        g.fillStyle = alpha(i % 2 ? style.second : "#ffffff", i % 2 ? 0.16 : 0.07);
        g.beginPath();
        g.arc(x, y, R, 0, 7);
        g.fill();
      }
    } else if (T === "heritage") {
      const glow = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.max(W, H) * 0.66);
      glow.addColorStop(0, mix(style.background, style.second, 0.42));
      glow.addColorStop(1, style.background);
      g.fillStyle = glow;
      g.fillRect(0, 0, W, H);
      zellige(0, 0, W, H, 170 * u, alpha(style.accent, 0.07));
    } else if (T === "explain") {
      g.fillStyle = alpha(style.accent, 0.09);
      const step = 54 * u;
      for (let x = step; x < W; x += step) g.fillRect(x, 0, 1.6 * u, H);
      for (let y = step; y < H; y += step) g.fillRect(0, y, W, 1.6 * u);
    } else if (T === "event") {
      const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.62);
      glow.addColorStop(0, mix(style.background, "#ffffff", 0.1));
      glow.addColorStop(1, mix(style.background, "#000000", 0.35));
      g.fillStyle = glow;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 46; i++) {
        const [x, y] = [((i * 0.6180339) % 1) * W, H - (((i * 0.37 + clock * (0.018 + (i % 5) * 0.006)) % 1) * H)];
        g.fillStyle = alpha(style.second, 0.12 + 0.3 * Math.abs(Math.sin(clock * 1.3 + i)));
        star(x, y, (2.5 + (i % 4) * 1.6) * u);
        g.fill();
      }
      g.strokeStyle = style.accent;
      for (const [inset, width] of [[44, 5], [60, 1.8]]) {
        g.lineWidth = width * u;
        g.strokeRect(inset * u, inset * u, W - 2 * inset * u, H - 2 * inset * u);
      }
      for (const [x, y] of [[52, 52], [W / u - 52, 52], [52, H / u - 52], [W / u - 52, H / u - 52]]) {
        star(x * u, y * u, 40 * u, Math.PI / 8);
        g.fillStyle = mix(style.background, "#000000", 0.3);
        g.fill();
        g.lineWidth = 3.5 * u;
        g.stroke();
        star(x * u, y * u, 17 * u);
        g.fillStyle = style.accent;
        g.fill();
      }
    }
  };
  /** Over the scene: the paper and the date, when the scene gives them. */
  const overlay = (s: Scene) => {
    if (T === "news" || !s.foot) return;
    font(30, 500);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.direction = arabic(s.foot) ? "rtl" : "ltr";
    g.fillStyle = s.type === "image" && s.photo && (T === "social" || T === "heritage") ? "#ffffffcc" : soft;
    g.fillText(s.foot, W / 2, H - (T === "event" ? 104 : 46) * u);
  };

  // ---- News: the pages of a magazine.
  const paper = style.background, ink = style.text_color, deep = style.second;
  const rtlPage = arabic(spec.tag);
  /** Pages set one above the other (phone, square) or side by side. */
  const stacked = W / H < 1.3;
  const E = (stacked ? 64 : 84) * u; // edge of the page
  const ground = (c: string) => ((g.fillStyle = c), g.fillRect(0, 0, W, H));
  const rule = (x: number, y: number, w: number, c: string, k = 1, h = 2) => {
    g.fillStyle = c;
    g.fillRect(rtlPage ? x + w * (1 - k) : x, y, w * k, Math.max(1, h * u));
  };
  const small = (text: string, x: number, y: number, c: string, right: boolean, px = 27, weight = 500, max = W * 0.4) => {
    font(px, weight);
    let q = text;
    while (q.length > 6 && g.measureText(q).width > max) q = `${q.replace(/…$/, "").slice(0, -2).trimEnd()}…`;
    g.textAlign = right ? "right" : "left";
    g.textBaseline = "middle";
    g.direction = arabic(q) ? "rtl" : "ltr";
    g.fillStyle = c;
    g.fillText(q, x, y);
    return g.measureText(q).width;
  };
  const masthead = (s: Scene, c: string, mark: string) => {
    const y = BAR / 2 + 3 * u;
    small(spec.about, rtlPage ? W - E : E, y, c, rtlPage, 25, 500, W * 0.33);
    font(54, 700);
    g.textAlign = "center";
    g.direction = rtlPage ? "rtl" : "ltr";
    g.fillStyle = mark;
    g.fillText(spec.tag, W / 2, y);
    const n = String(spec.scenes.length), at = String(spec.scenes.indexOf(s) + 1);
    font(36, 700);
    g.direction = "ltr";
    g.textAlign = rtlPage ? "left" : "right";
    g.fillText(`${at.padStart(n.length, "0")} / ${n}`, rtlPage ? E : W - E, y);
    g.fillStyle = alpha(c, 0.55);
    g.fillRect(0, BAR - 2 * u, W, 2 * u);
    g.fillStyle = mark;
    g.fillRect(rtlPage ? W * (1 - clock / seconds) : 0, BAR - 5 * u, (W * clock) / seconds, 5 * u);
  };
  /** A photo that fills its frame: uncovered from the bottom, then slowly nearer. Faces are in the upper part. */
  const framed = (im: HTMLImageElement, x: number, y: number, w: number, h: number, t: number, d: number, up = 0.3) => {
    const k = easeInOut(t / 0.9);
    if (k <= 0) return;
    g.save();
    g.beginPath();
    g.rect(x, y + h * (1 - k), w, h * k);
    g.clip();
    const z = Math.max(w / im.naturalWidth, h / im.naturalHeight) * (1.14 - 0.06 * easeOut(t / 1.4) + 0.05 * clamp(t / d) + 0.012 * pulse);
    const [iw, ih] = [im.naturalWidth * z, im.naturalHeight * z];
    g.imageSmoothingQuality = "high";
    g.drawImage(im, x + (w - iw) / 2, y + (h - ih) * up, iw, ih);
    g.restore();
  };
  /** The subject in a thin frame, with the date beside it. */
  const label = (word: string, date: string, x: number, w: number, y: number, c: string, t: number) => {
    g.globalAlpha = easeOut(t / 0.5);
    let at = rtlPage ? x + w : x;
    const way = rtlPage ? -1 : 1;
    if (word) {
      font(28, 500);
      const bw = g.measureText(word).width + 36 * u;
      g.strokeStyle = c;
      g.lineWidth = Math.max(1, 2 * u);
      g.strokeRect(rtlPage ? at - bw : at, y, bw, 50 * u);
      small(word, at + way * 18 * u, y + 27 * u, c, rtlPage, 28);
      at += way * (bw + 24 * u);
    }
    if (date) small(date, at, y + 27 * u, c, rtlPage, 28);
    g.globalAlpha = 1;
  };
  /** The four-pointed mark before the name of the paper. */
  const spark = (x: number, y: number, R: number, c: string) => {
    g.fillStyle = c;
    g.beginPath();
    for (let i = 0; i < 8; i++) g.lineTo(x + Math.cos((i * Math.PI) / 4) * (i % 2 ? R * 0.26 : R), y + Math.sin((i * Math.PI) / 4) * (i % 2 ? R * 0.26 : R));
    g.fill();
  };
  const credit = (from: string, x: number, w: number, y: number, c: string, mark: string, t: number) => {
    if (!from) return;
    g.globalAlpha = easeOut(t / 0.5);
    spark(rtlPage ? x + w - 15 * u : x + 15 * u, y, 17 * u, mark);
    small(from, rtlPage ? x + w - 46 * u : x + 46 * u, y, c, rtlPage, 29, 500, w - 50 * u);
    g.globalAlpha = 1;
  };
  /** Headline, subject, words and paper, in a column from `y` to `end`. The words take the lines that are left. */
  const column = (s: Scene, x: number, w: number, y: number, end: number, px: number, c: string, mark: string, t: number) => {
    const [from = "", when = ""] = (s.foot ?? "").split(" · ");
    const title = s.title || s.text || "";
    const words = s.title ? s.text ?? "" : "";
    const right = rtlPage;
    const last = from ? 76 * u : 0;
    const most = (end - y - last) * (words ? 0.56 : 0.8);
    let f = fit(title, px, 700, w, 7, 44);
    while (f.px > 46 && f.l.length * f.px * 1.2 * u > most) f = fit(title, f.px * 0.94, 700, w, 7, 44);
    y += block(title, y, f.px, 700, c, t, { x, w, lines: 7, lead: 1.2, right, mid: false }) + 26 * u;
    if (s.kicker || when) label(s.kicker ?? "", when, x, w, y, c, t - on(0.35)), (y += 82 * u);
    if (words) {
      const room = Math.floor((end - last - y) / (45 * 1.5 * u));
      if (room > 0) block(words, y, 45, 500, alpha(c, 0.86), t - on(0.5), { x, w, lines: Math.min(room, 9), lead: 1.5, right, mid: false });
    }
    if (from) rule(x, end - 58 * u, w, alpha(c, 0.4), easeInOut((t - on(0.4)) / 0.8)), credit(from, x, w, end - 20 * u, c, mark, t - on(0.7));
  };
  const story = (s: Scene, t: number) => {
    const im = s.type === "image" && s.image ? images.get(s.image) : undefined;
    const n = spec.scenes.filter((q) => q.foot || q.photo).indexOf(s);
    const end = H - E * 0.8;
    const top = BAR + 56 * u;
    const w = W - 2 * E;
    if (!im) {
      // No photo: the headline is the picture.
      ground(style.accent);
      const cw = stacked ? w : w * 0.86;
      column(s, rtlPage ? W - E - cw : E, cw, top + 20 * u, end, stacked ? 150 : 176, ink, ink, t - on(0.1));
      return masthead(s, ink, ink);
    }
    const v = n % 3;
    if (stacked) {
      const ph = H * (H > W ? 0.45 : 0.42);
      if (v === 1) {
        ground(deep);
        framed(im, 0, BAR, W, ph, t, s.duration);
        column(s, E, w, BAR + ph + 50 * u, end, 108, paper, style.accent, t - on(0.25));
        return masthead(s, paper, style.accent);
      }
      if (v === 2) {
        framed(im, 0, H - ph, W, ph, t, s.duration);
        column(s, E, w, top, H - ph - 40 * u, 108, ink, style.accent, t - on(0.25));
        return masthead(s, ink, style.accent);
      }
      framed(im, E, top - 6 * u, w, ph - 40 * u, t, s.duration);
      column(s, E, w, top + ph, end, 108, ink, style.accent, t - on(0.25));
      return masthead(s, ink, style.accent);
    }
    if (v === 1) {
      // Dark page, the photo to the edge.
      ground(deep);
      const pw = W * 0.5;
      framed(im, rtlPage ? 0 : W - pw, BAR, pw, H - BAR, t, s.duration);
      const cw = W - pw - E - 70 * u;
      column(s, rtlPage ? W - E - cw : E, cw, top, end, 112, paper, style.accent, t - on(0.25));
      return masthead(s, paper, style.accent);
    }
    if (v === 2) {
      // A wide photo over the words, on two columns.
      const ph = H * 0.5;
      framed(im, 0, BAR, W, ph, t, s.duration, 0.35);
      const y = BAR + ph + 46 * u;
      const a = w * 0.56, b = w - a - 80 * u;
      column({ ...s, text: "", foot: "", kicker: "", title: s.title || s.text }, rtlPage ? W - E - a : E, a, y, end + 40 * u, 98, ink, style.accent, t - on(0.25));
      const x = rtlPage ? E : W - E - b;
      const [from = "", when = ""] = (s.foot ?? "").split(" · ");
      label(s.kicker ?? "", when, x, b, y + 6 * u, ink, t - on(0.45));
      const room = Math.floor((end - 76 * u - y - 84 * u) / (35 * 1.5 * u));
      if (s.title && s.text && room > 0) block(s.text, y + 84 * u, 35, 500, alpha(ink, 0.86), t - on(0.6), { x, w: b, lines: room, lead: 1.5, right: rtlPage, mid: false });
      credit(from, x, b, end - 14 * u, ink, style.accent, t - on(0.8));
      return masthead(s, ink, style.accent);
    }
    const pw = W * 0.4;
    framed(im, rtlPage ? W - E - pw : E, top, pw, end - top, t, s.duration);
    const cw = w - pw - 70 * u;
    column(s, rtlPage ? E : W - E - cw, cw, top - 8 * u, end, 122, ink, style.accent, t - on(0.25));
    masthead(s, ink, style.accent);
  };
  /** First and last pages: the name in giant letters beside the photos. */
  const cover = (s: Scene, t: number) => {
    const last = spec.scenes.indexOf(s) > 0;
    const [c, mark] = last ? [paper, style.accent] : [ink, style.accent];
    if (last) ground(deep);
    const ims = (s.gallery ?? []).map((q) => images.get(q)).filter((q): q is HTMLImageElement => Boolean(q)).slice(0, 3);
    const w = W - 2 * E;
    const end = H - E * 0.8;
    let x = E, cw = w, y = BAR + 60 * u;
    const flip = (a: number, aw: number) => (rtlPage ? a : W - a - aw); // boxes are written for the left side
    if (stacked) {
      const h = H * 0.42;
      const at = end - h;
      if (ims.length > 2) {
        const [a, b] = [w * 0.6, w * 0.36];
        framed(ims[0], flip(E + b + w * 0.04, a), at, a, h, t - on(0.1), s.duration);
        framed(ims[1], flip(E, b), at - h * 0.12, b, h * 0.52, t - on(0.3), s.duration);
        framed(ims[2], flip(E, b), at + h * 0.46, b, h * 0.54, t - on(0.45), s.duration);
      } else if (ims.length) framed(ims[0], E, at, w, h, t - on(0.1), s.duration);
      else {
        const k = easeInOut(t / 0.9);
        g.fillStyle = style.accent;
        g.fillRect(0, H - (h + E) * k, W, (h + E) * k);
        spark(W / 2, H - (h + E) / 2, h * 0.36 * Math.max(0, liquid(t - on(0.4))), last ? paper : ink);
      }
      y = BAR + 70 * u;
    } else {
      const pw = W * 0.44;
      const top = BAR + 56 * u;
      if (ims.length > 2) {
        const [a, b] = [pw * 0.57, pw * 0.39];
        framed(ims[0], flip(E + b + pw * 0.04, a), top, a, (end - top) * 0.86, t - on(0.1), s.duration);
        framed(ims[1], flip(E, b), top + (end - top) * 0.1, b, (end - top) * 0.4, t - on(0.3), s.duration);
        framed(ims[2], flip(E, b), top + (end - top) * 0.54, b, (end - top) * 0.46, t - on(0.45), s.duration);
      } else if (ims.length) framed(ims[0], flip(E, pw), top, pw, end - top, t - on(0.1), s.duration);
      else {
        const k = easeInOut(t / 0.9);
        g.fillStyle = style.accent;
        g.fillRect(flip(0, W * 0.38), BAR + (H - BAR) * (1 - k), W * 0.38, (H - BAR) * k);
        spark(flip(W * 0.19, 0), BAR + (H - BAR) / 2, 190 * u * Math.max(0, liquid(t - on(0.4))), last ? paper : ink);
      }
      cw = ims.length ? w - pw - 70 * u : w - W * 0.38 + E - 60 * u;
      x = rtlPage ? W - E - cw : E;
    }
    const title = s.title ?? "";
    const most = stacked ? H * 0.32 : (end - y) * 0.62;
    let f = fit(title, 330, 700, cw, 4, 60);
    while (f.px > 60 && f.l.length * f.px * 1.12 * u > most) f = fit(title, f.px * 0.95, 700, cw, 4, 60);
    y += block(title, y, f.px, 700, last ? paper : ink, t - on(0.15), { x, w: cw, lines: 4, lead: 1.12, right: rtlPage, mid: false }) + 34 * u;
    if (s.text) {
      rule(x, y, cw, alpha(c, 0.5), easeInOut((t - on(0.4)) / 0.8));
      block(s.text, y + 30 * u, 40, 500, c, t - on(0.6), { x, w: cw, lines: 4, lead: 1.5, right: rtlPage, mid: false });
    }
    masthead(s, c, mark);
  };
  /** Other headlines: numbered lines between thin rules, on the dark page. */
  const others = (s: Scene, t: number) => {
    ground(deep);
    const w = W - 2 * E;
    const items = (s.items ?? []).slice(0, 8);
    let y = BAR + 56 * u;
    if (s.title) y += block(s.title, y, stacked ? 110 : 104, 700, paper, t, { x: E, w, lines: 2, lead: 1.2, right: rtlPage, mid: false }) + 34 * u;
    const row = Math.min((H - E * 0.8 - y) / Math.max(1, items.length), (stacked ? 230 : 170) * u);
    items.forEach((it, i) => {
      const at = t - on(0.3) - i * 0.16;
      const top = y + row * i;
      rule(E, top, w, alpha(paper, 0.32), easeInOut(at / 0.8));
      const num = 120 * u;
      font(62, 700);
      g.globalAlpha = easeOut(at / 0.5);
      g.fillStyle = style.accent;
      g.textAlign = rtlPage ? "right" : "left";
      g.textBaseline = "middle";
      g.direction = "ltr";
      g.fillText(String(i + 1).padStart(2, "0"), rtlPage ? W - E : E, top + row / 2 + 4 * u);
      g.globalAlpha = 1;
      const max = Math.max(1, Math.floor(row / (46 * 1.28 * u)));
      const f = fit(it, 50, 600, w - num, max, 30);
      block(it, top + (row - f.l.length * f.px * 1.28 * u) / 2, f.px, 600, paper, at, { x: rtlPage ? E : E + num, w: w - num, lines: max, right: rtlPage, mid: false });
    });
    masthead(s, paper, style.accent);
  };
  const ornament = (y: number, t: number) => {
    const k = easeOut((t - on(0.3)) / 0.8);
    const w = Math.min(230 * u, W * 0.2) * k;
    g.strokeStyle = g.fillStyle = style.accent;
    g.lineWidth = 3 * u;
    for (const d of [-1, 1]) {
      g.beginPath();
      g.moveTo(W / 2 + d * 34 * u, y);
      g.lineTo(W / 2 + d * (34 * u + w), y);
      g.stroke();
    }
    star(W / 2, y, 17 * u * k, t * 0.4);
    g.fill();
  };
  /** Small coloured label above a headline. */
  const plate = (word: string, y: number, t: number, right: boolean) => {
    font(34, 700);
    const rtl = arabic(word);
    const w = g.measureText(word).width + 44 * u;
    const x = centred ? (W - w) / 2 : right ? W - M - w : M;
    const k = easeOut(t / 0.5);
    g.save();
    g.beginPath();
    g.rect(right ? x + w * (1 - k) : x, y, w * k, 58 * u);
    g.clip();
    g.fillStyle = style.accent;
    g.fillRect(x, y, w, 58 * u);
    g.fillStyle = mix(style.background, "#000000", 0.4);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.direction = rtl ? "rtl" : "ltr";
    g.fillText(word, x + w / 2, y + 31 * u);
    g.restore();
  };
  /** The heading of a scene; gives back where its content begins. */
  const heading = (s: Scene, t: number) => {
    if (T === "data") return figures.heading(s, t, spec.scenes.indexOf(s) + 1, spec.scenes.length);
    const y0 = T === "official" ? M * 1.05 : M;
    if (!s.title) return T === "news" ? BAR + 50 * u : y0;
    const rtl = arabic(s.title);
    const side = (w: number) => (rtl ? W - M - w : M);
    if (T === "news") {
      const y = BAR + 50 * u;
      const h = block(s.title, y, 96, 700, ink, t, { lines: 2, lead: 1.2 });
      rule(M, y + h + 14 * u, W - 2 * M, alpha(ink, 0.55), easeInOut((t - on(0.2)) / 0.8));
      return y + h + 50 * u;
    }
    if (T === "social") return y0 + block(s.title, y0, 92, 800, style.accent, t, { lines: 3, lead: 1.2 }) + 36 * u;
    if (T === "explain") {
      const f = fit(s.title, 70, 700, W - 2 * M, 2);
      font(f.px, 700);
      const lh = f.px * 1.28 * u;
      g.fillStyle = alpha(style.second, 0.75);
      f.l.forEach((l, i) => {
        const w = (g.measureText(l).width + 24 * u) * easeInOut((t - on(0.25) - i * 0.2) / 0.6);
        g.fillRect(rtl ? W - M + 12 * u - w : M - 12 * u, y0 + i * lh + f.px * u * 0.56, w, f.px * u * 0.4);
      });
      return y0 + block(s.title, y0, 70, 700, style.text_color, t, { lines: 2 }) + 40 * u;
    }
    if (T === "event" || T === "heritage") {
      const h = block(s.title, y0, 78, 700, T === "event" ? style.accent : style.text_color, t, { lines: 2, mid: true, lead: 1.35 });
      ornament(y0 + h + 24 * u, t);
      return y0 + h + 74 * u;
    }
    const h = block(s.title, y0, 62, 700, style.text_color, t, { lines: 2 });
    if (T === "official") {
      const w = 170 * u * easeOut((t - on(0.25)) / 0.7);
      g.fillStyle = style.second;
      g.fillRect(rtl ? W - M - w : M, y0 + h + 12 * u, w, 7 * u);
      return y0 + h + 58 * u;
    }
    return y0 + h + 34 * u;
  };
  /** The first and last pictures. Each template has its own composition. */
  const titleScene = (s: Scene, t: number) => {
    const title = s.title || "";
    const rtl = arabic(title);
    const sub = s.text ?? "";
    if (T === "official") {
      const cy = H * (wide ? 0.3 : 0.27);
      const R = Math.min(W, H) * 0.15;
      const k = easeOut(t / 0.9);
      g.lineJoin = "round";
      for (const [q, w, c, turn] of [[1, 7, style.accent, 1], [0.74, 4, style.second, -1], [0.48, 5, style.accent, 1]] as const) {
        star(W / 2, cy, R * q * k * (1 + 0.06 * pulse), (Math.PI / 8) * (1 - k) + clock * 0.12 * turn);
        g.lineWidth = w * u;
        g.strokeStyle = c;
        g.stroke();
      }
      star(W / 2, cy, R * 0.2 * k, 0);
      g.fillStyle = style.second;
      g.fill();
      const y = cy + R + 70 * u;
      const h = block(title, y, wide ? 98 : 88, 700, style.accent, t - on(0.3), { lines: wide ? 2 : 4, lead: 1.24, mid: true });
      ornament(y + h + 26 * u, t - on(0.4));
      if (sub) block(sub, y + h + 74 * u, 44, 500, style.text_color, t - on(0.7), { lines: 3, mid: true });
    } else if (T === "data") {
      // The first picture announces the main figures of the video, taken from its scenes.
      const first = s === spec.scenes[0];
      figures.title(title, sub, t, { kicker: s.kicker, figures: first ? spec.scenes.filter((x) => x.type === "number" && x.value).slice(0, 3).map((x) => ({ value: String(x.value), label: x.title || x.text || "" })) : [] });
    } else if (T === "social") {
      const f = fit(title, 170, 800, W - 2 * M, wide ? 3 : 6, 60);
      const lh = f.px * 1.14 * u;
      const h = f.l.length * lh;
      const y = (H - h - (sub ? 150 * u : 0)) / 2;
      font(f.px, 800);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.direction = rtl ? "rtl" : "ltr";
      f.l.forEach((l, i) => {
        const k = Math.max(0, liquid(t - on(0.1) - i * 0.16));
        g.save();
        g.translate(W / 2, y + lh * (i + 0.5));
        g.scale(k, k);
        g.fillStyle = i % 2 ? style.accent : style.text_color;
        g.fillText(l, 0, 0);
        g.restore();
      });
      if (sub) {
        const q = fit(sub, 50, 700, W - 2 * M - 80 * u, 2);
        font(q.px, 700);
        const w = Math.max(...q.l.map((l) => g.measureText(l).width)) + 80 * u;
        const bh = q.l.length * q.px * 1.3 * u + 44 * u;
        const k = Math.max(0, liquid(t - on(0.7)));
        g.save();
        g.translate(W / 2, y + h + 60 * u + bh / 2);
        g.rotate(-0.035);
        g.scale(k, k);
        g.fillStyle = style.accent;
        g.beginPath();
        g.roundRect(-w / 2, -bh / 2, w, bh, 30 * u);
        g.fill();
        g.fillStyle = mix(style.background, "#000000", 0.45);
        g.direction = arabic(sub) ? "rtl" : "ltr";
        q.l.forEach((l, i) => g.fillText(l, 0, (i - (q.l.length - 1) / 2) * q.px * 1.3 * u + 3 * u));
        g.restore();
      }
    } else if (T === "heritage") {
      // A horseshoe arch, with the light behind it.
      const ah = H * (wide ? 0.86 : 0.7);
      const aw = Math.min(W * 0.8, ah * (wide ? 1.02 : 0.95));
      const cx = W / 2;
      const top = H - ah;
      const R = aw * 0.42;
      const arch = (k: number) => {
        const r = R * k;
        const cy = top + R + (1 - k) * 10 * u;
        g.beginPath();
        g.moveTo(cx - r * 0.86, H + 10);
        g.lineTo(cx - r * 0.86, cy + r * 0.5);
        g.arc(cx, cy, r, Math.PI * 0.835, Math.PI * 0.165);
        g.lineTo(cx + r * 0.86, H + 10);
        g.closePath();
      };
      const k = easeOut(t / 1.1);
      const light = g.createLinearGradient(0, top, 0, H);
      light.addColorStop(0, alpha(style.accent, 0.62 * k));
      light.addColorStop(0.65, alpha(style.second, 0.5 * k));
      light.addColorStop(1, alpha(style.background, 0.2 * k));
      arch(1);
      g.fillStyle = light;
      g.fill();
      for (const [q, w] of [[1, 7], [1.07, 2.5]]) {
        arch(q);
        g.strokeStyle = alpha(style.accent, k);
        g.lineWidth = w * u;
        g.stroke();
      }
      const w = R * 1.62;
      const y = top + R * 0.62;
      // Title and line stay inside the arch, above the bottom.
      const lines = wide ? 2 : 3;
      let f = fit(title, 128, 700, w, lines);
      const under = sub ? 80 * u + fit(sub, 46, 400, w * 0.96, 3).l.length * 46 * 1.4 * u + 40 * u : 70 * u;
      while (f.px > 34 && y + f.l.length * f.px * 1.3 * u + under > H) f = fit(title, f.px * 0.93, 700, w, lines);
      const h = block(title, y, f.px, 700, style.text_color, t - on(0.4), { x: cx - w / 2, w, lines, lead: 1.3, mid: true });
      ornament(y + h + 34 * u, t - on(0.5));
      if (sub) block(sub, y + h + 80 * u, 46, 400, style.text_color, t - on(0.8), { x: cx - w * 0.48, w: w * 0.96, lines: 3, mid: true, lead: 1.4 });
    } else if (T === "explain") {
      const half = wide ? (W - 2 * M) * 0.62 : W - 2 * M;
      const [px, py] = wide ? [rtl ? W * 0.2 : W * 0.8, H * 0.5] : [W / 2, H * 0.26];
      const pop = (d: number) => Math.max(0, liquid(t - d));
      const bob = (i: number) => Math.sin(clock * 1.6 + i * 2) * 12 * u;
      g.fillStyle = style.accent;
      g.beginPath();
      g.arc(px, py + bob(0), 170 * u * pop(0.1) * (1 + 0.05 * pulse), 0, 7);
      g.fill();
      g.fillStyle = style.second;
      const sq = 150 * u * pop(0.3);
      g.save();
      g.translate(px + 150 * u, py + 130 * u + bob(1));
      g.rotate(0.25 + Math.sin(clock) * 0.05);
      g.beginPath();
      g.roundRect(-sq / 2, -sq / 2, sq, sq, 26 * u);
      g.fill();
      g.restore();
      g.strokeStyle = "#e4576b";
      g.lineWidth = 22 * u;
      g.beginPath();
      g.arc(px - 165 * u, py - 130 * u + bob(2), 62 * u * pop(0.45), 0, 7);
      g.stroke();
      // A tick, drawn as with a pen.
      const k = easeInOut((t - on(0.6)) / 0.6);
      g.strokeStyle = "#ffffff";
      g.lineCap = g.lineJoin = "round";
      g.lineWidth = 30 * u;
      const pen: Array<[number, number]> = [[-78, 4], [-22, 60], [84, -58]];
      if (k > 0) {
        g.beginPath();
        g.moveTo(px + pen[0][0] * u, py + pen[0][1] * u + bob(0));
        for (const [i, from] of [[1, 0], [2, 0.36]] as const) {
          const q = clamp((k - from) / (i === 1 ? 0.36 : 0.64));
          if (q > 0) g.lineTo(px + (pen[i - 1][0] + (pen[i][0] - pen[i - 1][0]) * q) * u, py + (pen[i - 1][1] + (pen[i][1] - pen[i - 1][1]) * q) * u + bob(0));
        }
        g.stroke();
      }
      const f = fit(title, wide ? 112 : 98, 700, half, wide ? 4 : 5);
      const h = f.l.length * f.px * 1.22 * u;
      const y = wide ? (H - h - (sub ? 120 * u : 0)) / 2 : H * 0.48;
      const o = { x: wide && rtl ? W - M - half : M, w: half };
      block(title, y, f.px, 700, style.text_color, t - on(0.2), { ...o, lines: wide ? 4 : 5, lead: 1.22 });
      if (sub) block(sub, y + h + 30 * u, 46, 500, style.accent, t - on(0.6), { ...o, lines: 3 });
    } else if (T === "event") {
      const f = fit(title, wide ? 142 : 116, 700, W - 2 * M, wide ? 2 : 4);
      const h = f.l.length * f.px * 1.36 * u;
      const f2 = sub ? fit(sub, 54, 400, W - 2 * M, 4) : null;
      const total = h + (f2 ? 100 * u + f2.l.length * f2.px * 1.5 * u : 40 * u);
      const y = (H - total) / 2;
      block(title, y, f.px, 700, style.accent, t - on(0.2), { lines: wide ? 2 : 4, lead: 1.36, mid: true });
      ornament(y + h + 40 * u, t - on(0.4));
      if (sub) block(sub, y + h + 96 * u, 54, 400, style.text_color, t - on(0.7), { lines: 4, lead: 1.5, mid: true });
    } else {
      // The words alone, large, with a line that grows beside them.
      const f = fit(title, wide ? 168 : 128, 700, W - 2 * M - 60 * u, wide ? 3 : 5);
      const h = f.l.length * f.px * 1.14 * u, f2 = sub ? fit(sub, 50, 500, W - 2 * M - 60 * u, 3) : null, more = f2 ? 44 * u + f2.l.length * f2.px * 1.3 * u : 0;
      const y = (H - h - more) / 2, w = W - 2 * M - 60 * u, o = { x: rtl ? M : M + 60 * u, w }, grow = easeInOut(t / 0.9), tall = h + more;
      g.fillStyle = style.accent;
      g.beginPath();
      g.roundRect(rtl ? W - M - 14 * u : M, y + (tall * (1 - grow)) / 2, 14 * u, Math.max(1, tall * grow), 7 * u);
      g.fill();
      block(title, y, f.px, 700, style.text_color, t - on(0.25), { ...o, lines: wide ? 3 : 5, lead: 1.14 });
      if (sub) block(sub, y + h + 44 * u, 50, 500, soft, t - on(0.6), { ...o, lines: 3, lead: 1.3 });
    }
  };

  const figures = dataTemplate({ g, W, H, u, M, style, palette: PALETTES.data, font, fit, block, mix, alpha, beat, pulse: () => pulse, clock: () => clock });

  const paintMap = mapPainter({ g, W, H, u, M, world: spec.world, style, font, mix, alpha, clock: () => clock, pulse: () => pulse });
  /** The map fills the picture; the words are above and below what it shows. */
  const mapScene = (s: Scene, t: number) => {
    const inset = (T === "event" ? [66, 66, 66, 66] : T === "official" ? [0, 38, 0, 17] : T === "news" ? [0, 88, 0, 0] : [0, 0, 0, 0]).map((x) => x * u);
    // Where the heading ends is known before it is drawn: it lies over the map.
    const lines = s.title ? fit(s.title, T === "news" ? 96 : T === "social" ? 92 : T === "event" || T === "heritage" ? 78 : 70, 700, W - 2 * M, 2) : null;
    const top = Math.max(inset[1] + 40 * u, lines ? (T === "news" ? BAR + 50 * u : M) + lines.l.length * lines.px * 1.3 * u + (T === "event" || T === "heritage" || T === "official" || T === "data" ? 70 : 40) * u : M * 0.6);
    const under = s.text ? fit(s.text, 44, 500, W - 2 * M, 2) : null;
    const foot = Math.max(inset[3] + 40 * u, under ? under.l.length * under.px * 1.4 * u + B * 0.75 + 30 * u : B * 0.7) + (s.value ? 190 * u : 0);
    paintMap(s.map!, { x: M * 0.7, y: top, w: W - 1.4 * M, h: H - top - foot }, t, s.duration, inset);
    const shade = (y: number, h: number, up: boolean) => {
      const c = g.createLinearGradient(0, y, 0, y + h);
      c.addColorStop(up ? 0 : 1, alpha(style.background, 0.92));
      c.addColorStop(up ? 0.7 : 0.4, alpha(style.background, 0.8));
      c.addColorStop(up ? 1 : 0, alpha(style.background, 0));
      g.fillStyle = c;
      g.fillRect(inset[0], y, W - inset[0] - inset[2], h);
    };
    if (s.title) shade(inset[1], top - inset[1], true), heading(s, t);
    if (under || s.value) shade(H - foot, foot - inset[3], false);
    if (s.value) {
      // The figure of this country, large.
      const f = fit(s.value, 150, 700, W - 2 * M, 1, 60);
      block(s.value, H - foot + 20 * u, f.px, 700, style.text_color, t - on(1.2), { lines: 1 });
    }
    if (under) {
      block(s.text!, H - foot + (s.value ? 215 : 30) * u, 44, 500, style.text_color, t - on(0.6), { lines: 2, lead: 1.4 });
    }
  };

  const bars = (s: Scene, t: number, y0: number) => {
    const data = (s.data ?? []).slice(0, wide ? 10 : 12);
    const top = Math.max(...data.map((d) => Math.abs(d.value)), 1e-9);
    const rtl = data.some((d) => arabic(d.label));
    const rowH = Math.min(124 * u, (H - y0 - B) / data.length);
    y0 += (H - y0 - B - rowH * data.length) / 2;
    const px = Math.min(36, (rowH / u) * 0.4);
    font(px, 600);
    const nameW = Math.min(W * 0.3, Math.max(...data.map((d) => g.measureText(d.label).width)) + 24 * u);
    const valW = Math.max(...data.map((d) => g.measureText(nice(d.value)).width)) + 28 * u;
    const full = W - 2 * M - nameW - valW;
    data.forEach((d, i) => {
      const y = y0 + rowH * i;
      const h = Math.min(rowH * 0.52, 46 * u);
      const my = y + rowH / 2;
      const age = t - on(0.35) - (i * BEAT) / 6;
      const k = Math.max(0, liquid(age));
      const w = Math.max(0, (Math.abs(d.value) / top) * full * k);
      const x = rtl ? W - M - nameW : M + nameW;
      const dir = rtl ? -1 : 1;
      font(px, 600);
      g.globalAlpha = easeOut((t - i * 0.07) / 0.5);
      g.fillStyle = style.text_color;
      g.textBaseline = "middle";
      g.direction = arabic(d.label) ? "rtl" : "ltr";
      g.textAlign = rtl ? "right" : "left";
      g.fillText(d.label, rtl ? W - M : M, my, nameW - 12 * u);
      g.globalAlpha = 1;
      // The end of the bar moves like the edge of a liquid.
      const wave = Math.exp(-3 * Math.max(0, age)) * h * 0.35 * Math.sin(age * 16);
      g.fillStyle = i === 0 || s.chart === "same" ? style.accent : mix(style.accent, style.background, 0.42);
      g.beginPath();
      g.moveTo(x, my - h / 2);
      g.lineTo(x + dir * Math.max(0, w - h * 0.3), my - h / 2);
      g.bezierCurveTo(x + dir * (w + wave), my - h / 2, x + dir * (w - wave), my + h / 2, x + dir * Math.max(0, w - h * 0.3), my + h / 2);
      g.lineTo(x, my + h / 2);
      g.fill();
      font(px, 700);
      g.globalAlpha = easeOut((age - 0.1) / 0.4);
      g.fillStyle = style.text_color;
      g.direction = "ltr";
      g.textAlign = rtl ? "right" : "left";
      g.fillText(nice(d.value * clamp(age / 0.9 > 1 ? 1 : easeOut(age / 0.9))), x + dir * (w + 16 * u), my);
      g.globalAlpha = 1;
    });
  };

  const line = (s: Scene, t: number, y0: number) => {
    const data = s.data ?? [];
    const lo = Math.min(0, ...data.map((d) => d.value));
    const hi = Math.max(...data.map((d) => d.value), lo + 1e-9);
    const [x0, x1, yb, yt] = [M, W - M, H - B - 56 * u, y0 + 60 * u];
    const X = (i: number) => (data.length < 2 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (data.length - 1));
    const Y = (v: number, i: number) => yb - ((v - lo) / (hi - lo)) * (yb - yt) * Math.max(0, liquid(t - on(0.3) - i * 0.045));
    g.strokeStyle = track;
    g.lineWidth = 2 * u;
    for (let k = 0; k <= 3; k++) {
      const y = yb - ((yb - yt) * k) / 3;
      g.beginPath();
      g.moveTo(x0, y);
      g.lineTo(x1, y);
      g.stroke();
    }
    const pts = data.map((d, i) => [X(i), Y(d.value, i)]);
    const path = () => {
      g.beginPath();
      pts.forEach(([x, y], i) => {
        if (!i) return g.moveTo(x, y);
        const [px, py] = pts[i - 1];
        g.bezierCurveTo((px + x) / 2, py, (px + x) / 2, y, x, y);
      });
    };
    path();
    g.lineTo(X(data.length - 1), yb);
    g.lineTo(X(0), yb);
    g.closePath();
    const grad = g.createLinearGradient(0, yt, 0, yb);
    grad.addColorStop(0, `${style.accent}55`);
    grad.addColorStop(1, `${style.accent}05`);
    g.fillStyle = grad;
    g.fill();
    path();
    g.strokeStyle = style.accent;
    g.lineWidth = 7 * u;
    g.lineCap = g.lineJoin = "round";
    g.stroke();
    const every = Math.ceil(data.length / (wide ? 9 : 5));
    const best = data.reduce((b, d, i) => (d.value > data[b].value ? i : b), 0);
    data.forEach((d, i) => {
      g.textBaseline = "alphabetic";
      g.textAlign = data.length > 1 && i === 0 ? "left" : data.length > 1 && i === data.length - 1 ? "right" : "center";
      if (i % every === 0 || i === data.length - 1) {
        font(28, 500);
        g.fillStyle = soft;
        g.fillText(d.label, X(i), H - B);
      }
      if (i === best || i === data.length - 1) {
        g.fillStyle = style.background;
        g.strokeStyle = style.accent;
        g.lineWidth = 6 * u;
        g.beginPath();
        g.arc(pts[i][0], pts[i][1], 11 * u, 0, 7);
        g.fill();
        g.stroke();
        g.globalAlpha = easeOut((t - on(1)) / 0.5);
        font(36, 700);
        g.fillStyle = style.text_color;
        g.fillText(nice(d.value), pts[i][0], pts[i][1] - 26 * u);
        g.globalAlpha = 1;
      }
    });
  };

  const donut = (s: Scene, t: number, y0: number) => {
    const all = (s.data ?? []).filter((d) => d.value > 0).sort((a, b) => b.value - a.value);
    const parts = all.length > 6 ? [...all.slice(0, 5), { label: arabic(all[0].label) ? "أخرى" : "Other", value: all.slice(5).reduce((x, d) => x + d.value, 0) }] : all;
    const total = parts.reduce((x, d) => x + d.value, 0) || 1;
    const area = H - y0 - B;
    const R = Math.min(area * (wide ? 0.42 : 0.24), W * 0.3);
    const cx = wide ? W * 0.3 : W / 2;
    const cy = wide ? y0 + area / 2 : y0 + R * 1.2;
    const lw = R * 0.24;
    const sweep = Math.max(0.0001, liquid(t - on(0.25))) * Math.PI * 2;
    let a = -Math.PI / 2;
    g.lineCap = "round";
    parts.forEach((d, i) => {
      const len = (d.value / total) * sweep;
      const cap = lw / 2 / R + 0.012;
      g.strokeStyle = i < 5 || all.length <= 6 ? (i === 0 ? style.accent : (PALETTES[T] ?? PALETTES.nabih)[i]) : "#a8998a";
      g.lineWidth = lw;
      g.lineCap = len > cap * 2 ? "round" : "butt";
      g.beginPath();
      if (len > cap * 2) g.arc(cx, cy, R, a + cap, a + len - cap);
      else g.arc(cx, cy, R, a + 0.006, a + Math.max(0.008, len - 0.006));
      g.stroke();
      a += len;
    });
    const rtl = parts.some((d) => arabic(d.label));
    const lx = wide ? W * 0.55 : M;
    const lw2 = W - M - lx;
    const top = wide ? cy - (parts.length * 74 * u) / 2 : cy + R * 1.35;
    const row = wide ? 74 * u : Math.min(74 * u, (H - B - top) / parts.length);
    parts.forEach((d, i) => {
      const y = top + row * (i + 0.5);
      g.globalAlpha = easeOut((t - on(0.5) - i * 0.1) / 0.5);
      g.fillStyle = i < 5 || all.length <= 6 ? (i === 0 ? style.accent : (PALETTES[T] ?? PALETTES.nabih)[i]) : "#a8998a";
      g.beginPath();
      g.roundRect(rtl ? lx + lw2 - 24 * u : lx, y - 12 * u, 24 * u, 24 * u, 7 * u);
      g.fill();
      g.textBaseline = "middle";
      g.fillStyle = style.text_color;
      font(34, 500);
      g.direction = rtl ? "rtl" : "ltr";
      g.textAlign = rtl ? "right" : "left";
      g.fillText(d.label, rtl ? lx + lw2 - 42 * u : lx + 42 * u, y, lw2 * 0.6);
      font(34, 700);
      g.direction = "ltr";
      g.textAlign = rtl ? "left" : "right";
      g.fillText(`${((100 * d.value) / total).toFixed(1)}%`, rtl ? lx : lx + lw2, y);
      g.globalAlpha = 1;
    });
  };

  const draw = (s: Scene, t: number) => {
    g.fillStyle = style.background;
    g.fillRect(0, 0, W, H);
    backdrop();
    if (T === "news") {
      if (s.type === "title") return cover(s, t);
      if (s.type === "bullets") return others(s, t);
      if ((s.type === "image" && s.photo) || s.type === "text") return story(s, t);
      masthead(s, ink, style.accent);
    }
    if (s.type === "map" && s.map) {
      mapScene(s, t);
    } else if (s.type === "title") {
      titleScene(s, t);
    } else if (s.type === "number") {
      const y = heading(s, t);
      const { raw, shown } = counted(String(s.value ?? ""), easeOut((t - on(0.2)) / 1.3));
      if (T === "data") return figures.number(String(s.value ?? ""), shown, /%\s*$/.test(String(s.value ?? "")) && raw >= 0 && raw <= 100 ? raw : null, s.text ?? "", t, y);
      const f = fit(String(s.value ?? "") + " ", 330, 700, W - 2 * M, 1, 60);
      font(f.px, 700);
      // "19,8 مليون": the figure is on the right, the word after it.
      g.direction = arabic(shown) ? "rtl" : "ltr";
      g.textAlign = centred ? "center" : arabic(`${s.title ?? ""}${s.text ?? ""}`) ? "right" : "left";
      g.textBaseline = "middle";
      g.fillStyle = style.accent;
      g.globalAlpha = easeOut(t / 0.4);
      g.fillText(shown, centred ? W / 2 : g.textAlign === "right" ? W - M : M, y + (H - y - B) * 0.4);
      g.globalAlpha = 1;
      if (s.text) block(s.text, y + (H - y - B) * 0.4 + f.px * u * 0.62, 50, 500, style.text_color, t - on(0.5), { lines: 3 });
    } else if (s.type === "bullets") {
      let y = heading(s, t) + 16 * u;
      if (T === "data") return figures.bullets(s.items ?? [], t, y - 16 * u);
      const items = (s.items ?? []).slice(0, 8);
      const room = W - 2 * M - (T === "explain" ? 92 : 54) * u;
      const height = (px: number) => items.reduce((n, it) => { const f = fit(it, px, T === "social" ? 700 : 500, room, 3); return n + f.l.length * f.px * 1.28 * u + px * 0.55 * u; }, -px * 0.55 * u);
      // As large as the picture allows, then in the middle of what is left.
      let px = 72;
      while (px > 28 && height(px) > (H - B - y) * 0.86) px *= 0.94;
      y += Math.max(0, (H - B - y - height(px)) * 0.4);
      // One side for the whole list, even with a line in another language.
      const rtl = items.filter(arabic).length * 2 >= items.length;
      items.forEach((it, i) => {
        const at = t - beat(1 + i / 2);
        const k = Math.max(0, liquid(at));
        const [bx, by] = [rtl ? W - M - 12 * u : M + 12 * u, y + px * u * 0.62];
        const gap = T === "explain" ? 92 : 54;
        g.fillStyle = style.accent;
        g.beginPath();
        if (T === "explain") {
          // The steps are numbered.
          const cx = bx + (rtl ? -18 : 18) * u;
          g.arc(cx, by, 32 * u * k, 0, 7);
          g.fill();
          font(36 * Math.min(1, k), 700);
          g.fillStyle = "#ffffff";
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.direction = "ltr";
          g.fillText(String(i + 1), cx, by + 3 * u);
        } else {
          if (T === "official" || T === "event" || T === "heritage") star(bx, by, 17 * u * k, t * 0.3);
          else g.arc(bx, by, (T === "social" ? 16 : 12) * u * k, 0, 7);
          g.fill();
        }
        y += block(it, y, px, T === "social" ? 700 : 500, style.text_color, at, { x: rtl ? M : M + gap * u, w: W - 2 * M - gap * u, lines: 3, right: rtl, mid: false }) + px * 0.55 * u;
      });
    } else if (s.type === "image" && s.image && s.photo && (T === "social" || T === "heritage")) {
      // The photograph fills the picture, the words are on its lower part.
      const im = images.get(s.image)!;
      const z = Math.max(W / im.naturalWidth, H / im.naturalHeight) * (1.02 + 0.09 * easeInOut(t / s.duration) + 0.012 * pulse);
      const [w, h] = [im.naturalWidth * z, im.naturalHeight * z];
      g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
      if (s.title || s.text) {
        const dark = mix(style.background, "#000000", 0.4);
        const shade = g.createLinearGradient(0, H * 0.35, 0, H);
        shade.addColorStop(0, alpha(dark, 0));
        shade.addColorStop(0.62, alpha(dark, 0.82));
        shade.addColorStop(1, alpha(dark, 0.96));
        g.fillStyle = shade;
        g.fillRect(0, H * 0.35, W, H * 0.65);
        const [tl, xl] = wide ? [2, 3] : [5, 7];
        const f = s.title ? fit(s.title, 84, 700, W - 2 * M, tl) : null;
        const f2 = s.text ? fit(s.text, 44, 500, W - 2 * M, xl) : null;
        const th = f ? f.l.length * f.px * 1.26 * u + 16 * u : 0;
        const y = H - B * 0.8 - th - (f2 ? f2.l.length * f2.px * 1.4 * u : 0);
        if (s.title) block(s.title, y, 84, 700, T === "heritage" ? "#fff6e6" : style.text_color, t - on(0.2), { lines: tl, lead: 1.26 });
        if (s.kicker) plate(s.kicker, y - 74 * u, t, arabic(s.title || s.text || s.kicker));
        if (s.text) block(s.text, y + th, 44, 500, style.accent, t - on(0.5), { lines: xl, lead: 1.4 });
      }
    } else if (s.type === "image" && s.image) {
      const im = images.get(s.image)!;
      // A tall picture on a wide screen: the words go beside it, so that it can use the whole height.
      const beside = wide && im.naturalHeight > im.naturalWidth && Boolean(s.title || s.text);
      const rtl = arabic(`${s.title ?? ""}${s.text ?? ""}`);
      const half = (W - 2 * M) * 0.46;
      const y = beside ? M * 0.6 : heading(s, t);
      if (beside) {
        const o = { x: rtl ? W - M - half : M, w: half };
        const h = s.title ? block(s.title, H * 0.36, 78, 700, style.text_color, t, { ...o, lines: 3 }) : 0;
        if (s.text) block(s.text, H * 0.36 + h + 24 * u, 44, 500, soft, t - on(0.3), { ...o, lines: 5, lead: 1.45 });
      }
      const foot = beside ? -0.4 * M : s.text ? 110 * u : 0;
      const box = { x: beside && !rtl ? M + half + 60 * u : M, y, w: beside ? W - 2 * M - half - 60 * u : W - 2 * M, h: H - y - B - foot };
      const k = Math.min(box.w / im.naturalWidth, box.h / im.naturalHeight);
      const w = im.naturalWidth * k;
      const h = im.naturalHeight * k;
      const x = box.x + (box.w - w) / 2;
      const yy = box.y + (box.h - h) / 2;
      const picture = () => {
      g.save();
      g.globalAlpha = easeOut(t / 0.6);
      g.beginPath();
      g.roundRect(x, yy, w, h, (T === "data" && s.photo ? 4 : 26) * u);
      g.clip();
      // Slow approach.
      const z = 1 + 0.05 * easeInOut(t / s.duration);
      g.drawImage(im, x - (w * (z - 1)) / 2, yy - (h * (z - 1)) / 2, w * z, h * z);
      g.restore();
      };
      if (T === "data") figures.print(x, yy, w, h, Boolean(s.photo), t, picture);
      else picture();
      if (s.text && !beside) block(s.text, T === "data" ? yy + h + (s.photo ? 66 : 40) * u : H - B - 66 * u, 40, T === "data" ? 600 : 500, style.text_color, t - on(0.5), { lines: 2, mid: T === "data" || undefined });
    } else if (s.type === "chart") {
      let y = heading(s, t) + 10 * u;
      // Its message, under the heading.
      if (s.text && T !== "data") y += block(s.text, y, 46, 600, style.accent, t - on(0.5), { lines: 2, lead: 1.35 }) + 14 * u;
      if (T === "data") figures.note(s.text, t);
      if (T === "data") return (s.chart === "pie" ? figures.pie : s.chart === "line" || s.chart === "area" ? figures.line : figures.bars)(s.data ?? [], t, y - 10 * u);
      if (s.chart === "pie") donut(s, t, y);
      else if (s.chart === "line" || s.chart === "area") line(s, t, y);
      else bars(s, t, y);
    } else {
      const y = heading(s, t);
      if (T === "data") return figures.text(s.text ?? "", Boolean(s.title), t, y);
      const weight = T === "social" ? 700 : 500;
      const f = fit(s.text ?? "", T === "social" ? 100 : 84, weight, W - 2 * M, wide ? 6 : 9);
      const h = f.l.length * f.px * 1.42 * u;
      block(s.text ?? "", s.title ? y + Math.max(20 * u, (H - B - y - h) * 0.4) : Math.max(M, (H - h) / 2), f.px, weight, style.text_color, t - on(0.2), { lines: wide ? 6 : 9, lead: 1.42 });
    }
    overlay(s);
  };

  /** Stepped sheet: `p` goes 0 → 1 while it covers the picture, 1 → 2 while it leaves. */
  const sheet = (p: number) => {
    const rows = LEAD.length;
    const inn = p <= 1;
    const q = inn ? easeInOut(p) : easeInOut(p - 1);
    if (T === "event" || T === "heritage") {
      g.fillStyle = alpha(mix(style.background, "#000000", 0.45), inn ? q : 1 - q);
      return void g.fillRect(0, 0, W, H);
    }
    if (T === "official") {
      const [y, h] = inn ? [H * (1 - q), H * q] : [0, H * (1 - q)];
      g.fillStyle = style.accent;
      g.fillRect(0, y, W, h);
      g.fillStyle = style.second;
      return void g.fillRect(0, inn ? y - 14 * u : h, W, h > 0 ? 14 * u : 0);
    }
    if (T === "news") {
      // A page is turned, in the direction of reading.
      const band = 120 * u;
      const reach = (W + band) * q;
      const from = inn ? reach - band : W;
      const start = inn ? 0 : reach;
      const strip = (a: number, b: number, c: string) => {
        if (b <= a) return;
        g.fillStyle = c;
        g.fillRect(rtlPage ? a : W - b, 0, b - a, H);
      };
      strip(start, Math.max(start, inn ? from : W), style.accent);
      return strip(inn ? Math.max(0, reach - band) : Math.max(0, reach - band), Math.min(W, reach), deep);
    }
    if (T === "social") {
      const R = Math.hypot(W, H) * 0.52 * q;
      g.fillStyle = style.accent;
      g.beginPath();
      if (!inn) g.rect(0, 0, W, H);
      g.arc(W / 2, H / 2, R, 0, Math.PI * 2, !inn);
      return void g.fill("evenodd");
    }
    if (T === "explain") {
      const x = inn ? W * (1 - q) : -W * q;
      const shade = g.createLinearGradient(x - 40 * u, 0, x, 0);
      shade.addColorStop(0, "#00000000");
      shade.addColorStop(1, "#00000033");
      g.fillStyle = shade;
      g.fillRect(x - 40 * u, 0, 40 * u, H);
      g.fillStyle = style.accent;
      return void g.fillRect(x, 0, W, H);
    }
    g.fillStyle = mix(style.background, "#ffffff", 0.42);
    LEAD.forEach((d, i) => {
      const k = p <= 1 ? easeInOut(p * 1.5 - d * 0.5) : 1 - easeInOut((p - 1) * 1.5 - d * 0.5);
      const w = Math.ceil(W * k);
      if (w > 0) g.fillRect(p <= 1 ? W - w : 0, Math.floor((H * i) / rows), w, Math.ceil(H / rows) + 1);
    });
  };

  const scene = (i: number, t: number) => {
    begins = i ? EARLY : 0;
    pulse = strength(clock);
    draw(spec.scenes[i], t - begins);
  };
  /** The picture at `t` seconds of scene `i`, with the change of scene that begins or ends then. */
  const picture = (i: number, t: number) => {
    const left = spec.scenes[i].duration - t;
    const [out, into] = [i < spec.scenes.length - 1 && left < WIPE / 2, i > 0 && t < WIPE / 2];
    if (T === "data" && (out || into)) return void slide(out ? i : i - 1, out ? 0.5 - left / WIPE : 0.5 + t / WIPE);
    scene(i, t);
    if (out) sheet(1 - left / (WIPE / 2));
    if (into) sheet(1 + t / (WIPE / 2));
  };
  /** Figures: the page steps back, moves away and the next one takes its place, as when slides are turned. */
  const copies = [0, 1].map(() => Object.assign(document.createElement("canvas"), T === "data" ? { width: W, height: H } : { width: 1, height: 1 }));
  const slide = (i: number, p: number) => {
    const d = spec.scenes[i].duration;
    for (const [n, t] of [[0, d - WIPE / 2 + p * WIPE], [1, Math.max(0, (p - 0.5) * WIPE)]] as const) {
      scene(i + n, t);
      copies[n].getContext("2d")!.drawImage(canvas, 0, 0);
    }
    const dir = arabic(spec.scenes.map((s) => s.title ?? "").join("")) ? -1 : 1;
    const z = 1 - 0.16 * Math.sin(Math.PI * clamp(p));
    const x = easeInOut(p) * (W * z + 60 * u) * dir;
    g.fillStyle = mix(style.accent, "#000000", 0.12);
    g.fillRect(0, 0, W, H);
    copies.forEach((c, n) => {
      g.save();
      g.translate(W / 2 - x + n * (W * z + 60 * u) * dir, H / 2);
      g.scale(z, z);
      g.shadowColor = "#00000055";
      g.shadowBlur = 60 * u;
      g.beginPath();
      g.roundRect(-W / 2, -H / 2, W, H, 46 * u * Math.min(1, (1 - z) * 12));
      g.fill();
      g.shadowColor = "transparent";
      g.clip();
      g.drawImage(c, -W / 2, -H / 2);
      g.restore();
    });
  };

  if (spec.stills) {
    // Pictures only (tests, previews): one moment of each scene.
    seconds = spec.scenes.reduce((n, s) => n + s.duration, 0);
    const shots: string[] = [];
    for (const at of spec.stills) {
      let [i, t] = [0, at];
      while (i < spec.scenes.length - 1 && t >= spec.scenes[i].duration) t -= spec.scenes[i++].duration;
      clock = at;
      picture(i, t);
      shots.push(canvas.toDataURL("image/jpeg", 0.85));
    }
    return { data: JSON.stringify(shots), ext: "json", seconds, codec: "" };
  }
  /** A long video is drawn in parts, joined after: [first scene, the one after the last]. The sound is put then. */
  const [from, to] = spec.part ?? [0, spec.scenes.length];
  const codec = await getFirstEncodableVideoCodec(["avc", "vp9", "vp8"], { width: W, height: H });
  if (!codec) throw new Error("this computer has no video encoder");
  // The music is AAC, which WebM does not take.
  const mp4 = codec === "avc" || Boolean(spec.music || spec.part);
  const target = new BufferTarget();
  const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target });
  const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: fps });
  const sound = spec.music && !spec.part ? new EncodedAudioPacketSource("aac") : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();
  let frame = 0;
  seconds = spec.scenes.reduce((n, s) => n + s.duration, 0);
  for (const s of spec.scenes.slice(0, from)) frame += Math.round(s.duration * fps);
  const start = frame;
  for (let i = from; i < to; i++) {
    const s = spec.scenes[i];
    const n = Math.round(s.duration * fps);
    for (let f = 0; f < n; f++, frame++) {
      const t = f / fps;
      clock = frame / fps;
      picture(i, t);
      await source.add((frame - start) / fps, 1 / fps);
    }
  }
  if (sound) await play(sound, spec.music!, frame / fps);
  await output.finalize();
  const bytes = new Uint8Array(target.buffer!);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { data: btoa(bin), ext: mp4 ? "mp4" : "webm", seconds: (frame - start) / fps, codec };
}

(window as any).renderVideo = render;
