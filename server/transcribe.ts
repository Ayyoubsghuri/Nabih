/**
 * Speech to text for voice notes and audio / video files, fully local after the first download.
 *
 * In the desktop app, darija.ts: fihrIA, which is quick and writes French, Arabic and Darija as they follow each other;
 * Voxtral (Mistral AI), about ten times slower, when the user asks for it. Whisper (OpenAI, Apache 2.0) only where the
 * engine of the app is missing (Nabih started from its source): it invents words where nobody speaks.
 * The models are downloaded once into the work folder; transcripts are cached by audio hash, because
 * every chat request sends the whole conversation again.
 */
import { heard } from "./fileAsk.ts";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { STATE } from "./config.ts";
import { listenTo, llamaServer, pieces, voxtralFits } from "./darija.ts";
import { fetchFiles } from "./downloads.ts";

const LARGE = "onnx-community/whisper-large-v3-ONNX";
const LARGE_URL = `https://huggingface.co/${LARGE}/resolve/3b6257ad5e67aa523c7c07f4fea04d445eecc4a6`;
const LARGE_FILES = [
  { name: "config.json", size: 1288, sha256: "a306bdf86d5f79595082755649214d8ba2b4e2cb2a7c124c6325c3acb7abf303" },
  { name: "generation_config.json", size: 3896, sha256: "33ff6901e35fd6ff9d7ac219a7c88118d383dac59f4a48c1bca46b86a11e20c9" },
  { name: "preprocessor_config.json", size: 340, sha256: "7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711" },
  { name: "tokenizer.json", size: 3930645, sha256: "5c1bf30c9e716e1477bedef846b01be0013daecb89e9e3ef7ab89b23c178df1b" },
  { name: "tokenizer_config.json", size: 282873, sha256: "3c75940dfce3a294fca7041a5faff011677f1b68fa85e47511bb8cf6dccaded6" },
  { name: "onnx/encoder_model_q4.onnx", size: 424915933, sha256: "0042c87ca689b2503689d2ec2d6c0a0d9bb8ead5cbe5180ff70fbbf0b21f4902" },
  { name: "onnx/decoder_model_merged_q4.onnx", size: 797258751, sha256: "d02d5453f8dd09f7c5d34cb0c7432131c4e151f4797387282a59ad82db388655" },
];
/** Another Whisper of Hugging Face, by its name. */
const OTHER = process.env.NABIH_WHISPER_MODEL;
export const CACHE = path.join(STATE, "transcripts");
const MODELS = path.join(STATE, "models");
const RATE = 16000;
/** The longest voice note. A file is heard to its end, up to six hours. */
const MAX_SECONDS = 15 * 60, MAX_FILE = 6 * 3600;

type Heard = { text?: string; chunks?: Array<{ timestamp: [number, number | null]; text: string }> };
type Asr = ((audio: Float32Array, opts: Record<string, unknown>) => Promise<Heard | Heard[]>) & { dispose?: () => Promise<unknown> };
let asrPromise: Promise<Asr> | null = null;

async function loadAsr(onStatus: (s: string) => void): Promise<Asr> {
  if (!asrPromise) {
    asrPromise = (async () => {
      if (!OTHER) {
        let shown = -5;
        await fetchFiles(LARGE_FILES.map((f) => ({ ...f, url: `${LARGE_URL}/${f.name}` })), path.join(MODELS, LARGE), "the speech model", (pct) => {
          if (pct < shown + 5) return;
          shown = pct;
          onStatus(`downloading the speech model (1.2 GB, first time only): ${pct}%`);
        }, () => onStatus("checking the speech model…"));
      }
      onStatus("starting the speech model…");
      const t = await import("@huggingface/transformers");
      t.env.cacheDir = MODELS;
      t.env.allowLocalModels = true;
      t.env.localModelPath = MODELS;
      const asr = await t.pipeline("automatic-speech-recognition", OTHER || LARGE, { dtype: OTHER ? "q8" : { encoder_model: "q4", decoder_model_merged: "q4" }, device: "cpu", local_files_only: !OTHER } as any);
      return asr as unknown as Asr;
    })();
    asrPromise.catch(() => (asrPromise = null)); // try again next time (e.g. no internet the first time)
  }
  return asrPromise;
}
let idle: NodeJS.Timeout | undefined;
let busy = 0;
/** Its memory (about 2 GB) is given back when nothing is heard for five minutes. */
function rest() {
  if (--busy) return;
  idle = setTimeout(() => {
    const old = asrPromise;
    asrPromise = null;
    void old?.then((x) => x.dispose?.()).catch(() => {});
  }, 5 * 60_000);
  idle.unref();
}

/** Languages spoken here (Darija and Tamazight speakers' Arabic are heard as Arabic). */
const LANGUAGES = { ar: "arabic", fr: "french", en: "english", es: "spanish" } as const;

/**
 * The library takes everything for English unless told: ask Whisper itself, by its first step, which language it hears.
 */
async function detectLanguage(asr: any, audio: Float32Array): Promise<string> {
  try {
    const { Tensor } = await import("@huggingface/transformers");
    // From the first word on: a recording often starts with a silence.
    let start = 0;
    while (start < audio.length && Math.abs(audio[start]) < 0.1) start++;
    const from = Math.max(0, Math.min(start - 3200, audio.length - 16000));
    const inputs = await asr.processor(audio.subarray(from, from + 30 * 16000));
    const sot = BigInt(asr.model.generation_config?.decoder_start_token_id ?? asr.model.config.decoder_start_token_id);
    const { logits } = await asr.model({ ...inputs, decoder_input_ids: new Tensor("int64", BigInt64Array.from([sot]), [1, 1]) });
    const ids = asr.model.generation_config.lang_to_id as Record<string, number>;
    let best = "ar";
    for (const l of Object.keys(LANGUAGES)) if (logits.data[ids[`<|${l}|>`]] > logits.data[ids[`<|${best}|>`]]) best = l;
    return LANGUAGES[best as keyof typeof LANGUAGES];
  } catch {
    return "arabic";
  }
}

/** 16-bit little-endian PCM (base64) → float samples in [-1, 1]. */
export function pcmToFloat(b64: string): Float32Array {
  const buf = Buffer.from(b64, "base64");
  const n = Math.min(Math.floor(buf.length / 2), MAX_SECONDS * 16000);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(i * 2) / 32768;
  return out;
}

/** One stretch of speech, in seconds from the start. */
export interface Said { from: number; to: number; text: string; who?: string }
/** One person speaking, in seconds. */
export interface Turn { from: number; to: number; who: string }
export interface Transcript {
  text: string;
  seconds: number;
  cached: boolean;
  said: Said[];
  language: string;
  /** Both languages, when French and Arabic are in one recording. */
  languages?: string;
  /** A document, not a recording: from and to are its pages ("p."), slides or pieces ("§"). */
  doc?: "p." | "slide" | "§";
}

/** Words of Darija that standard Arabic does not have. */
const DARIJA = /(?<!\p{L})(ديال\p{L}*|دیال\p{L}*|واش|بزاف|دابا|داك|هاد|هادي|هادشي|علاش|كيفاش|فين|شنو|غادي|غاد|ماشي|راه|راني|حيت|باش|بغيت|بغينا|كاين|كاينة|ماكاينش|خاصنا|خاصك|خاص[ةه]?ا?|دير|نديرو|كن?دير\p{L}*|مزيان|شوية|ليا|معايا|هاكا|هاكدا|ما\p{L}{2,}ش)(?!\p{L})/gu;
export const isDarija = (text: string) => {
  const n = (text.match(DARIJA) ?? []).length, words = text.split(/\s+/).length;
  return n >= 1 && n / words > 0.04;
};
/** Said again and again over noise or music: Whisper invents it. */
const once = (t: string) => t.replace(/(\S+(?:\s+\S+){0,7}?)(?:\s+\1){3,}/gu, "$1").replace(/\s+/g, " ").trim();

async function whisper(audio: Float32Array, asked: string | undefined, onStatus: (s: string) => void, parts: Float32Array[]): Promise<{ said: Said[]; language: string }> {
  clearTimeout(idle);
  busy++;
  try {
    let asr: Asr;
    try {
      asr = await loadAsr(onStatus);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(
        /fetch|network|ENOTFOUND|ECONN|getaddrinfo|Could not locate/i.test(msg)
          ? "the speech model could not be downloaded (an internet connection is needed the first time only)"
          : `the speech model could not be loaded: ${msg.slice(0, 200)}`
      );
    }
    const language = asked ?? (parts.length ? await detectLanguage(asr, parts.find((p) => p.length > 3 * RATE) ?? parts[0]) : "arabic");
    const said: Said[] = [];
    for (const [i, p] of parts.entries()) {
      const start = (p.byteOffset - audio.byteOffset) / 4 / RATE;
      onStatus(`listening (${language})${parts.length > 1 ? `: ${Math.round((100 * i) / parts.length)}%` : "…"}`);
      const r = await asr(p, { task: "transcribe", language, return_timestamps: true });
      for (const x of (Array.isArray(r) ? r : [r]).flatMap((y) => (y.chunks?.length ? y.chunks : [{ timestamp: [0, null] as [number, null], text: y.text ?? "" }]))) {
        const text = once(x.text);
        if (/[\p{L}\p{N}]/u.test(text)) said.push({ from: start + (x.timestamp[0] ?? 0), to: start + Math.min(p.length / RATE, x.timestamp[1] ?? p.length / RATE), text });
      }
    }
    return { said, language };
  } finally {
    rest();
  }
}

/** Where each sentence of a piece is: the model of Darija does not say it, the length of the text does (about). */
function spread(from: number, to: number, text: string): Said[] {
  const lines = text.split(/(?<=[.!?؟…])\s+/).flatMap((l) => l.match(/\S+(?:\s+\S+){0,13}/g) ?? []);
  const all = lines.reduce((n, l) => n + l.length, 0) || 1;
  let at = from;
  return lines.map((l) => ({ from: at, to: (at += ((to - from) * l.length) / all), text: l }));
}

/** What is said in this sound (16 kHz mono, -1 to 1). note: a voice note, for the model of Darija first. */
export async function transcribeSamples(audio: Float32Array, o: { language?: unknown; note?: boolean; voxtral?: boolean; again?: boolean; turns?: Turn[]; onStatus?: (s: string) => void } = {}): Promise<Transcript> {
  const onStatus = o.onStatus ?? (() => {});
  const seconds = Math.round(audio.length / RATE);
  if (audio.length < RATE / 2) throw new Error("the audio is empty or too short");
  if (seconds > MAX_FILE) throw new Error("the recording is longer than six hours: split it first (edit_audio, split)");
  const said = String(o.language ?? "").toLowerCase();
  const asked = said === "darija" ? "darija" : (Object.entries(LANGUAGES).find(([k, v]) => said === k || said === v)?.[1] as string | undefined);
  const hash = crypto.createHash("sha1").update(`v11 ${asked ?? ""} ${Boolean(o.note)} ${Boolean(o.voxtral)} ${o.turns ? JSON.stringify(o.turns) : ""} ${OTHER ?? ""}`).update(new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength)).digest("hex");
  const cacheFile = path.join(CACHE, `${hash}.json`);
  if (!o.again) try {
    return { ...(JSON.parse(fs.readFileSync(cacheFile, "utf-8")) as Transcript), cached: true };
  } catch {
    /* not heard before */
  }
  // Silence check: nothing to transcribe if the recording is (almost) silent.
  let peak = 0;
  for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(audio[i]));
  if (peak < 0.003) throw new Error("the recording is silent: the microphone is muted, or it is not the right one");
  // A quiet microphone is made louder before the transcription.
  if (peak < 0.5) audio = audio.map((v) => Math.max(-1, Math.min(1, v * Math.min(30, 0.8 / peak))));

  // With the speakers known, each turn is heard by itself: what each one says is never mixed.
  const at = (t: number) => Math.max(0, Math.min(audio.length, Math.round(t * RATE)));
  const cut = (longest: number) => (o.turns?.length ? o.turns.flatMap((t) => pieces(audio.subarray(at(t.from - 0.15), at(t.to + 0.15)), longest)) : pieces(audio, longest));
  let got: { said: Said[]; language: string; languages?: string };
  if (llamaServer() && !OTHER) {
    const run = async (which: "fihria" | "arabic" | "voxtral", parts: Float32Array[], about = "") => ((await listenTo(audio, (m) => onStatus(about ? `${about}: ${m}` : m), parts, which, o.again)) ?? []).flatMap((x) => spread(x.from, x.to, x.text));
    const letters = (text: string) => ({ arabic: (text.match(/[\u0600-\u06ff]/g) ?? []).length, latin: (text.match(/\p{Script=Latin}/gu) ?? []).length });
    const arabicOf = (text: string) => (isDarija(text) ? "darija" : "arabic");
    let said: Said[];
    // Other languages than French and Arabic: the quick model is not made for them.
    if (!(o.voxtral || asked === "english" || asked === "spanish") || !voxtralFits()) {
      said = await run("fihria", cut(o.note ? 28 : 12));
      const n = letters(said.map((x) => x.text).join(" ")), both = Math.min(n.arabic, n.latin) > 0.1 * (n.arabic + n.latin);
      const arabic = arabicOf(said.filter((x) => letters(x.text).arabic).map((x) => x.text).join(" ")), main = n.arabic > n.latin ? arabic : "french";
      got = { said, language: asked && asked !== "arabic" ? asked : main, languages: !asked && both ? (main === "french" ? `french and ${arabic}` : `${arabic} and french`) : undefined };
    } else {
      const parts = cut(6), start = (p: Float32Array) => (p.byteOffset - audio.byteOffset) / 4 / RATE;
      const inside = (list: Said[], p: Float32Array) => list.filter((x) => x.from >= start(p) - 0.01 && x.from < start(p) + p.length / RATE - 0.01);
      // French and Arabic follow each other in one recording: the quick model hears all of it, and each passage goes to the model of its language.
      const quick = asked ? [] : await run("fihria", parts, "which languages are spoken");
      const before = asked === "arabic" || asked === "darija";
      const isArabic: boolean[] = [], mixed = new Set<Float32Array>();
      for (const p of parts) {
        const n = letters(inside(quick, p).map((x) => x.text).join(" "));
        // Both languages in one passage: Voxtral loses one of them, the quick model writes both. Nothing heard: as the passage before.
        if (Math.min(n.arabic, n.latin) > 0.15 * (n.arabic + n.latin)) mixed.add(p);
        isArabic.push(asked ? before : n.arabic + n.latin < 4 ? (isArabic.at(-1) ?? false) : n.arabic > 0.15 * (n.arabic + n.latin));
      }
      const long = { arabic: 0, french: 0 };
      parts.forEach((p, i) => (long[isArabic[i] ? "arabic" : "french"] += p.length / RATE));
      if (!asked) onStatus(long.arabic && long.french ? `${Math.round(long.french / 60) || "<1"} min in French, ${Math.round(long.arabic / 60) || "<1"} min in Arabic` : `the recording is in ${long.arabic ? "Arabic" : "French"}`);
      said = [...mixed].flatMap((p) => inside(quick, p));
      const arabicSaid: Said[] = [...said];
      for (const which of ["arabic", "voxtral"] as const) {
        const mine = parts.filter((p, i) => isArabic[i] === (which === "arabic") && !mixed.has(p));
        if (!mine.length) continue;
        const best = await run(which, mine, which === "arabic" ? "Arabic" : asked ? "" : "French").catch((e) => (onStatus(`${e?.message ?? e}: the quick model writes it…`), null));
        const spare = best || !asked ? quick : await run("fihria", mine);
        // Where Voxtral wrote nothing, what the quick model heard is kept.
        const now = mine.flatMap((p) => { const x = inside(best ?? [], p); return x.length ? x : inside(spare, p); });
        said.push(...now);
        if (which === "arabic") arabicSaid.push(...now);
      }
      said.sort((x, y) => x.from - y.from);
      const arabic = arabicOf(arabicSaid.map((x) => x.text).join(" "));
      const main = asked && asked !== "arabic" ? asked : long.arabic > long.french ? arabic : "french";
      got = { said, language: main, languages: !asked && long.arabic && long.french ? (main === "french" ? `french and ${arabic}` : `${arabic} and french`) : undefined };
    }
  } else got = await whisper(audio, asked === "darija" ? "arabic" : asked, onStatus, cut(28));
  for (const x of got.said) x.who = o.turns?.find((t) => (x.from + x.to) / 2 < t.to + 0.15)?.who;
  const text = heard(got.said.map((x) => x.text).join(" ").replace(/\s+/g, " ").trim());
  if (!text) throw new Error("no speech was recognised in the audio");
  const out: Transcript = { text, seconds, cached: false, ...got };
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(out));
  // The pieces of long recordings are kept for a stop in the middle only.
  try { for (const f of fs.readdirSync(path.join(STATE, "heard"))) { const p = path.join(STATE, "heard", f); if (Date.now() - fs.statSync(p).mtimeMs > 7 * 86_400_000) fs.rmSync(p, { force: true }); } } catch { /* none */ }
  return out;
}

/** Transcribe 16 kHz mono PCM (base64 of 16-bit samples). Throws with a readable message on failure. */
export const transcribePcm = (pcm16k: string, onStatus: (s: string) => void = () => {}, note = true): Promise<Transcript> => transcribeSamples(pcmToFloat(pcm16k), { note, onStatus });
