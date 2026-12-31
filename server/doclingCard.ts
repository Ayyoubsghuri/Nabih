/**
 * Docling on an NVIDIA card: PyTorch and ONNX Runtime made for the card, in a folder of their own beside Docling. The ones for the
 * processor stay where they are: when the card, its driver or its memory do not do, Docling reads as before.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chatOnCard, dropChat } from "./darija.ts";
import { fetchFiles, type Wanted } from "./downloads.ts";
import { nvidiaTool } from "./gpu.ts";
import { cleanEnv, runProgram } from "./toolkit.ts";

const VERSION = "2.14.1-cu130-1";
/** The first driver of NVIDIA that knows CUDA 13. */
const DRIVER = 580;
/** What Docling takes on the card while it reads, with some margin (MiB). */
const NEEDS = 2000;
const TORCH = "https://download-r2.pytorch.org/whl/cu130";
export const CARD_FILES: Wanted[] = [
  { url: `${TORCH}/torch-2.14.1%2Bcu130-cp312-cp312-win_amd64.whl`, name: "torch-2.14.1+cu130-cp312-cp312-win_amd64.whl", size: 1990608063, sha256: "0a09031e93632d14ef49553acd6211ece3ae9cdc0969a369b8c24e3cc4d15be9" },
  { url: `${TORCH}/torchvision-0.29.1%2Bcu130-cp312-cp312-win_amd64.whl`, name: "torchvision-0.29.1+cu130-cp312-cp312-win_amd64.whl", size: 6566385, sha256: "14d3195e5e657fef46d08de0d3470da03a983fa383d8aa279e36e47e95d991c6" },
  { url: "https://files.pythonhosted.org/packages/ee/3b/6ce3c2548db5f8f3e639373640fa7f7fcdbcbce7b754971c0b293ab105b5/onnxruntime_gpu-1.32.0-cp312-cp312-win_amd64.whl", name: "onnxruntime_gpu-1.32.0-cp312-cp312-win_amd64.whl", size: 157765830, sha256: "d8bc5d7668872889d605c1e7253581e021db7dea41a142ad2ab78d6d96f3f289" },
];

export interface Nvidia { name: string; total: number; free: number; driver: string }
/** The NVIDIA card with the most memory, as its own tool tells it. */
export async function nvidiaCard(): Promise<Nvidia | null> {
  const r = await runProgram(nvidiaTool(), ["--query-gpu=memory.total,memory.free,driver_version,name", "--format=csv,noheader,nounits"], { cwd: path.dirname(process.execPath), env: cleanEnv(), seconds: 8 }).catch(() => null);
  const all = (r?.out ?? "").split("\n").map((l) => l.trim().match(/^(\d+),\s*(\d+),\s*([\d.]+),\s*(.+)$/)).filter((m) => m !== null).map((m) => ({ total: Number(m[1]), free: Number(m[2]), driver: m[3], name: m[4] }));
  return all.sort((a, b) => b.total - a.total)[0] ?? null;
}
const cannot = (c: Nvidia | null) => (!c ? "no NVIDIA card was found" : parseInt(c.driver) < DRIVER ? `the driver of ${c.name} is too old (${c.driver}): update it to ${DRIVER} or newer on nvidia.com, then try again` : c.total < NEEDS + 500 ? `${c.name} has too little memory` : "");

export interface Place { home: string; python: string; uv: string; reader: string; env: () => Record<string, string> }
const dirOf = (home: string) => path.join(home, "card");
const noteOf = (home: string) => path.join(home, "card.json");
const note = (home: string): { version?: string; good?: boolean; why?: string } => { try { return JSON.parse(fs.readFileSync(noteOf(home), "utf-8")); } catch { return {}; } };
let step = "", failed = "", working: Promise<void> | null = null, last = "", broken = "";

/** Its own choice: "processor" for the transcriptions says nothing of the PDF files. NABIH_SPEECH_GPU=off: no card for anything. */
const wanted = () => String(process.env.NABIH_SPEECH_GPU ?? "").toLowerCase() !== "off";
/** The folder to read with, when the card can be used. */
export const cardFolder = (home: string) => (!broken && wanted() && note(home).version === VERSION && (note(home).good || process.env.NABIH_DOCLING_CARD_TEST) ? dirOf(home) : "");
/** It made the reader stop: not again until Nabih is opened again. */
export const cardBroke = (why: string) => { broken = why, last = `on the processor: ${why}`; };
export const setCardLast = (s: string) => { last = s; };

let seen: { at: number; card: Nvidia | null } | null = null;
export async function cardState(home: string) {
  if (!seen || Date.now() - seen.at > 60_000) seen = { at: Date.now(), card: process.platform === "win32" ? await nvidiaCard() : null };
  const n = note(home), have = n.version === VERSION;
  return { card: seen.card?.name ?? "", status: working ? "installing" : have ? (n.good ? "ready" : "bad") : "no", step, error: failed || (have && !n.good ? n.why ?? "" : "") || broken, last };
}

/** Does it really work on the card? */
const check = (p: Place) => new Promise<{ good: boolean; why: string }>((ok) => {
  const c = spawn(p.python, ["-I", p.reader, "--card"], { env: { ...p.env(), NABIH_DOCLING_CARD: dirOf(p.home) }, cwd: p.home, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: 240_000 });
  let out = "", err = "";
  c.stdout.on("data", (d) => (out += d));
  c.stderr.on("data", (d) => (err = (err + d).slice(-800)));
  c.on("error", (e) => ok({ good: false, why: e.message }));
  c.on("close", (code) => { try { ok(JSON.parse(out.trim().split("\n").pop()!)); } catch { ok({ good: false, why: err.trim().split("\n").pop()?.slice(0, 200) || `stopped (${code})` }); } });
});

async function install(p: Place, anyway: boolean) {
  seen = null, broken = "";
  const bad = cannot(await nvidiaCard());
  if (bad && !anyway) throw new Error(bad);
  const dir = dirOf(p.home), store = path.join(p.home, "card-download");
  if (note(p.home).version !== VERSION || !fs.existsSync(dir)) {
    const free = fs.statfsSync(p.home);
    if (free.bavail * free.bsize < 7e9) throw new Error("7 GB of free disk space are needed during the installation (3.5 GB stay used)");
    fs.rmSync(noteOf(p.home), { force: true });
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    await fetchFiles(CARD_FILES, store, "Docling for the graphics card", (n) => (step = `downloading (2.2 GB, one time): ${n}%`), () => (step = "checking the download…"));
    step = "installing…";
    const r = await runProgram(p.uv, ["pip", "install", "--python", p.python, "--target", dir, "--no-deps", "--offline", "--no-config", "--no-progress", "--cache-dir", path.join(store, "cache"), ...CARD_FILES.map((f) => path.join(store, f.name))], { cwd: p.home, env: p.env(), seconds: 1200 });
    if (r.code !== 0) throw new Error((r.err || r.out).trim().split("\n").slice(-3).join(" ").slice(0, 400) || `stopped (${r.code})`);
    fs.rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  step = "trying it on the card…";
  const t = await check(p);
  fs.writeFileSync(noteOf(p.home), JSON.stringify({ version: VERSION, ...t }));
  if (!t.good && !anyway) throw new Error(t.why);
}
/** Once at a time; anyway: also without a card (the test of the Windows build). */
export function installCard(p: Place, anyway = false): Promise<void> {
  working ??= install(p, anyway).then(() => { failed = ""; }, (e) => { failed = e instanceof Error ? e.message : String(e); throw e; }).finally(() => (working = null));
  working.catch(() => {});
  return working;
}
export function removeCard(home: string) {
  if (working) throw new Error("it is being installed: try again when it is finished");
  failed = "", last = "";
  for (const d of ["card.json", "card", "card-download"]) fs.rmSync(path.join(home, d), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

/** The card when it has room now; the chat model waits outside meanwhile (Ollama takes it back at its next answer). why: said while it reads. */
export async function readOn(home: string, onStatus?: (s: string) => void): Promise<{ device: "cuda" | "cpu"; why: string }> {
  const no = (why: string) => ((last = why ? `on the processor: ${why}` : ""), { device: "cpu" as const, why });
  if (!cardFolder(home)) {
    if (broken) return no(broken);
    // Only the Windows app has its libraries; another card, or none, is nothing to speak of.
    if (process.platform !== "win32" || !wanted()) return no("");
    const { card, status, error } = await cardState(home);
    return no(!card ? "" : status === "installing" ? "the graphics card is being set up" : status === "bad" || error ? `the graphics card could not be set up: ${error}` : `${card} is not set up for it yet: Customize → Docling on the graphics card → Install`);
  }
  let c = await nvidiaCard();
  if (c && c.free < NEEDS) {
    const chat = await chatOnCard();
    if (chat.length) {
      onStatus?.("making room on the graphics card…");
      await dropChat(chat);
      for (const end = Date.now() + 15_000; c && c.free < NEEDS && Date.now() < end; c = await nvidiaCard()) await new Promise((r) => setTimeout(r, 400));
    }
  }
  if (process.env.NABIH_DOCLING_CARD_TEST || (c && c.free >= NEEDS)) return (last = `on ${c?.name}`), { device: "cuda", why: "" };
  return no(c ? `${c.name} had only ${(c.free / 1024).toFixed(1)} GB free, ${(NEEDS / 1024).toFixed(1)} are needed` : "the card did not answer");
}
