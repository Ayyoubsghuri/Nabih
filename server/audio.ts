/**
 * Sound files: write what is said in them (transcribe.ts), change them (ffmpeg), and the voices of Pocket TTS.
 * ffmpeg and Pocket TTS are fetched once, when first needed, into Nabih's own folder. Nothing of the user leaves the computer.
 */
import { numbersInArabic } from "./arabicNumbers.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SONG_RATE, SPEECH_RATE, voiceAndMusic, withoutNoise } from "./restore.ts";
import { CLI, DATA_DIR, FOLDER_STATE, OUT, rel, safeName, workPath } from "./config.ts";
import { fetchFiles, type Wanted } from "./downloads.ts";
import { writeDocx, type ToolOutput } from "./files.ts";
import { agreed, chosen } from "./folder.ts";
import { upTo } from "./room.ts";
import { HOME, WIN, cleanEnv, ownPython, runProgram, unzip } from "./toolkit.ts";
import { keepNames, knownNames } from "./speakers.ts";
import { CACHE, type Said, type Transcript, type Turn, transcribeSamples } from "./transcribe.ts";

type Say = ((s: string) => void) | undefined;
const SOUND = /\.(mp3|wav|m4a|ogg|oga|opus|flac|aac|wma|amr|aiff?|webm|mp4|m4v|mov|mkv|avi|3gp)$/i;
/** In a terminal the user is asked before something is installed; the window says it while it does it, as for the speech model. */
const mayInstall = async (title: string, detail: string) => !CLI || (await agreed(title, detail));

// ------------------------------------------------------------------ ffmpeg
const WHEELS = "https://files.pythonhosted.org/packages";
const FFMPEG: Record<string, Wanted> = {
  "win32-x64": { url: `${WHEELS}/d9/07/73b19acba7237928a8199c5526d9370b842bf51db457c4cbe835d7d2b9cd/imageio_ffmpeg-0.8.2-py3-none-win_amd64.whl`, name: "ffmpeg.zip", size: 38893844, sha256: "c5d528e1daa9c17c71d7a600c31e1a0983ca739a20dd014159b2b7431b0b1ea7" },
  "linux-x64": { url: `${WHEELS}/5d/14/3b70aad546d18016d41ab45f41046ea0ab857a9b353fdf12f3f07a7a6f15/imageio_ffmpeg-0.8.2-py3-none-manylinux_2_28_x86_64.whl`, name: "ffmpeg.zip", size: 67998765, sha256: "4749aa8d7c46c0c194373e97d0dba0b8cee66cd1c4fcea84a91ac37d46f79dc1" },
};
const ownFfmpeg = () => {
  const dir = path.join(HOME, "ffmpeg", "imageio_ffmpeg", "binaries");
  const name = fs.existsSync(dir) ? fs.readdirSync(dir).find((n) => /^ffmpeg-/.test(n)) : undefined;
  return name ? path.join(dir, name) : null;
};
let fetching: Promise<void> | null = null;
export async function ffmpeg(say?: Say): Promise<string> {
  const there = ownFfmpeg();
  if (there) return there;
  const pack = FFMPEG[`${process.platform}-${process.arch}`];
  if (!pack) throw new Error("ffmpeg is not available for this computer");
  if (!fetching && !(await mayInstall("INSTALL ffmpeg for Nabih, one time (about 40 MB to download)", `It reads and changes sound and video files.\nIn Nabih's own folder: ${HOME}`))) throw new Error("not done: the user does not want to install ffmpeg. Ask what they want instead.");
  fetching ??= (async () => {
    const dir = path.join(HOME, "ffmpeg");
    let last = -1;
    await fetchFiles([pack], dir, "ffmpeg", (p) => p !== last && say?.(`downloading ffmpeg (first time only): ${(last = p)}%`));
    await unzip(path.join(dir, pack.name), dir);
    const exe = ownFfmpeg();
    if (!exe) throw new Error("ffmpeg is not complete: try again");
    if (!WIN) fs.chmodSync(exe, 0o755);
  })().finally(() => (fetching = null));
  await fetching;
  return ownFfmpeg()!;
}
async function start(args: string[], say: Say, seconds: number) {
  const r = await runProgram(await ffmpeg(say), ["-hide_banner", "-nostdin", ...args], { cwd: HOME, env: cleanEnv(), seconds });
  if (r.code === null) throw new Error(`ffmpeg did not finish: ${r.why}`);
  return r;
}
async function run(args: string[], say?: Say, seconds = 3600) {
  const r = await start(["-y", ...args], say, seconds);
  if (r.code !== 0) throw new Error(/does not contain any stream|matches no streams/i.test(r.err) ? "this file has no sound" : /Invalid data found|could not find codec/i.test(r.err) ? "this file could not be read: it is damaged, or not a sound or video file" : r.err.split("\n").slice(-2).join(" ").slice(0, 300) || r.why);
  return r.err;
}
/** The sound of any audio or video file, 16 kHz mono: what the speech models hear. */
export async function samplesOf(file: string, say?: Say): Promise<Float32Array> {
  const raw = path.join(HOME, `sound_${process.pid}_${Date.now()}.raw`);
  try {
    await run(["-v", "error", "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "f32le", raw], say, 900);
    const b = fs.readFileSync(raw);
    return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
  } finally {
    fs.rmSync(raw, { force: true });
  }
}

// ------------------------------------------------------------------ what is said
const two = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");
/** 3725.4 -> 01:02:05,400 (subtitles) or 1:02:05 (to read). */
const clock = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${two((s / 60) % 60)}` : two(s / 60)) + `:${two(s % 60)}`;
export const clockOf = (s: number) => clock(Math.round(s));
const stamp = (s: number, sep: string) => `${two(s / 3600)}:${two((s / 60) % 60)}:${two(s % 60)}${sep}${two((s * 1000) % 1000, 3)}`;
export const timed = (said: Said[]) => turns(said).map((x) => `[${clock(x.from)}] ${x.who ? `${x.who}: ` : ""}${x.text}`).join("\n");
/** With the speakers known: one line for each turn, not for each sentence. */
function turns(said: Said[]): Said[] {
  const out: Said[] = [];
  for (const x of said) {
    const last = out[out.length - 1];
    if (x.who && last?.who === x.who && x.from - last.to < 3 && last.text.length < 500) (last.to = x.to), (last.text += ` ${x.text}`);
    else out.push({ ...x });
  }
  return out;
}
/** Subtitles: two lines of 42 letters at most at a time; a long sentence is shared out by its length. */
export function subtitles(said: Said[], vtt: boolean) {
  const cues = said.flatMap((x) => {
    const rows: string[] = [];
    for (const w of x.text.split(/\s+/)) rows.length && `${rows[rows.length - 1]} ${w}`.length <= 42 ? (rows[rows.length - 1] += ` ${w}`) : rows.push(w);
    const cards = Array.from({ length: Math.ceil(rows.length / 2) }, (_, i) => rows.slice(i * 2, i * 2 + 2).join("\n"));
    const all = cards.reduce((n, c) => n + c.length, 0) || 1;
    let at = x.from;
    return cards.map((c) => ({ from: at, to: (at += ((x.to - x.from) * c.length) / all), text: c }));
  });
  const sep = vtt ? "." : ",";
  return (vtt ? "WEBVTT\n\n" : "") + cues.map((c, i) => `${i + 1}\n${stamp(c.from, sep)} --> ${stamp(c.to, sep)}\n${c.text}\n`).join("\n");
}
/** A name that is not taken: a file of the user is never written over. */
function fresh(name: string) {
  const { name: n, ext } = path.parse(safeName(name));
  let out = path.join(OUT, `${n}${ext}`);
  for (let i = 2; fs.existsSync(out); i++) out = path.join(OUT, `${n}_${i}${ext}`);
  fs.mkdirSync(OUT, { recursive: true });
  return out;
}
/** The same, once: a file that already says exactly this is kept as it is. */
export async function keepText(name: string, said: Said[]): Promise<string> {
  const text = timed(said), stem = safeName(name);
  for (let i = 1; i < 30; i++) {
    const f = path.join(OUT, `${stem}${i > 1 ? `_${i}` : ""}.txt`);
    if (!fs.existsSync(f)) break;
    if (fs.readFileSync(f, "utf-8") === text) return f;
  }
  return saveText(name, said, "txt");
}
export function saveText(name: string, said: Said[], as: string): string | Promise<string> {
  if (as === "docx") return writeDocx(path.basename(fresh(`${name}.docx`)), name, turns(said).map((x) => `**${clock(x.from)}${x.who ? ` · ${x.who}` : ""}** ${x.text}`).join("\n\n"));
  const out = fresh(`${name}.${as}`);
  fs.writeFileSync(out, as === "txt" ? timed(said) : subtitles(said, as === "vtt"), "utf-8");
  return out;
}

// ------------------------------------------------------------------ who speaks
/** pyannote's segmentation 3.0 (MIT) and a voice print of WeSpeaker (CC BY 4.0), as converted for sherpa-onnx. */
const VOICE_FILES: Wanted[] = [
  { url: "https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx", name: "segmentation.onnx", size: 5992913, sha256: "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079" },
  { url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx", name: "embedding.onnx", size: 26530589, sha256: "ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b" },
];
const SPEAKER: Record<string, string> = { arabic: "المتحدث", darija: "المتحدث", french: "Personne", spanish: "Persona" };
/** "who talks", "add the persons who talk", "qui parle", "شكون كيهضر": the voices are to be told apart. */
const WHO_RE = /\bwho (\S+ )?(is |are |was |were )?(speak|talk|sa(id|ys))\w*|\b(speakers?|speaking persons?|diari[sz]\w+)\b|\b(persons?|people|names?|voices?|everyone|each (one|person|voice))\b.{0,25}\b(speak|talk|sa(id|ys))\w*|\b(qui (parle|dit|a dit)|intervenants?|locuteurs?|orateurs?|personnes? qui parl\w+)\b|المتحدث|المتكلم|المتدخل|(شكون|من|اللي|الذين|لي) (ك?ي?ت?(هضر|تكلم|دوي|تحدث|قال)\S*|قال)/i;
/** How many persons to tell apart for this request: 0 = not asked, -1 = find how many. */
export function speakersAsked(text: string): number {
  if (!WHO_RE.test(text)) return 0;
  const n = Number(/\b(\d{1,2}) (persons?|people|speakers?|voices?|personnes?|intervenants?|locuteurs?|voix|أشخاص|متحدثين)/i.exec(text)?.[1] ?? 0);
  return n >= 2 && n <= 20 ? n : -1;
}
/** The turns of each person (-1: find how many there are), numbered in the order in which they speak. Kept: the same sound is not listened to again. */
export async function whoSpeaks(sound: Float32Array, people: number, say?: Say): Promise<Turn[]> {
  const kept = path.join(CACHE, `who_${crypto.createHash("sha1").update(`v1 ${people} `).update(new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength)).digest("hex")}.json`);
  try {
    return JSON.parse(fs.readFileSync(kept, "utf-8"));
  } catch {
    /* not heard before */
  }
  const turns = await tellApart(sound, people, say);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(kept, JSON.stringify(turns));
  return turns;
}
/** "Speaker 2", in the language of the recording, or the name that was heard for that voice. */
export function nameVoices(said: Said[], language: string, names: Record<string, unknown> = {}) {
  for (const x of said) if (x.who) x.who = String(names[x.who] ?? names[`${SPEAKER[language] ?? "Speaker"} ${x.who}`] ?? "").trim().slice(0, 80) || `${SPEAKER[language] ?? "Speaker"} ${x.who}`;
}
async function tellApart(sound: Float32Array, people: number, say?: Say): Promise<Turn[]> {
  const py = await ownPython("speakers", path.join(DATA_DIR, "python", "speakers.txt"), 5e8, say, () => mayInstall("INSTALL the tool that tells who speaks, one time (about 100 MB)", `In Nabih's own folder: ${HOME}`));
  const dir = path.join(HOME, "speakers-models"), stem = path.join(HOME, `speakers_${process.pid}_${Date.now()}`);
  await fetchFiles(VOICE_FILES, dir, "the voices", () => {});
  say?.("telling the voices apart…");
  try {
    fs.writeFileSync(`${stem}.raw`, Buffer.from(sound.buffer, sound.byteOffset, sound.byteLength));
    const r = await runProgram(py, [path.join(DATA_DIR, "python", "speakers.py")], { cwd: HOME, env: cleanEnv({ PYTHONUTF8: "1" }), seconds: 2 * 3600, input: JSON.stringify({ sound: `${stem}.raw`, speakers: people, segmentation: path.join(dir, "segmentation.onnx"), embedding: path.join(dir, "embedding.onnx"), out: `${stem}.json` }) });
    if (!fs.existsSync(`${stem}.json`)) throw new Error(r.err.split("\n").filter((l) => l.trim()).slice(-1)[0]?.slice(0, 300) ?? r.why);
    const order: string[] = [], out: Turn[] = [];
    for (const t of JSON.parse(fs.readFileSync(`${stem}.json`, "utf-8")) as Turn[]) {
      if (!order.includes(t.who)) order.push(t.who);
      const who = String(order.indexOf(t.who) + 1), last = out[out.length - 1];
      if (last?.who === who && t.from - last.to < 1.5) last.to = Math.max(last.to, t.to);
      else out.push({ from: t.from, to: t.to, who });
    }
    if (!out.length) throw new Error("no voice was found");
    return out;
  } finally {
    for (const e of ["raw", "json"]) fs.rmSync(`${stem}.${e}`, { force: true });
  }
}

const prints = new Map<string, string>();
/** What a file is, whatever its name: by its bytes. */
async function printOf(file: string): Promise<string> {
  const st = fs.statSync(file), at = `${file} ${st.size} ${st.mtimeMs}`;
  let p = prints.get(at);
  if (!p) {
    const h = crypto.createHash("sha1");
    for await (const b of fs.createReadStream(file, { highWaterMark: 4 << 20 })) h.update(b as Buffer);
    prints.set(at, (p = h.digest("hex")));
  }
  return p;
}
interface Heard { t: Transcript; people: number; voxtral: boolean }
/**
 * A recording is listened to once. Every later request takes what was written then, whatever it asks for: with or without the persons, a summary, a
 * document. It is heard again only when the persons are asked for and were not told apart (or not that many), for Voxtral, or when the user wants it.
 */
export async function hearFile(file: string, o: { people?: number; language?: unknown; voxtral?: boolean; again?: boolean; sound?: () => Float32Array; say?: Say }): Promise<{ t: Transcript; note: string }> {
  const people = o.people ?? 0, keep = path.join(CACHE, `file_${await printOf(file)}.json`);
  let old: Heard | null = null;
  try {
    old = JSON.parse(fs.readFileSync(keep, "utf-8"));
  } catch {
    /* not heard before */
  }
  const voices = new Set(old?.t.said.map((x) => x.who).filter(Boolean)).size;
  if (old && !o.again && (!o.voxtral || old.voxtral) && (!people || (voices && (people < 0 || people === old.people || people === voices)))) return { t: { ...old.t, cached: true }, note: "" };
  const sound = o.sound?.() ?? (await samplesOf(file, o.say));
  let turns: Turn[] | undefined, note = "";
  if (people) turns = await whoSpeaks(sound, people, o.say).catch((e) => ((note = String(e?.message ?? e)), undefined));
  if (old && !turns && !o.again && (!o.voxtral || old.voxtral)) return { t: { ...old.t, cached: true }, note };
  const t = await transcribeSamples(sound, { language: o.language, voxtral: o.voxtral, again: o.again, turns, onStatus: o.say });
  // Without the persons this time: what is kept with them is worth more.
  if (turns || !voices || o.again) {
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(keep, JSON.stringify({ t, people, voxtral: Boolean(o.voxtral) } satisfies Heard));
  }
  return { t, note };
}

export async function transcribe_audio(a: Record<string, any>, say?: Say): Promise<ToolOutput> {
  const files = chosen(a).filter((p) => SOUND.test(p)).slice(0, upTo(20, 200));
  if (!files.length) return { text: "ERROR: give paths (or pattern) of audio or video files: mp3, wav, m4a, ogg, opus, mp4, webm…" };
  const wanted = String(a.save_as ?? (a.save === true ? "txt" : "")).toLowerCase().replace(/^\./, "").replace("word", "docx");
  const as = ["txt", "srt", "vtt", "docx"].includes(wanted) ? wanted : "";
  const out: string[] = [], links: string[] = [];
  const room = Math.floor(upTo(8000, 190_000) / files.length);
  for (const p of files) {
    try {
      const tell = (x: string) => say?.(`${path.basename(p)}: ${x}`), yes = (x: unknown) => x === true || x === "true";
      const people = yes(a.speakers) ? -1 : Math.max(0, Math.min(20, Math.round(Number(a.speakers) || 0)));
      const { t, note: why } = await hearFile(p, { people, language: a.language, voxtral: yes(a.voxtral), again: yes(a.again), say: tell });
      const note = why ? `\nNOTE: who speaks could not be told: ${why}` : "";
      if (t.said.some((x) => x.who)) {
        // The names given now join the ones found before, for the next times.
        const more = a.names && typeof a.names === "object" ? Object.fromEntries(Object.entries(a.names).map(([k, v]) => [k.replace(/\D+/g, ""), String(v ?? "").trim()]).filter(([k, v]) => k && v)) : {};
        const names = { ...knownNames(t.said), ...more };
        if (Object.keys(more).length) keepNames(t.said, names);
        nameVoices(t.said, t.language, names);
      }
      const text = timed(t.said), long = text.length > room;
      // What does not fit in the answer is kept in a file, never lost.
      if (as || long) links.push(await saveText(path.parse(p).name, t.said, as || "txt"));
      out.push(`${rel(p)} (${clock(t.seconds)}, ${t.languages ?? t.language}):\n${long ? `${text.slice(0, room)}\n… the rest is in ${rel(links[links.length - 1])}: read it (read_document) before a summary` : text}${as ? `\nSaved: ${rel(links[links.length - 1])}` : ""}${note}`);
    } catch (e: any) {
      out.push(`${rel(p)}: ERROR: ${e?.message ?? e}`);
    }
  }
  const text = out.join("\n\n");
  return { text: out.every((x) => /: ERROR: /.test(x.slice(0, 400))) ? `ERROR: ${text}` : text, links };
}

// ------------------------------------------------------------------ change a sound file
const CODEC: Record<string, string[]> = {
  mp3: ["-c:a", "libmp3lame", "-q:a", "2"], wav: ["-c:a", "pcm_s16le"], m4a: ["-c:a", "aac", "-b:a", "192k"], ogg: ["-c:a", "libvorbis", "-q:a", "5"], opus: ["-c:a", "libopus", "-b:a", "96k"], flac: ["-c:a", "flac"],
};
/** "1:30", "90", 90, "01:02:03.5" -> seconds. */
const seconds = (v: unknown): number | null => {
  const s = String(v ?? "").trim();
  if (!/^\d+(:\d{1,2}){0,2}([.,]\d+)?$/.test(s)) return null;
  return s.replace(",", ".").split(":").reduce((n, x) => n * 60 + Number(x), 0);
};
const lengthOf = (log: string) => {
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
};
async function facts(p: string, say?: Say) {
  const r = await start(["-i", p], say, 60);
  return { length: lengthOf(r.err), sound: /Audio: ([^\n]+)/.exec(r.err)?.[1] ?? "", picture: /Video: ([^\n]+)/.exec(r.err.replace(/.*attached pic.*/g, ""))?.[1] ?? "" };
}
/** Speed without changing the voice: ffmpeg takes 0.5 to 2 at a time. */
const tempo = (k: number) => {
  const f: number[] = [];
  for (; k > 2; k /= 2) f.push(2);
  for (; k < 0.5; k *= 2) f.push(0.5);
  return [...f, k].map((x) => `atempo=${x.toFixed(4)}`).join(",");
};

export async function edit_audio(a: Record<string, any>, say?: Say, signal?: AbortSignal): Promise<ToolOutput> {
  const action = String(a.action ?? "");
  const files = (Array.isArray(a.paths) ? a.paths : [a.paths ?? a.path]).filter(Boolean).map((p: unknown) => workPath(String(p)));
  const bad = files.find((p) => !fs.existsSync(p));
  if (!files.length || bad) return { text: bad ? `ERROR: not found: ${rel(bad)}` : "ERROR: give paths: the sound or video files" };
  const first = files[0], base = path.parse(first).name;
  const own = path.extname(first).slice(1).toLowerCase();
  const named = /\.(mp3|wav|m4a|ogg|opus|flac)$/i.exec(String(a.filename ?? ""))?.[1];
  const ext = [a.format, named, own].map((x) => String(x ?? "").toLowerCase().replace(/^\./, "")).find((x) => CODEC[x]) ?? "mp3";
  const target = (what: string) => fresh(`${String(a.filename || `${base}_${what}`).replace(/\.\w{2,4}$/, "")}.${ext}`);
  const made: string[] = [];
  let note = "";
  /** A raw sound made here, saved as the user wants it; for a video, a copy of the video with this sound too. */
  const sound = async (raw: string, rate: number, channels: number, what: string, af = "") => {
    const out = target(what), from = ["-f", "f32le", "-ar", String(rate), "-ac", String(channels), "-i", raw], how = af ? ["-af", af, "-ar", String(rate)] : [];
    await run([...from, ...how, ...CODEC[ext], out], say);
    made.push(out);
    if (/^(mp4|mov|m4v|mkv|webm|avi)$/.test(own) && what !== "music") {
      const film = fresh(`${String(a.filename || `${base}_${what}`).replace(/\.\w{2,4}$/, "")}.${own === "avi" || own === "webm" ? "mkv" : own}`);
      await run(["-i", first, ...from, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", ...how, "-c:a", "aac", "-b:a", "192k", film], say);
      made.push(film);
    }
  };
  /** One file in, one out, with this filter. */
  const filter = async (what: string, af: string, more: string[] = []) => {
    const out = target(what);
    await run(["-i", first, ...more, "-map", "0:a:0", ...(af ? ["-af", af] : []), ...CODEC[ext], out], say);
    made.push(out);
  };
  try {
    const info = await facts(first, say);
    if (!info.sound) return { text: `ERROR: ${rel(first)} has no sound.` };
    const from = seconds(a.start ?? 0), to = a.end === undefined || a.end === "" ? null : seconds(a.end);
    switch (action) {
      case "info": {
        const rows = [];
        for (const p of files) {
          const f = await facts(p, say);
          rows.push(`${rel(p)}: ${clock(f.length)}, ${(fs.statSync(p).size / 1e6).toFixed(1)} MB, sound: ${f.sound || "none"}${f.picture ? `, video: ${f.picture.split(",").slice(0, 3).join(",")}` : ""}`);
        }
        return { text: rows.join("\n") };
      }
      case "cut":
      case "remove": {
        if (from === null || (a.end !== undefined && a.end !== "" && to === null)) return { text: 'ERROR: start and end are times such as "1:30" or 90 (seconds).' };
        const end = Math.min(to ?? info.length, info.length);
        if (from >= end) return { text: `ERROR: nothing is between ${clock(from)} and ${clock(end)}: the file lasts ${clock(info.length)}.` };
        if (action === "cut") await filter("cut", `atrim=${from}:${end},asetpts=PTS-STARTPTS`);
        else if (from === 0 && end >= info.length) return { text: "ERROR: that would remove everything." };
        else await filter("without", `aselect='not(between(t,${from},${end}))',asetpts=N/SR/TB`);
        break;
      }
      case "split": {
        const every = (Number(a.minutes) || 10) * 60;
        if (every < 1) return { text: "ERROR: minutes is too small." };
        if (info.length / every > 200) return { text: "ERROR: that would make more than 200 files: give more minutes." };
        for (let i = 0; i * every < info.length; i++) {
          const out = target(`part_${two(i + 1)}`);
          await run(["-ss", String(i * every), "-t", String(every), "-i", first, "-map", "0:a:0", ...CODEC[ext], out], say);
          made.push(out);
        }
        break;
      }
      case "join": {
        if (files.length < 2) return { text: "ERROR: give two files or more in paths, in their order." };
        const out = target("joined");
        const same = files.map((_, i) => `[${i}:a:0]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a${i}]`).join(";");
        await run([...files.flatMap((p) => ["-i", p]), "-filter_complex", `${same};${files.map((_, i) => `[a${i}]`).join("")}concat=n=${files.length}:v=0:a=1[o]`, "-map", "[o]", ...CODEC[ext], out], say);
        made.push(out);
        break;
      }
      case "mix": {
        if (files.length !== 2) return { text: "ERROR: give two files in paths: the voice, then the music." };
        const out = target("mixed");
        // The music is put under the voice, again and again until the voice ends.
        await run(["-i", first, "-stream_loop", "-1", "-i", files[1], "-filter_complex", `[1:a:0]volume=${Math.min(1, Math.max(0.02, (Number(a.volume) || 20) / 100))}[m];[0:a:0][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[o]`, "-map", "[o]", ...CODEC[ext], out], say);
        made.push(out);
        break;
      }
      case "convert":
        for (const p of files) {
          const out = fresh(`${files.length === 1 && a.filename ? path.parse(String(a.filename)).name : path.parse(p).name}.${ext}`);
          await run(["-i", p, "-map", "0:a:0", ...CODEC[ext], out], say);
          made.push(out);
        }
        break;
      case "volume": {
        const v = Number(a.volume);
        if (!(v > 0 && v <= 1000)) return { text: "ERROR: volume in percent: 150 = louder, 50 = softer." };
        await filter("volume", `volume=${v / 100},alimiter=limit=0.97:level=0`);
        break;
      }
      case "speed": {
        const v = Number(a.speed);
        if (!(v >= 0.25 && v <= 4)) return { text: "ERROR: speed from 0.25 to 4: 1.5 = faster, 0.75 = slower." };
        await filter("speed", tempo(v));
        break;
      }
      case "clean": // hum and hiss away, then the loudness of a podcast
        {
          const raw = path.join(HOME, `clean_${process.pid}_${Date.now()}`);
          try {
            await run(["-v", "error", "-i", first, "-map", "0:a:0", "-ac", "1", "-ar", String(SPEECH_RATE), "-f", "f32le", `${raw}.in`], say);
            await withoutNoise(`${raw}.in`, `${raw}.out`, (s) => say?.(s), signal);
            await sound(`${raw}.out`, SPEECH_RATE, 1, "clean", "loudnorm=I=-16:TP=-1.5:LRA=11");
          } catch (e: any) {
            if (signal?.aborted) throw e;
            // Without the internet the first time: the simple filter.
            note = `\nTell the user: done with the simple filter, because the better one could not be used (${String(e?.message ?? e).slice(0, 160)}).`;
            await filter("clean", "highpass=f=80,afftdn=nr=12:nf=-35:tn=1,loudnorm=I=-16:TP=-1.5:LRA=11", ["-ar", "44100"]);
          } finally {
            for (const x of ["in", "out"]) fs.rmSync(`${raw}.${x}`, { force: true });
          }
        }
        break;
      case "separate": {
        const raw = path.join(HOME, `song_${process.pid}_${Date.now()}`);
        try {
          await run(["-v", "error", "-i", first, "-map", "0:a:0", "-ac", "2", "-ar", String(SONG_RATE), "-f", "f32le", `${raw}.in`], say);
          await voiceAndMusic(`${raw}.in`, `${raw}.voice`, `${raw}.music`, (s) => say?.(s), signal);
          await sound(`${raw}.voice`, SONG_RATE, 2, "voice");
          await sound(`${raw}.music`, SONG_RATE, 2, "music");
        } finally {
          for (const x of ["in", "voice", "music"]) fs.rmSync(`${raw}.${x}`, { force: true });
        }
        break;
      }
      case "remove_silence":
        await filter("no_silence", "silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.7:stop_threshold=-42dB");
        break;
      default:
        return { text: "ERROR: action is one of: info, cut, remove, split, join, mix, convert, volume, speed, clean, remove_silence." };
    }
    const rows = [];
    for (const p of made) rows.push(`${rel(p)} (${clock((await facts(p)).length)})`);
    return { text: `Made:\n${rows.join("\n")}\nThe first file${files.length > 1 ? "s are" : " is"} unchanged (${clock(info.length)}).${note}`, links: made };
  } catch (e: any) {
    return { text: `ERROR: ${e?.message ?? e}` };
  }
}

// ------------------------------------------------------------------ Pocket TTS, and VoxCPM2 for Arabic
/** The languages, with a voice for each. Pocket TTS has no Arabic: given an Arabic text, it says two minutes of nonsense. */
export const POCKET: Record<string, { model: string; voice: string }> = {
  ar: { model: "voxcpm2", voice: "man" }, en: { model: "english", voice: "alba" }, fr: { model: "french", voice: "estelle" }, es: { model: "spanish", voice: "lola" }, de: { model: "german", voice: "juergen" }, it: { model: "italian", voice: "giovanni" }, pt: { model: "portuguese", voice: "rafael" }, nl: { model: "dutch", voice: "daan" },
};
export const VOICES = ["alba", "anna", "azelma", "bill_boerst", "caro_davy", "charles", "cosette", "daan", "eponine", "estelle", "eve", "fantine", "george", "giovanni", "jane", "javert", "jean", "juergen", "lola", "marius", "mary", "michael", "paul", "peter_yearsley", "rafael", "stuart_bell", "vera"];
/** Arabic: the clips in data/voices, made with VoxCPM2 itself (no real person). */
export const ARABIC_VOICES = ["man", "woman"];
/** The voice asked for, or the usual one of the language. */
export function voiceOf(language: string, voice: string): string {
  if (language !== "ar") return VOICES.includes(voice) ? voice : POCKET[language].voice;
  return /^(woman|female|femme|f[ée]minin\w*|girl|lady|f\d?|estelle|alba|anna|eve|mary|lola|jane|cosette|azelma|eponine|fantine|vera)$/i.test(voice) || /امرأة|مرأة|مرا|بنت|أنثى|سيدة|نساء/.test(voice) ? "woman" : "man";
}
/** 16 bits, one channel. */
export function wavBytes(rate: number, pcm: Buffer): Buffer {
  const head = Buffer.alloc(44);
  head.write("RIFF", 0), head.writeUInt32LE(36 + pcm.length, 4), head.write("WAVEfmt ", 8), head.writeUInt32LE(16, 16), head.writeUInt16LE(1, 20), head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24), head.writeUInt32LE(rate * 2, 28), head.writeUInt16LE(2, 32), head.writeUInt16LE(16, 34), head.write("data", 36), head.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([head, pcm]);
}
/** The sound is heard while the rest is made: pieces 1.wav, 2.wav… of a folder, each told when it is there. */
export interface Live { dir: string; count: number; ready: (n: number) => void }
async function arabicSays(items: Array<{ text: string; out: string }>, voice: string, say?: Say, live?: Live, signal?: AbortSignal): Promise<string> {
  const { arabicVoice, sayArabic } = await import("./darija.ts"), name = voiceOf("ar", voice), can = arabicVoice();
  if (!can.possible) throw new Error("the Arabic voice needs the Nabih app and 8 GB of memory");
  if (!can.here && !(await mayInstall("DOWNLOAD the Arabic voice, one time (3.6 GB)", "It reads Arabic texts aloud on this computer, without the internet afterwards."))) throw new Error("not done: the user does not want to download the Arabic voice. Ask what they want instead.");
  for (const [i, x] of items.entries()) {
    const { rate, pcm } = await sayArabic(numbersInArabic(x.text), path.join(DATA_DIR, "voices", `arabic-${name}.mp3`), (t) => say?.(t), (seconds, share) => say?.(`${live?.count ? "you are hearing it, the rest is being made" : "the voice is speaking"}${items.length > 1 ? ` (${i + 1}/${items.length})` : ""}: ${clock(seconds)}, ${Math.round(share * 100)}% of the text`), {
      signal, ...(live ? { piece: (rate: number, pcm: Buffer) => { fs.writeFileSync(path.join(live.dir, `${++live.count}.wav`), wavBytes(rate, pcm)); live.ready(live.count); } } : {}),
    });
    if (!pcm.length) throw new Error("stopped by the user");
    fs.writeFileSync(x.out, wavBytes(rate, pcm));
  }
  return name;
}
/** Each text in its WAV, with one voice. Gives the name of the voice. */
async function pocketSays(items: Array<{ text: string; out: string }>, language: string, voice: string, say?: Say, live?: Live, signal?: AbortSignal): Promise<string> {
  const own = POCKET[language];
  if (!own) throw new Error("Pocket TTS does not speak this language");
  if (language === "ar") return arabicSays(items, voice, say, live, signal);
  const py = await ownPython("voice", path.join(DATA_DIR, "python", "voice.txt"), 2.5e9, say, () => mayInstall("INSTALL the voices of Pocket TTS, one time (about 250 MB to download, 1 GB on the disk)", `They read texts aloud on this computer.\nIn Nabih's own folder: ${HOME}`));
  const name = voiceOf(language, voice);
  // Plain downloads: the other way of Hugging Face is closed on many office networks.
  const env = cleanEnv({ HF_HOME: path.join(HOME, "voice-models"), HF_HUB_DISABLE_XET: "1", HF_HUB_DISABLE_TELEMETRY: "1", HF_HUB_DISABLE_SYMLINKS_WARNING: "1", PYTHONUTF8: "1" });
  const missing = () => items.filter((x) => !fs.existsSync(x.out));
  let r = { err: "", why: "" };
  // What is there already is used without the internet.
  for (const offline of [true, false]) {
    if (!missing().length || signal?.aborted) break;
    let line = "";
    r = await runProgram(py, [path.join(DATA_DIR, "python", "voice.py")], {
      cwd: HOME, env: { ...env, ...(offline ? { HF_HUB_OFFLINE: "1" } : {}) }, seconds: 3600, signal, input: JSON.stringify({ language: own.model, voice: name, items: missing(), ...(live && !live.count ? { live: live.dir } : {}) }),
      onText: (t) => { if (live) { line += t; const rows = line.split("\n"); line = rows.pop()!; for (const x of rows) { const n = /^PIECE (\d+)/.exec(x)?.[1]; if (n) live.ready((live.count = Number(n))); } } const s = /SAID ([\d.]+)\s*(?:PIECE \d+\s*)?$/.exec(t); say?.(s ? `${live?.count ? "you are hearing it, the rest is being made" : `${name} is speaking`}: ${clock(+s[1])}` : `Pocket TTS: preparing the voice (downloaded the first time)…`); },
    });
  }
  if (missing().length) throw new Error(`Pocket TTS could not speak: ${r.err.split("\n").filter((l) => l.trim()).slice(-1)[0]?.slice(0, 300) ?? r.why}`);
  return name;
}
export async function pocket(text: string, language: string, voice: string, speed: number, out: string, say?: Say, live?: Live, signal?: AbortSignal): Promise<string> {
  const raw = `${out}.part.wav`;
  try {
    const name = await pocketSays([{ text, out: raw }], language, voice, say, live, signal);
    if (speed !== 1) await run(["-i", raw, "-af", tempo(speed), ...CODEC.wav, out], say);
    else fs.renameSync(raw, out);
    return name;
  } finally {
    fs.rmSync(raw, { force: true });
  }
}

// ------------------------------------------------------------------ the voice of a video
const SPOKEN = path.join(FOLDER_STATE, "video-voices");
/** The sound of a WAV file (16 bits), one channel. */
export function wavOf(file: string): { rate: number; pcm: Int16Array } {
  const b = fs.readFileSync(file);
  let [at, rate, channels] = [12, 24000, 1];
  while (at + 8 <= b.length) {
    const id = b.toString("latin1", at, at + 4), n = b.readUInt32LE(at + 4);
    if (id === "fmt ") [channels, rate] = [b.readUInt16LE(at + 10), b.readUInt32LE(at + 12)];
    if (id === "data") {
      const all = b.subarray(at + 8, Math.min(b.length, at + 8 + n)), pcm = new Int16Array(Math.floor(all.length / 2 / channels));
      for (let i = 0; i < pcm.length; i++) pcm[i] = all.readInt16LE(i * 2 * channels);
      return { rate, pcm };
    }
    at += 8 + n + (n & 1);
  }
  throw new Error("this is not a WAV file");
}
/** What is said in the scenes, one WAV for each text (kept: a change of a scene says only that one again). */
export async function narrate(texts: string[], voice: string, say?: Say): Promise<{ files: string[]; who: string }> {
  const { plainSpeech, tongueOf, windowsVoice } = await import("./extras.ts");
  fs.mkdirSync(SPOKEN, { recursive: true });
  for (const f of fs.readdirSync(SPOKEN)) if (Date.now() - fs.statSync(path.join(SPOKEN, f)).mtimeMs > 60 * 86400_000) fs.rmSync(path.join(SPOKEN, f), { force: true });
  const lang = tongueOf(texts.join(" ")), own = POCKET[lang] && voice !== "windows";
  const items = texts.map((t) => ({ text: plainSpeech(t), out: path.join(SPOKEN, `${crypto.createHash("sha1").update(`${lang === "ar" && own ? "voxcpm2" : own ? "pocket" : "windows"} ${lang} ${own ? voiceOf(lang, voice) : ""} ${plainSpeech(t)}`).digest("hex").slice(0, 24)}.wav`) }));
  const files = items.map((x) => x.out), wanted = [...new Map(items.map((x) => [x.out, x])).values()].filter((x) => !fs.existsSync(x.out));
  let who = own ? voiceOf(lang, voice) : "Windows";
  if (wanted.length) {
    if (own) who = await pocketSays(wanted, lang, voice, say);
    else for (const [i, x] of wanted.entries()) {
      say?.(`speaking: ${i + 1}/${wanted.length}`);
      who = await windowsVoice(x.text, lang, x.out, 1);
    }
  }
  return { files, who };
}
/** The parts of a video in one file, with its music and its voice: the music goes down while the voice speaks. */
export async function joinVideo(o: { parts: string[]; out: string; dir: string; music?: Buffer; voice?: Array<{ file: string; at: number }>; seconds: number; subtitles?: string }, say?: Say) {
  const list = path.join(o.dir, "parts.txt"), args = ["-f", "concat", "-safe", "0", "-i", list], mix: string[] = [], maps = ["-map", "0:v:0"];
  fs.writeFileSync(list, o.parts.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
  let n = 1, music = "", voice = "";
  if (o.music) {
    fs.writeFileSync(path.join(o.dir, "music.aac"), o.music);
    args.push("-i", path.join(o.dir, "music.aac"));
    music = `${n++}:a`;
  }
  if (o.voice?.length) {
    const clips = o.voice.map((v) => ({ at: v.at, ...wavOf(v.file) })), rate = clips[0].rate, all = new Int16Array(Math.ceil(o.seconds * rate));
    for (const c of clips) for (let i = 0, k = Math.round(c.at * rate); i * c.rate < c.pcm.length * rate && k + i < all.length; i++) all[k + i] = c.pcm[Math.floor((i * c.rate) / rate)] ?? 0;
    fs.writeFileSync(path.join(o.dir, "voice.pcm"), Buffer.from(all.buffer));
    args.push("-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", path.join(o.dir, "voice.pcm"));
    voice = `${n++}:a`;
  }
  if (o.subtitles) args.push("-i", o.subtitles), n++;
  const same = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
  if (voice) mix.push(`[${voice}]loudnorm=I=-16:TP=-1.5:LRA=9,${same}${music ? ",asplit[v][k]" : "[o]"}`);
  if (voice && music) mix.push(`[${music}]${same},volume=0.55[m]`, "[m][k]sidechaincompress=threshold=0.015:ratio=9:attack=120:release=1100[d]", "[d][v]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=0[o]");
  if (voice) maps.push("-map", "[o]", "-c:a", "aac", "-b:a", "160k");
  else if (music) maps.push("-map", music, "-c:a", "copy");
  if (o.subtitles) maps.push("-map", `${n - 1}:s`, "-c:s", "mov_text");
  await run([...args, ...(mix.length ? ["-filter_complex", mix.join(";")] : []), ...maps, "-c:v", "copy", "-t", o.seconds.toFixed(3), "-movflags", "+faststart", o.out], say);
}

// ------------------------------------------------------------------ declarations
const str = (description: string, extra: object = {}) => ({ type: "string", description, ...extra });
const num = (description: string) => ({ type: "number", description });
const PATHS = { type: "array", items: { type: "string" }, description: "the sound or video files" };
const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
export const AUDIO_DECLARATIONS: any[] = [
  fn("transcribe_audio", "Write what is said in audio or video files, with the times (Arabic, Darija, French, English, Spanish). Can save it as text, Word or subtitles.",
    { paths: PATHS, pattern: str("or a pattern: *.mp3"), speakers: str("only if the user wants to know who speaks: true, or how many persons there are"), names: { type: "object", description: 'the names of the voices, once you know them from what is SAID in the recording, e.g. {"1": "…", "3": "…"}; the others keep their number (the recording is not heard again)' }, language: str("only if the user says that ALL of it is in one language; never when there are two (default: heard by itself, passage by passage)", { enum: ["arabic", "darija", "french", "english", "spanish"] }), voxtral: str("true only if the user asks for Voxtral (much slower)"), again: str("true only if the user says that the transcript is wrong and wants the recording heard again; without it a recording already heard is given at once"), save_as: str("also save: txt, docx (Word), srt or vtt (subtitles)", { enum: ["txt", "docx", "srt", "vtt"] }) }),
  fn("edit_audio", "Change sound files, or take the sound of a video: cut = keep a part, remove = take a part out, split, join, mix = music under a voice, convert, volume, speed, clean = the noise around a voice goes (speech, not music), separate = the voice and the music of a song in two files, remove_silence, info. Makes a new file.",
    { action: str("what to do", { enum: ["info", "cut", "remove", "split", "join", "mix", "convert", "volume", "speed", "clean", "separate", "remove_silence"] }), paths: PATHS, start: str('cut, remove: from, e.g. "1:30"'), end: str("cut, remove: to"), minutes: num("split: length of each part"), format: str("mp3, wav, m4a, ogg, opus, flac"), volume: num("percent: 150 = louder; mix: that of the music (20)"), speed: num("1.5 = faster"), filename: str("name of the new file") }, ["action", "paths"]),
];
export const AUDIO_TOOLS = AUDIO_DECLARATIONS.map((t) => t.function.name as string);
export const AUDIO_DISPLAY: Record<string, string> = { transcribe_audio: "Transcribe audio", edit_audio: "Edit audio" };
/** A request about sound (not one to hear a text). */
/** "Transcribe this" with a picture or a document attached: what is written on it, not a sound. A sound that is named stays one. */
export const notSound = (question: string, attached: Array<{ kind?: string }>) =>
  attached.length > 0 && !attached.some((a) => a.kind === "audio" || a.kind === "video")
  && !/\b(audios?|sounds?|songs?|music|musique|son|podcasts?|recordings?|enregistrements?|voice|voix|vid[ée]os?|mp[34]|wav|m4a|ogg|opus|flac|webm|mkv|mov)\b|تسجيل|الصوت|صوتي|أوديو|اوديو|فيديو|أغنية|موسيقى/i.test(question.replace(/\[[^\]]*\]/g, " "));
export const AUDIO_RE = /\b(vocals?|karaoke|instrumentals?|transcri\w*|retranscri\w*|subtitles?|sous[- ]titres?|audios?|podcasts?|recordings?|enregistrements?|voice (note|message|over)s?|mp3|wav|m4a|ogg|opus|flac)\b|تسجيل|كاريوكي|مقطع صوتي|ملف صوتي|الصوت|أوديو|اوديو|فرّ?غ|تفريغ/i;
