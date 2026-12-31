/**
 * The graphics card for the speech models. llama.cpp's Vulkan engine drives NVIDIA, AMD and Intel cards, and holds the engine of the
 * processor too. A card is used when it has the memory free, and after it has written a known clip rightly and quickly; the processor does the rest.
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, STATE } from "./config.ts";
import { WIN, cleanEnv, runProgram } from "./toolkit.ts";

export interface Card { id: string; name: string; total: number; free: number }
interface Kept { use: "auto" | "cpu"; cards: Record<string, { good: boolean; why: string }> }
const FILE = path.join(STATE, "speech-gpu.json");
/** What the last work used, for the settings. */
let last = "";
export const setLast = (text: string) => (last = text);


function kept(): Kept {
  try {
    const k = JSON.parse(fs.readFileSync(FILE, "utf-8"));
    return { use: k.use === "cpu" ? "cpu" : "auto", cards: k.cards && typeof k.cards === "object" ? k.cards : {} };
  } catch {
    return { use: "auto", cards: {} };
  }
}
function keep(k: Kept) {
  try {
    fs.mkdirSync(STATE, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(k, null, 1));
  } catch {
    /* tried again the next time */
  }
}
/** NABIH_SPEECH_GPU=off: never. NABIH_SPEECH_GPU=always: whatever its speed. */
const forced = () => String(process.env.NABIH_SPEECH_GPU ?? "").toLowerCase();
export const wantsCard = () => forced() !== "off" && (forced() === "always" || kept().use === "auto");
export const verdict = (c: Card) => kept().cards[c.name];
export function judge(c: Card, good: boolean, why = "") {
  const k = kept();
  k.cards[c.name] = { good, why };
  keep(k);
}
/** On again: a card that failed is tried again. */
export const chooseCard = (use: "auto" | "cpu") => keep({ use, cards: use === "auto" ? Object.fromEntries(Object.entries(kept().cards).filter(([, v]) => v.good)) : kept().cards });

const run = (exe: string, args: string[], seconds: number) => runProgram(exe, args, { cwd: path.dirname(path.isAbsolute(exe) ? exe : process.execPath), env: { ...cleanEnv(), ...(process.env.GGML_VK_VISIBLE_DEVICES ? { GGML_VK_VISIBLE_DEVICES: process.env.GGML_VK_VISIBLE_DEVICES } : {}) }, seconds });
/** A card with its own memory, by its name; the others are in the processor and share the memory of the computer. */
const REAL = /nvidia|geforce|\brtx|\bgtx|quadro|tesla|radeon (rx|pro)|\barc(\(tm\))? (pro )?[ab]\d/i;
export const isReal = (c: Card) => REAL.test(c.name);
export const readCards = (text: string): Card[] => [...text.matchAll(/^\s*((?:Vulkan|CUDA|Metal|MTL|ROCm|SYCL)\d+): (.+) \((\d+) MiB, (\d+) MiB free\)\s*$/gim)].map((m) => ({ id: m[1], name: m[2].trim(), total: Number(m[3]), free: Number(m[4]) }));

export function nvidiaTool() {
  const own = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "nvidia-smi.exe");
  return WIN && fs.existsSync(own) ? own : "nvidia-smi";
}
/** The best card of this computer, with the memory it has free now. */
export async function findCard(bin: string): Promise<Card | null> {
  const r = await run(bin, ["--list-devices"], 20).catch(() => null);
  const cards = readCards(`${r?.out ?? ""}\n${r?.err ?? ""}`).sort((a, b) => Number(isReal(b)) - Number(isReal(a)) || b.total - a.total);
  const best = cards[0];
  if (!best) return null;
  // Windows tells each program what it may have, not what the others hold: NVIDIA's own tool knows.
  if (/nvidia|geforce/i.test(best.name)) {
    const s = await run(nvidiaTool(), ["--query-gpu=name,memory.free", "--format=csv,noheader,nounits"], 8).catch(() => null);
    for (const l of (s?.out ?? "").split("\n")) {
      const [name, free] = l.split(/,\s*(?=\d+\s*$)/);
      if (free && best.name.toLowerCase().includes(name.trim().toLowerCase())) best.free = Math.min(best.free, Number(free));
    }
  }
  return best;
}

/** NVIDIA's own tool: how much the card works now (0 to 100). null: it cannot be known. */
export async function cardLoad(c: Card): Promise<number | null> {
  if (!/nvidia|geforce/i.test(c.name)) return null;
  const s = await run(nvidiaTool(), ["--query-gpu=name,utilization.gpu", "--format=csv,noheader,nounits"], 8).catch(() => null);
  for (const l of (s?.out ?? "").split("\n")) {
    const [name, load] = l.split(/,\s*(?=\d+\s*$)/);
    if (load && c.name.toLowerCase().includes(name.trim().toLowerCase())) return Number(load);
  }
  return null;
}
/** The work wanted on the card, in percent: the computer stays usable. */
const MOST = 80;
/**
 * How many pieces to hear at the same time. A full card is not a quick card: one more is kept only when the recording really goes
 * quicker with it (15 %) and the card stays near the work wanted. Else back to what was best, and it stays there.
 */
export function pace(most: number) {
  let want = 1, best = 0, settled = most < 2, skip = 1, heard = 0, seconds = 0, from = 0, loads: number[] = [];
  const next = (n: number, now: number) => { want = n, skip = n, heard = 0, seconds = 0, from = now, loads = []; };
  return {
    get want() { return want; },
    get settled() { return settled; },
    load(l: number) { loads.push(l); },
    /** A piece is heard: its length, and the time now (seconds). */
    done(length: number, now: number) {
      if (settled) return;
      // Those begun before the change say nothing about it.
      if (skip > 0) { if (!--skip) from = now; return; }
      heard++, seconds += length;
      if (heard < Math.max(6, want * 3)) return;
      const speed = seconds / Math.max(0.001, now - from), load = loads.length ? loads.reduce((x, y) => x + y, 0) / loads.length : 0;
      if (want > 1 && (speed < best * 1.15 || load > MOST + 5)) return (settled = true), next(want - 1, now);
      best = speed;
      if (want >= most || load > MOST) settled = true; else next(want + 1, now);
    },
  };
}

/** Two clips whose words are known: the first one also prepares the card, the second one is timed. */
export async function tryCard(listen: (clip: Buffer) => Promise<string>): Promise<string> {
  const clip = (n: string) => fs.readFileSync(path.join(DATA_DIR, "voices", `${n}.mp3`));
  const wrong = (text: string) => ["تحية طيبة", "بهذا الطلب", "الزيادة في الأجر"].some((w) => !text.includes(w));
  if (wrong(await listen(clip("arabic-man")))) return "it writes wrong words";
  const t = Date.now(), text = await listen(clip("arabic-woman")), s = (Date.now() - t) / 1000;
  if (wrong(text)) return "it writes wrong words";
  // 11 s of speech. A processor takes 2 to 3 s; a card in the processor often takes longer.
  return s > 1.5 && forced() !== "always" ? `it is not quicker than the processor (${s.toFixed(1)} s for 11 s of speech)` : "";
}

export async function gpuState(bin: string | null) {
  const card = bin ? await findCard(bin) : null, v = card ? verdict(card) : undefined;
  return { engine: Boolean(bin), use: wantsCard() ? "auto" : "cpu", card: card?.name ?? "", total: card?.total ?? 0, free: card?.free ?? 0, good: v ? v.good : null, why: v?.why ?? "", last };
}
