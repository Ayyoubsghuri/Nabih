/** Videos made on this computer: titles, texts, figures, charts and pictures, animated and joined. */
import fs from "fs";
import os from "os";
import path from "path";
import { showFigures } from "./videoFigures.ts";
import { joinVideo, narrate, subtitles, wavOf } from "./audio.ts";
import { isMine } from "./ownFiles.ts";
import { dropDir, DATA_DIR, FOLDER_STATE, OUT, fileUrl, rel, safeName, workPath } from "./config.ts";
import { cssColor } from "./colors.ts";
import { runInPage, svgToPng } from "./render.ts";
import { findImage } from "./files.ts";
import { chartNumber } from "./tools.ts";

import { langOf, mapData, mapScene, mapTime } from "./videoMap.ts";
import { TEMPLATE_NAMES, VIDEO_TEMPLATES, chooseTemplate } from "./videoTemplates.ts";

export const SCENE_TYPES = ["title", "text", "bullets", "number", "chart", "map", "image"];
const SIZES: Record<string, [number, number]> = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] };
const MAX_SECONDS = 15 * 60;
const MAX_SCENES = 120;
/** A longer video is drawn in parts of about this many seconds: all of it at once does not fit in the memory. */
const PART = 60;

interface VideoArgs {
  template?: string;
  filename?: string;
  format?: string;
  scenes?: any[];
  style?: Record<string, unknown>;
  /** false = a silent video. */
  music?: boolean;
  /** Who says the text `say` of the scenes: a voice of Pocket TTS, "windows", "none"; empty = the one of the language. */
  voice?: string;
}
export interface VideoResult {
  text: string;
  file?: string;
  web?: { url: string; path: string; kind: string };
}

const specFile = (out: string) => path.join(FOLDER_STATE, "videos", `${path.parse(out).name}.json`);
/** Photos of the news videos. */
const PHOTOS = path.join(FOLDER_STATE, "video-photos");
const words = (s: unknown) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? String((x as any).text ?? (x as any).label ?? "") : String(x))) : typeof v === "string" ? v.split(/\n+/) : []).map((x) => x.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);

/** Half a bar of the music: the scenes change there. */
const HALF = 4 / 3;
/** The scenes end on the music: each change goes to the nearest half bar, so the whole keeps its length. */
export function onTheBeat(durations: number[]): number[] {
  let [asked, at] = [0, 0];
  return durations.map((d) => {
    asked += d;
    // Never less than two half bars, nor less than was needed to read by more than half a second.
    const n = Math.max(2, Math.round((asked - at * HALF) / HALF), Math.ceil((d - 0.6) / HALF));
    at += n;
    return n * HALF;
  });
}
/** The music of the videos (data/sound): bars of the loop before its ending, which takes the last 4 to 5.3 seconds. */
function musicFor(seconds: number) {
  const dir = path.join(DATA_DIR, "sound");
  const m = JSON.parse(fs.readFileSync(path.join(dir, "theme.json"), "utf-8"));
  return { ...m, bars: Math.max(0, Math.ceil((Math.round(seconds / HALF) - 4) / 2)), data: fs.readFileSync(path.join(dir, "theme.aac")).toString("base64") };
}

/** The same music as a sound file, for a video drawn in parts (viewer/video.ts lays it in the same way). */
function musicFile(m: ReturnType<typeof musicFor>, seconds: number): Buffer {
  const b = Buffer.from(m.data, "base64"), packets: Buffer[] = [];
  for (let i = 0; i + 7 < b.length; ) {
    const n = ((b[i + 3] & 3) << 11) | (b[i + 4] << 3) | (b[i + 5] >> 5);
    packets.push(b.subarray(i, i + n));
    i += n;
  }
  const loop = packets.slice(0, m.loop), end = packets.slice(m.loop), n = m.bars * 125, first = m.loop - (n % m.loop);
  const all = n ? [...Array.from({ length: n - m.join }, (_, i) => loop[(first + i) % m.loop]), ...end] : end.slice(m.join);
  return Buffer.concat(all.slice(0, Math.ceil((seconds * 48000) / 1024)));
}

/** Chart values: [{label, value}], {"name": value} or [["name", value]]. */
export function chartPoints(v: any): Array<{ label: string; value: number }> {
  const n = (x: unknown) => {
    const v = x === undefined || x === null ? "" : chartNumber(x);
    return typeof v === "number" ? v : NaN;
  };
  const rows = Array.isArray(v)
    ? v.map((r: any) => {
        if (Array.isArray(r)) return { label: String(r[0]), value: n(r[1]) };
        const keys = Object.keys(r ?? {});
        const lk = keys.find((k) => /^(label|name|x|service|category)$/i.test(k)) ?? keys.find((k) => !Number.isFinite(n(r[k]))) ?? keys[0];
        const vk = keys.find((k) => /^(value|y|count|total)$/i.test(k)) ?? keys.find((k) => k !== lk && Number.isFinite(n(r[k])));
        return { label: String(r?.[lk] ?? ""), value: vk ? n(r[vk]) : NaN };
      })
    : v && typeof v === "object"
      ? Object.entries(v).map(([label, x]) => ({ label, value: n(x) }))
      : [];
  return rows.filter((r) => r.label && Number.isFinite(r.value));
}

function kindOf(s: any): string {
  const t = String(s.type ?? "").toLowerCase();
  const placed = Boolean(s.places || s.countries || s.layer || s.area || s.points || s.cities);
  if (t === "map" && s.image && !placed) return "image";
  if (SCENE_TYPES.includes(t)) return t;
  if (placed || (/map|route|trip|journey|carte|خريطة/.test(t) && !s.image)) return "map";
  if (s.image || /image|photo|picture/.test(t)) return "image";
  if (s.data || /chart|graph|bar|line|pie/.test(t)) return "chart";
  if (s.items || /list|bullet/.test(t)) return "bullets";
  if (s.value !== undefined || /stat|figure|kpi/.test(t)) return "number";
  return /intro|outro|end/.test(t) ? "title" : "text";
}

/** Fonts shipped with Nabih (data/fonts, SIL Open Font License): the same look on every computer, offline. */
const FONTS: Record<string, RegExp> = {
  condensed: /condensed|ضيق/i,
  alexandria: /alexandria/i,
  cairo: /cairo|القاهرة/i,
  "ibm-plex-sans-arabic": /plex/i,
  tajawal: /tajawal|تجوال/i,
  amiri: /amiri|أميري|naskh|نسخ/i,
};
/** The @font-face rules and the font list of the canvas, for the font asked (Nabih's own comes next). */
function fontsFor(asked: string, also?: string): { css: string; family: string } {
  const dir = path.join(DATA_DIR, "fonts");
  const own = Object.keys(FONTS).find((k) => FONTS[k].test(asked));
  const css: string[] = [];
  const names = [...new Set([own ?? "alexandria", "alexandria", ...(also ? [also] : [])])].flatMap((k) =>
    ["latin", "arabic"].map((script) => {
      for (const f of fs.readdirSync(dir).filter((x) => x.startsWith(`${k}-${script}-`) && x.endsWith(".woff2"))) {
        const w = f.match(/-(var|\d+)\.woff2$/)![1];
        css.push(`@font-face{font-family:"nabih-${k}-${script}";font-weight:${w === "var" ? "100 900" : w};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(dir, f)).toString("base64")}) format("woff2")}`);
      }
      return `"nabih-${k}-${script}"`;
    })
  );
  return { css: css.join("\n"), family: [...(asked && !own ? [`"${asked}"`] : []), ...names.filter((n) => !also || own === also || !n.includes(`nabih-${also}-`))].join(", ") };
}

/** The words said begin a little after the picture. */
const BEFORE = 0.6;
/** `spoken`: the seconds that what is said in each scene lasts (0 = nothing is said). */
async function build(a: VideoArgs, spoken: number[] = []) {
  const problems: string[] = [];
  const scenes: any[] = [];
  const given = (Array.isArray(a.scenes) ? a.scenes : []).filter((s) => s && typeof s === "object").slice(0, MAX_SCENES);
  const lang = langOf(given.map((s) => `${s.title ?? ""} ${s.text ?? ""} ${list(s.countries).join(" ")}`).join(" "));
  for (const [i, s] of given.entries()) {
    const type = kindOf(s);
    const where = `scene ${i + 1} (${type})`;
    const o: any = { type, ...(spoken[i] ? { said: i } : {}), title: String(s.title ?? "").trim(), text: String(s.text ?? s.subtitle ?? s.caption ?? "").trim() };
    // News: the subject above the headline, the paper and the date below.
    for (const k of ["kicker", "foot"]) if (s[k]) o[k] = String(s[k]).slice(0, 90);
    // Photos of the first and last pictures of the news.
    if (type === "title" && Array.isArray(s.gallery)) o.gallery = s.gallery.slice(0, 3).map((x: unknown) => /^news:([\w-]+)$/.exec(String(x))?.[1]).filter((x?: string) => x && fs.existsSync(path.join(PHOTOS, x))).map((x: string) => fs.readFileSync(path.join(PHOTOS, x), "utf-8"));
    let need = 3.5;
    if (type === "title" && !o.title) [o.title, o.text] = [o.text, ""];
    if (type === "text") {
      if (!o.text) [o.text, o.title] = [o.title, ""];
      need = 2.2 + words(`${o.title} ${o.text}`) / 2.6;
    }
    if (type === "bullets") {
      o.items = list(s.items ?? s.text);
      if (s.items) o.text = "";
      if (o.items.length > 8) problems.push(`${where}: only the first 8 of ${o.items.length} lines are shown`);
      need = 2 + o.items.length * 0.4 + words(o.items.slice(0, 8).join(" ")) / 2.6;
    }
    if (type === "number") {
      o.value = String(s.value ?? "").trim();
      need = 4;
    }
    if (type === "chart") {
      o.data = chartPoints(s.data ?? s.values);
      o.chart = String(s.chart ?? s.chartType ?? s.kind ?? "bar").toLowerCase();
      if (!o.data.length) {
        problems.push(`${where}: no usable data ([{label, value}]), left out`);
        continue;
      }
      if (o.data.length > 10 && !/line|area|pie/.test(o.chart)) problems.push(`${where}: the bars show the first ${a.format === "9:16" ? 12 : 10} of ${o.data.length} values`);
      need = 5.5;
    }
    if (type === "map") {
      const map = await mapScene(s, where, lang, problems, chartPoints);
      if (!map) {
        problems.push(`${where}: nothing to show on the map (give places, countries, data or layer), left out`);
        continue;
      }
      o.map = map;
      if (s.figure) o.value = String(s.figure).slice(0, 40);
      need = mapTime(map);
    }
    const news = type === "image" ? /^news:([\w-]+)$/.exec(String(s.image ?? ""))?.[1] : undefined;
    if (news) {
      need = 5;
      o.photo = true;
      if (fs.existsSync(path.join(PHOTOS, news))) o.image = fs.readFileSync(path.join(PHOTOS, news), "utf-8");
      else o.type = "text";
    } else if (type === "image") {
      let found: ReturnType<typeof findImage> = null;
      try {
        found = findImage(String(s.image ?? s.path ?? s.src ?? ""));
      } catch { /* outside the work folder */ }
      if (!found) {
        problems.push(`${where}: image not found (${s.image ?? s.path ?? "no image given"}), left out`);
        continue;
      }
      if (found.note) problems.push(`${where}: ${found.note}`);
      const buf = fs.readFileSync(found.path);
      const ext = path.extname(found.path).toLowerCase().slice(1);
      if (ext === "svg") {
        const r = await svgToPng(buf.toString("utf-8"));
        if (!r) throw new Error("videos need the Nabih desktop app");
        o.image = `data:image/png;base64,${r.png.toString("base64")}`;
      } else o.image = `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${buf.toString("base64")}`;
      o.photo = /^(jpe?g|webp|avif)$/.test(ext);
      need = 5;
    }
    if (type !== "image" && type !== "chart" && type !== "map" && ![o.title, o.text, o.value, ...(o.items ?? [])].some(Boolean)) {
      problems.push(`${where}: empty, left out`);
      continue;
    }
    const d = Number(s.duration);
    o.duration = Math.min(30, Math.max(1.5, Number.isFinite(d) && d > 0 ? d : type === "map" ? need : Math.min(14, spoken[i] ? Math.min(need, 5) : need)));
    // The picture stays until the end of what is said.
    if (spoken[i]) o.duration = Math.max(o.duration, spoken[i] + BEFORE + 0.9);
    scenes.push(o);
  }
  const total = scenes.reduce((n, s) => n + s.duration, 0);
  if (total > MAX_SECONDS && spoken.some(Boolean)) problems.push(`it lasts ${Math.round(total / 60)} minutes: ${MAX_SECONDS / 60} are advised at most`);
  else if (total > MAX_SECONDS) {
    for (const s of scenes) s.duration = Math.max(1.5, (s.duration * MAX_SECONDS) / total);
    problems.push(`shortened to ${MAX_SECONDS} seconds, the longest video Nabih makes`);
  }
  onTheBeat(scenes.map((s) => s.duration)).forEach((d, i) => (scenes[i].duration = d));
  // The ending of the music takes 4 seconds.
  const all = scenes.reduce((n, s) => n + s.duration, 0);
  if (scenes.length && all < 3 * HALF - 0.01) scenes[scenes.length - 1].duration += 3 * HALF - all;
  const template = TEMPLATE_NAMES.includes(String(a.template)) ? String(a.template) : "nabih";
  return { scenes, style: styleOf(a, template, problems), problems, lang };
}
/** The colours and the font: those of the template, or of the user. */
function styleOf(a: VideoArgs, template: string, problems: string[]) {
  const look = VIDEO_TEMPLATES[template];
  const st = (a.style ?? {}) as Record<string, unknown>;
  const hex = (v: unknown, d: string) => {
    const c = v ? cssColor(v) : undefined;
    if (v && !c) problems.push(`colour not understood: ${v}`);
    return c ?? d;
  };
  return { template, background: hex(st.background, look.background), text_color: hex(st.text_color ?? st.color, look.text_color), accent: hex(st.accent, look.accent), second: hex(st.second, look.second), font: String(st.font || look.font).replace(/["\\;{}]/g, "").slice(0, 60) };
}

/** The page that draws a video, or only pictures of it at some moments (tests, the README). */
async function pageOf(a: VideoArgs, stills?: number[], spoken?: number[]) {
  // No template given: chosen from the title and from what the scenes are.
  if (!TEMPLATE_NAMES.includes(String(a.template))) a = { ...a, template: chooseTemplate(`${a.filename ?? ""} ${a.scenes?.[0]?.title ?? ""}`.replace(/_/g, " "), a.scenes ?? [], a.format) };
  const template = String(a.template);
  const format = SIZES[String(a.format)] ? String(a.format) : VIDEO_TEMPLATES[template].format ?? "16:9";
  const [width, height] = SIZES[format];
  const { scenes, style, problems, lang } = await build({ ...a, format }, spoken);
  if (!scenes.length) return { error: `ERROR: no scene to show. ${problems.join("; ") || `Give scenes: [{type: ${SCENE_TYPES.join(" | ")}, ...}]`}.` };
  const js = fs.readFileSync(path.join(DATA_DIR, "vendor", "video-renderer.js"), "utf-8").replace(/<\/script/gi, "<\\/script");
  // The news has its headlines in a tall narrow type, unless the user chose a font.
  const narrow = template === "news" && !a.style?.font;
  const fonts = fontsFor(style.font, narrow ? "condensed" : template === "data" ? "amiri" : undefined);
  const first = String(scenes.find((s) => s.title)?.title ?? "");
  const tag = /[\u0600-\u06ff]/.test(first) ? "أخبار" : /[éèàêçù]|\b(le|la|les|des|du|une?)\b/i.test(first) ? "INFOS" : "NEWS";
  const music = a.music === false ? undefined : musicFor(scenes.reduce((n, s) => n + s.duration, 0));
  const spec = JSON.stringify({ width, height, fps: 30, lang, scenes, style: { ...style, font: fonts.family, ...(narrow ? { head: '"nabih-condensed-latin", "nabih-condensed-arabic"' } : {}), ...(template === "data" ? { serif: '"nabih-amiri-latin", "nabih-amiri-arabic", Georgia, serif' } : {}) }, tag, about: first, stills, music }).replace(/</g, "\\u003c");
  const world = scenes.some((s) => s.map) ? mapData().replace(/</g, "\\u003c") : "";
  /** The page with its spec; for a part of the video, only the pictures of its scenes. */
  const html = (part?: [number, number]) => {
    const own = part ? spec.replace(/^\{/, `{"part":[${part}],`) : spec;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${fonts.css}</style></head><body><script>${js}</script><script>window.SPEC=${own}${world ? `;window.SPEC.world=${world}` : ""}</script></body></html>`;
  };
  return {
    html, music, a, template, format, width, height, scenes, problems,
  };
}
type Rendered = { data: string; ext: string; seconds: number; codec: string };

/** Pictures (data: URLs) of a video at the given seconds. */
export async function videoStills(a: VideoArgs, at: number[]): Promise<string[]> {
  const p = await pageOf(a, at);
  if ("error" in p) throw new Error(p.error);
  return JSON.parse((await runInPage<Rendered>(p.html!(), "window.renderVideo(window.SPEC)"))!.data);
}

/** What the scenes say, spoken: the sound of each, and how long it lasts. Without a voice the video is made all the same. */
async function speech(a: VideoArgs, say?: (s: string) => void) {
  const scenes = (Array.isArray(a.scenes) ? a.scenes : []).slice(0, MAX_SCENES), which = scenes.map((s, i) => (String(s?.say ?? "").trim() ? i : -1)).filter((i) => i >= 0);
  if (!which.length || /^(none|no|off|false)$/i.test(String(a.voice ?? ""))) return { files: [] as string[], seconds: [] as number[], who: "", why: "" };
  try {
    const r = await narrate(which.map((i) => String(scenes[i].say)), String(a.voice ?? "").toLowerCase(), say);
    const files: string[] = [], seconds: number[] = [];
    which.forEach((i, k) => {
      const w = wavOf(r.files[k]);
      [files[i], seconds[i]] = [r.files[k], w.pcm.length / w.rate];
    });
    return { files, seconds, who: r.who, why: "" };
  } catch (e: any) {
    return { files: [], seconds: [], who: "", why: String(e?.message ?? e) };
  }
}

export async function makeVideo(asked: VideoArgs, keep?: string, mapArgs?: object, say?: (s: string) => void): Promise<VideoResult> {
  const seen = showFigures(Array.isArray(asked.scenes) ? asked.scenes : [], !keep);
  if (Array.isArray(asked.scenes)) asked = { ...asked, scenes: seen.scenes };
  const told = await speech(asked, say);
  const p = await pageOf(asked, undefined, told.seconds);
  if ("error" in p) return { text: p.error! };
  const { a, template, format, width, height, scenes, problems } = p;
  problems.push(...seen.notes);
  if (told.why) problems.push(`no voice in the video: ${told.why}`);
  const total = scenes.reduce((n, s) => n + s.duration, 0);
  const base = keep ?? (safeName(String(a.filename || scenes[0].title || "video")).replace(/\.(mp4|webm|mov|avi)$/i, "").slice(0, 60) || "video");
  fs.mkdirSync(OUT, { recursive: true });
  let r: { ext: string; seconds: number; codec: string } | null = null, out = "", srt = "";
  if (!told.who && total <= PART * 2) {
    const one = await runInPage<Rendered>(p.html(), "window.renderVideo(window.SPEC)");
    if (!one) return { text: "ERROR: videos need the Nabih desktop app." };
    r = one;
    out = path.join(OUT, `${base}.${one.ext}`);
    fs.writeFileSync(out, Buffer.from(one.data, "base64"));
  } else {
    const dir = fs.mkdtempSync(path.join(FOLDER_STATE, "video-"));
    try {
      // Whole scenes, about a minute in each part.
      const parts: Array<[number, number]> = [];
      for (let i = 0, n = Infinity; i < scenes.length; n += scenes[i++].duration) n >= PART ? (parts.push([i, i + 1]), (n = 0)) : (parts[parts.length - 1][1] = i + 1);
      const files = parts.map((_, i) => path.join(dir, `part_${i}.mp4`));
      let [next, ready] = [0, 0];
      const seconds: number[] = [];
      const draw = async () => {
        for (let i = next++; i < parts.length; i = next++) {
          say?.(`drawing the video: ${Math.round((100 * ready) / parts.length)}%`);
          const one = await runInPage<Rendered>(p.html(parts[i]), "window.renderVideo(window.SPEC)");
          if (!one) throw new Error("videos need the Nabih desktop app.");
          fs.writeFileSync(files[i], Buffer.from(one.data, "base64"));
          seconds[i] = one.seconds;
          r = one;
          ready++;
        }
      };
      // Two at a time on a computer that can.
      await Promise.all(Array.from({ length: Math.min(parts.length, os.cpus().length >= 6 ? 2 : 1) }, draw));
      const long = seconds.reduce((n, x) => n + x, 0);
      let at = 0;
      const voice: Array<{ file: string; at: number }> = [], said: Array<{ from: number; to: number; text: string }> = [];
      for (const s of scenes) {
        if (s.said !== undefined) {
          voice.push({ file: told.files[s.said], at: at + BEFORE });
          said.push({ from: at + BEFORE, to: at + BEFORE + told.seconds[s.said], text: String(a.scenes![s.said].say).replace(/\s+/g, " ").trim() });
        }
        at += s.duration;
      }
      out = path.join(OUT, `${base}.mp4`);
      if (said.length) fs.writeFileSync((srt = path.join(OUT, `${base}.srt`)), subtitles(said, false), "utf-8");
      say?.("putting the sound on the video…");
      const made = path.join(dir, "all.mp4");
      await joinVideo({ parts: files, out: made, dir, music: p.music ? musicFile(p.music, long) : undefined, voice, seconds: long, subtitles: srt || undefined }, say);
      fs.copyFileSync(made, out);
      r = { ...r!, ext: "mp4", seconds: long };
    } catch (e: any) {
      return { text: `ERROR: ${e?.message ?? e}` };
    } finally {
      dropDir(dir);
    }
  }
  fs.mkdirSync(path.dirname(specFile(out)), { recursive: true });
  fs.writeFileSync(specFile(out), JSON.stringify({ filename: base, format, template, ...(mapArgs ? { mapArgs } : { scenes: a.scenes }), style: a.style ?? {}, ...(a.music === false ? { music: false } : {}), ...(a.voice ? { voice: a.voice } : {}), file: rel(out) }), "utf-8");
  const lines = [
    `Video saved: ${rel(out)} (${Math.round(r.seconds)} s, ${width}×${height}, ${[told.who ? `a voice says the text of the scenes (${told.who})` : "", a.music === false ? (told.who ? "no music" : "no sound") : told.who ? "music under it" : "with music, the scenes on its beat"].filter(Boolean).join(", ")}), opened in the side panel.`,
    `Template: ${template} (${VIDEO_TEMPLATES[template].use}). Others: ${TEMPLATE_NAMES.filter((n) => n !== template).join(", ")} (edit_video, template).`,
    `Scenes: ${scenes.map((s, i) => `${i + 1} ${s.type}${s.title ? ` "${s.title.slice(0, 40)}"` : ""} ${s.duration.toFixed(1)}s`).join("; ")}. Change it with edit_video.`,
    ...(srt ? [`Subtitles: in the video (switched on in the player), and in ${rel(srt)}.`] : []),
    ...problems.map((p) => `NOTE: ${p}.`),
  ];
  if (r.codec !== "avc") lines.push("NOTE: this computer has no H.264 encoder, so the video is in VP9: browsers and VLC play it, PowerPoint may not.");
  return { text: lines.join("\n"), file: out, web: { url: `${fileUrl(out)}?v=${Date.now()}`, path: rel(out), kind: r.ext } };
}

/** Photo of an article, kept so that the video can be changed later. Gives the name to put in a scene. */
export function savePhoto(id: string, dataUrl: string): string {
  fs.mkdirSync(PHOTOS, { recursive: true });
  for (const f of fs.readdirSync(PHOTOS)) if (Date.now() - fs.statSync(path.join(PHOTOS, f)).mtimeMs > 60 * 86400_000) fs.rmSync(path.join(PHOTOS, f), { force: true });
  const name = id.replace(/[^\w-]/g, "");
  fs.writeFileSync(path.join(PHOTOS, name), dataUrl);
  return `news:${name}`;
}

export const create_video = (a: VideoArgs, say?: (s: string) => void) => makeVideo(a, undefined, undefined, say);

export async function edit_video(a: Record<string, any>, say?: (s: string) => void): Promise<VideoResult> {
  const dir = path.join(FOLDER_STATE, "videos");
  const specs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => path.join(dir, f)).filter(isMine).sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs) : [];
  const wanted = a.path ? specFile(workPath(String(a.path).replace(/\?v=\d+$/, ""))) : specs[0];
  if (!wanted || !fs.existsSync(wanted)) return { text: `ERROR: ${a.path ? `${a.path} is not a video made by Nabih` : "no video to edit yet"}. Make one with create_video.` };
  const spec = JSON.parse(fs.readFileSync(wanted, "utf-8"));
  let scenes: any[] = Array.isArray(spec.scenes) ? spec.scenes : [];
  const changed: string[] = [];
  for (const c of Array.isArray(a.change_scenes) ? a.change_scenes : []) {
    const i = Number(c?.scene) - 1;
    if (!scenes[i]) return { text: `ERROR: there is no scene ${c?.scene}. The video has ${scenes.length}: ${scenes.map((s, k) => `${k + 1} ${s.title ?? s.text ?? s.type ?? ""}`.slice(0, 50)).join("; ")}.` };
    const { scene: _n, ...rest } = c;
    scenes[i] = { ...scenes[i], ...rest };
    changed.push(`scene ${i + 1}`);
  }
  const gone = (Array.isArray(a.remove_scenes) ? a.remove_scenes : a.remove_scenes ? [a.remove_scenes] : []).map(Number);
  if (gone.length) {
    const before = scenes.length;
    scenes = scenes.filter((_, i) => !gone.includes(i + 1));
    if (scenes.length === before) return { text: `ERROR: remove_scenes: the video has scenes 1 to ${before}.` };
    changed.push(`removed ${gone.join(", ")}`);
  }
  if (Array.isArray(a.add_scenes) && a.add_scenes.length) {
    const at = Number(a.add_at) >= 1 ? Math.min(scenes.length, Number(a.add_at) - 1) : scenes.length;
    scenes = [...scenes.slice(0, at), ...a.add_scenes, ...scenes.slice(at)];
    changed.push(`added ${a.add_scenes.length} scene(s)`);
  }
  if (a.style && typeof a.style === "object" && Object.keys(a.style).length) {
    spec.style = { ...spec.style, ...a.style };
    changed.push("style");
  }
  if (a.template && TEMPLATE_NAMES.includes(a.template)) {
    // The colours of the new template replace the old ones, except those given now.
    if (a.template !== spec.template) spec.style = a.style && typeof a.style === "object" ? a.style : {};
    spec.template = a.template;
    changed.push(`template ${a.template}`);
  }
  if (a.format && SIZES[a.format]) {
    spec.format = a.format;
    changed.push("format");
  }
  if (typeof a.music === "boolean" && a.music !== (spec.music !== false)) {
    spec.music = a.music;
    changed.push(a.music ? "music added" : "music removed");
  }
  if (a.voice && a.voice !== spec.voice) {
    spec.voice = String(a.voice);
    changed.push("voice");
  }
  if (!changed.length) return { text: "ERROR: say what to change: change_scenes, add_scenes, remove_scenes, template, style, format, music or voice." };
  const r = await makeVideo({ ...spec, scenes }, spec.filename, undefined, say);
  if (r.file) r.text = `Changed: ${changed.join(", ")}.\n${r.text}`;
  return r;
}
