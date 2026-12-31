/**
 * The engine of the local models, as the user chooses: Ollama, or llama.cpp's own llama-server, which comes with the app (bin/llama).
 * llama.cpp runs the very files that Ollama downloaded: nothing is downloaded twice, and Ollama still lists, adds and removes models.
 * What it cannot run goes to Ollama, and the settings say why.
 */
import { type ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { NUM_CTX, OLLAMA_HOST, STATE } from "./config.ts";
import { dropChat, llamaServer } from "./darija.ts";
import { patientPost } from "./post.ts";

export type EngineName = "ollama" | "llama";
const FILE = path.join(STATE, "engine.json");
/** Read each time: the window and the cmd are two programs with one choice. */
export function engineName(): EngineName {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf-8")).use === "llama" ? "llama" : "ollama";
  } catch {
    return "ollama";
  }
}
const local = () => /^https?:\/\/(127\.|localhost|\[::1\])/i.test(OLLAMA_HOST);
const byLlama = () => engineName() === "llama" && local() && Boolean(llamaServer());

export async function chooseEngine(use: EngineName): Promise<void> {
  refused.clear();
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ use }));
  // The memory of the one that is left goes to the other.
  if (use === "ollama") await stopLlama();
  else if (local() && llamaServer()) await emptyOllama();
}

// ------------------------------------------------------------------ the files of Ollama
interface Files { model: string; eyes?: string; extra: string[]; params: Record<string, unknown> }
/** Ollama lets its models go, on the card or in the memory of the computer: two copies of a big one do not fit. Only what is really gone counts. */
async function emptyOllama(): Promise<void> {
  const held = async (): Promise<string[]> => ((await fetch(`${OLLAMA_HOST}/api/ps`, { signal: AbortSignal.timeout(3000) }).then((x) => x.json()).catch(() => null)) as any)?.models?.map((m: any) => String(m.name ?? m.model)) ?? [];
  const list = await held();
  if (!list.length) return;
  await dropChat(list.map((name) => ({ name })));
  for (const t = Date.now() + 10_000; Date.now() < t && (await held()).length; ) await pause(200);
}
/** What Ollama wrote about a model: its files, and the settings that come with it. */
export function readModelfile(text: string, parameters = ""): Omit<Files, "eyes"> & { froms: string[] } {
  const paths = (word: string) => [...text.matchAll(new RegExp(`^${word}\\s+(.+?)\\s*$`, "gim"))].map((m) => m[1].replace(/^"(.*)"$/, "$1")).filter((p) => path.isAbsolute(p) || /^[a-z]:[\\/]/i.test(p));
  const froms = paths("FROM"), params: Record<string, unknown> = {};
  for (const l of parameters.split("\n")) {
    const m = /^\s*(\w+)\s+(.+?)\s*$/.exec(l);
    if (!m) continue;
    const v = m[2].replace(/^"(.*)"$/, "$1");
    if (m[1] === "stop") params.stop = [...((params.stop as string[]) ?? []), v];
    else if (Number.isFinite(Number(v))) params[m[1]] = Number(v);
  }
  return { model: froms[0] ?? "", froms, extra: paths("ADAPTER"), params };
}
/** Is a text written in the facts at the head of the file? They come before the gigabytes of the model, after the list of its words. */
function headHas(file: string, what: string): boolean {
  const fd = fs.openSync(file, "r"), want = Buffer.from(what);
  try {
    const step = 4 * 1024 * 1024, b = Buffer.alloc(step + want.length);
    for (let at = 0; at < 64 * 1024 * 1024; at += step) {
      const n = fs.readSync(fd, b, 0, b.length, at);
      if (b.subarray(0, n).includes(want)) return true;
      if (n < b.length) return false;
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}
/** A model that llama.cpp cannot run, and why. */
const refused = new Map<string, string>();
class Refused extends Error {}
async function filesOf(name: string): Promise<Files> {
  const r = await fetch(`${OLLAMA_HOST}/api/show`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(8000) });
  const o: any = r.ok ? await r.json() : null;
  if (!o) throw new Error("Ollama does not know this model");
  const got = readModelfile(String(o.modelfile ?? ""), String(o.parameters ?? ""));
  if (!got.model || !fs.existsSync(got.model)) throw new Refused("its file is not on this computer, or Nabih may not read it");
  if (!headHas(got.model, "tokenizer.chat_template")) throw new Refused("its file does not say how a conversation is written: only Ollama knows it");
  const eyes = got.froms.slice(1).find((f) => fs.existsSync(f));
  if (!eyes && Array.isArray(o.capabilities) && o.capabilities.includes("vision")) throw new Refused("its part for pictures is only read by Ollama");
  return { model: got.model, eyes, extra: got.extra, params: got.params };
}

// ------------------------------------------------------------------ the engine
interface Running { name: string; proc: ChildProcess; url: string; key: string; params: Record<string, unknown>; busy: number; idle?: NodeJS.Timeout; size: number }
let running: Running | null = null, turn: Promise<unknown> = Promise.resolve();
const gone = (p: ChildProcess) => p.exitCode !== null || p.signalCode !== null;
/** How long a model stays ready after its last answer (Ollama: keep_alive in localChat). */
export const STAYS = 30 * 60_000;
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const freePort = () => new Promise<number>((ok, no) => { const s = net.createServer(); s.once("error", no); s.listen(0, "127.0.0.1", () => { const { port } = s.address() as net.AddressInfo; s.close(() => ok(port)); }); });
/** An answer that is being written is finished first, for a while. */
async function end(r: Running, wait = 10_000) {
  clearTimeout(r.idle);
  if (running === r) running = null;
  for (const t = Date.now() + wait; r.busy > 0 && !gone(r.proc) && Date.now() < t; ) await pause(100);
  if (gone(r.proc)) return;
  await new Promise<void>((ok) => { const limit = setTimeout(ok, 5000); r.proc.once("exit", () => (clearTimeout(limit), ok())); r.proc.kill(); });
}
export const stopLlama = async (wait?: number): Promise<void> => { if (running) await end(running, wait); };
export const llamaBusy = () => Boolean(running?.busy);
/** The models Nabih asked for, and when it last did: what it loaded it lets go again (letGo.ts). */
export const used = Object.assign(new Set<string>(), { at: 0 });
export const uses = (name: string) => { used.add(name); used.at = Date.now(); };
/** The model it holds, for the work that needs the graphics card. */
export const heldByLlama = () => (running && !gone(running.proc) ? { name: running.name, mib: running.size / 1048576 } : null);

/**
 * The conversation is kept at half its size (8 bits), so more of the model fits on the graphics card.
 * It follows the setting the user gave Ollama, if any. A model that cannot do it is loaded without.
 */
const small = () => { const t = String(process.env.OLLAMA_KV_CACHE_TYPE ?? "").trim().toLowerCase(); return /^(f16|q8_0|q4_0)$/.test(t) ? t : "q8_0"; };
const full = new Set<string>();
async function start(name: string, signal?: AbortSignal): Promise<Running> {
  if (small() === "f16" || full.has(name)) return startWith(name, [], signal);
  try {
    return await startWith(name, ["--flash-attn", "on", "--cache-type-k", small(), "--cache-type-v", small()], signal);
  } catch (e) {
    if (signal?.aborted || !(e instanceof Refused)) throw e;
    const r = await startWith(name, [], signal);
    full.add(name);
    return r;
  }
}
async function startWith(name: string, kept: string[], signal?: AbortSignal): Promise<Running> {
  const bin = llamaServer()!, f = await filesOf(name);
  if (running) await end(running);
  await emptyOllama();
  const port = await freePort(), key = crypto.randomBytes(16).toString("hex");
  const args = ["-m", f.model, ...(f.eyes ? ["--mmproj", f.eyes] : []), ...f.extra.flatMap((x) => ["--lora", x]),
    // What goes on the card is left to it ("fit"): all of the model when there is room, else the experts of a big model wait in the memory of the computer.
    "--jinja", ...kept, "-c", String(NUM_CTX), "-np", "1", "--cache-ram", String(Math.min(2048, Math.floor(os.totalmem() / 1048576 / 16))),
    // The number of threads is its own choice (the real cores), as with Ollama.
    "--host", "127.0.0.1", "--port", String(port)];
  const proc = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LLAMA_API_KEY: key } });
  let log = "", dead = "";
  proc.stderr?.on("data", (d) => (log = (log + d).slice(-6000)));
  proc.once("error", (e) => (dead = e.message));
  proc.once("exit", (code) => { dead ||= `stopped (code ${code})`; if (running?.proc === proc) running = null; });
  const kill = () => proc.kill();
  process.once("exit", kill);
  proc.once("exit", () => process.removeListener("exit", kill));
  const size = [f.model, f.eyes].reduce((n, x) => n + (x ? fs.statSync(x).size : 0), 0), url = `http://127.0.0.1:${port}`;
  // A slow disk takes minutes for a big model.
  for (const limit = Date.now() + 90_000 + size / 30_000; Date.now() < limit; await pause(150)) {
    if (signal?.aborted) { proc.kill(); throw new Error("stopped"); }
    if (dead) throw new Refused(`llama.cpp could not load it: ${(log.split("\n").filter((l) => /error|fail|unknown|unable/i.test(l)).slice(-1)[0] ?? dead).replace(/^[\d.\s]*[EWI]\s+/, "").trim().slice(0, 200)}`);
    if (await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) return (running = { name, proc, url, key, params: f.params, busy: 0, size });
  }
  proc.kill();
  throw new Refused("llama.cpp did not load it in time");
}
/** One at a time: two requests at once never start two engines. */
function ready(name: string, signal?: AbortSignal): Promise<Running> {
  const mine = turn.then(async () => {
    const r = running?.name === name && !gone(running.proc) ? running : await start(name, signal);
    clearTimeout(r.idle);
    r.busy++;
    return r;
  });
  turn = mine.catch(() => {});
  return mine;
}
/** Like Ollama: after a while without a question the memory is given back. */
function release(r: Running) {
  used.at = Date.now();
  r.busy = Math.max(0, r.busy - 1);
  clearTimeout(r.idle);
  if (!r.busy) (r.idle = setTimeout(() => void end(r), STAYS)), r.idle.unref();
}

// ------------------------------------------------------------------ from the words of Ollama to those of llama.cpp, and back
const kind = (b: string) => (b.startsWith("/9j/") ? "jpeg" : b.startsWith("R0lG") ? "gif" : b.startsWith("UklG") ? "webp" : "png");
export function toLlama(body: Record<string, any>, params: Record<string, unknown> = {}): Record<string, unknown> {
  let n = 0, waiting: string[] = [];
  const messages = (body.messages as any[]).map((m) => {
    if (m.role === "tool") return { role: "tool", tool_call_id: waiting.shift() ?? `call_${n++}`, content: String(m.content ?? "") };
    const calls = (m.tool_calls ?? []).map((c: any) => ({ id: `call_${n++}`, type: "function", function: { name: c.function.name, arguments: typeof c.function.arguments === "string" ? c.function.arguments : JSON.stringify(c.function.arguments ?? {}) } }));
    if (calls.length) waiting = calls.map((c: any) => c.id);
    const content = m.images?.length ? [...m.images.map((b: string) => ({ type: "image_url", image_url: { url: `data:image/${kind(b)};base64,${b}` } })), { type: "text", text: String(m.content ?? "") }] : String(m.content ?? "");
    return { role: m.role, content, ...(calls.length ? { tool_calls: calls } : {}), ...(m.thinking ? { reasoning_content: m.thinking } : {}) };
  });
  const o: Record<string, any> = { ...params, ...(body.options ?? {}) }, out: Record<string, unknown> = { messages, stream: true, stream_options: { include_usage: true }, cache_prompt: true };
  for (const k of ["temperature", "top_p", "top_k", "min_p", "repeat_penalty", "repeat_last_n", "presence_penalty", "frequency_penalty", "seed", "stop"]) if (o[k] !== undefined) out[k] = o[k];
  if (Number(o.num_predict) > 0) out.max_tokens = Number(o.num_predict);
  if (body.tools?.length) (out.tools = body.tools.map((t: any) => ({ type: "function", function: { name: t.function.name, description: t.function.description, parameters: t.function.parameters } }))), (out.tool_choice = body.tool_choice === "none" ? "none" : "auto");
  if (body.format) out.response_format = body.format === "json" ? { type: "json_object" } : { type: "json_schema", json_schema: { name: "answer", schema: body.format } };
  if (body.think !== undefined) out.chat_template_kwargs = { enable_thinking: body.think !== false, ...(typeof body.think === "string" ? { reasoning_effort: body.think } : {}) };
  return out;
}
/** The answer of llama.cpp, line by line, as Ollama writes it. */
async function* asOllama(res: Response, model: string): AsyncGenerator<string> {
  const calls: Array<{ name: string; args: string }> = [], dec = new TextDecoder();
  let rest = "", why = "", last: any = null;
  const line = (message: object, more: object = {}) => `${JSON.stringify({ model, message: { role: "assistant", content: "", ...message }, done: false, ...more })}\n`;
  for await (const d of res.body as any) {
    const rows = (rest + dec.decode(d, { stream: true })).split("\n");
    rest = rows.pop() ?? "";
    for (const l of rows) {
      const t = /^(?:data|error):\s*(.+)$/.exec(l.trim())?.[1];
      if (!t || t === "[DONE]") continue;
      const j = JSON.parse(t), bad = j.error ?? (l.startsWith("error") ? j : null);
      if (bad) return void (yield `${JSON.stringify({ error: String(bad.message ?? bad) })}\n`);
      if (j.timings) last = j.timings;
      const c = j.choices?.[0];
      if (c?.finish_reason) why = c.finish_reason;
      if (c?.delta?.reasoning_content) yield line({ thinking: c.delta.reasoning_content });
      if (c?.delta?.content) yield line({ content: c.delta.content });
      for (const k of c?.delta?.tool_calls ?? []) {
        const it = (calls[k.index ?? 0] ??= { name: "", args: "" });
        if (k.function?.name) it.name = k.function.name;
        it.args += k.function?.arguments ?? "";
      }
    }
  }
  // A call that was cut in the middle is not whole: it does not run.
  const whole = calls.flatMap((c) => { try { return [{ function: { name: c.name, arguments: JSON.parse(c.args || "{}") } }]; } catch { return []; } });
  if (whole.length) yield line({ tool_calls: whole });
  yield line({}, { done: true, done_reason: why === "length" ? "length" : "stop", prompt_eval_count: last?.prompt_n, prompt_eval_duration: last ? last.prompt_ms * 1e6 : undefined, eval_count: last?.predicted_n, eval_duration: last ? last.predicted_ms * 1e6 : undefined });
}

async function chatByLlama(body: Record<string, any>, signal: AbortSignal): Promise<Response> {
  const r = await ready(String(body.model), signal);
  let done = false;
  const free = () => { if (!done) (done = true), release(r); };
  try {
    const res = await patientPost(`${r.url}/v1/chat/completions`, JSON.stringify(toLlama(body, r.params)), signal, { Authorization: `Bearer ${r.key}` });
    if (!res.ok || !res.body) {
      const t = await res.text().catch(() => "");
      let said = t;
      try { said = JSON.parse(t).error?.message ?? t; } catch { /* not json */ }
      free();
      return new Response(JSON.stringify({ error: said || "llama.cpp gave no answer" }), { status: res.status });
    }
    const lines = asOllama(res, r.name), enc = new TextEncoder();
    return new Response(new ReadableStream({
      async pull(c) {
        try {
          const n = await lines.next();
          if (n.done) free(), c.close(); else c.enqueue(enc.encode(n.value));
        } catch (e) {
          free();
          c.error(signal.aborted ? e : new Error(`llama.cpp stopped in the middle of the answer (${String((e as any)?.message ?? e).slice(0, 120)}). Ask again.`));
        }
      },
      async cancel() { free(); await lines.return(undefined).catch(() => {}); },
    }), { status: 200 });
  } catch (e) {
    free();
    throw e;
  }
}
/** /api/chat of Ollama, by the engine the user chose. */
export async function localChat(body: Record<string, any>, signal: AbortSignal): Promise<Response> {
  const name = String(body.model);
  uses(name);
  if (byLlama() && !refused.has(name)) {
    try {
      return await chatByLlama(body, signal);
    } catch (e) {
      if (signal.aborted) throw e;
      console.error("llama.cpp:", name, String((e as any)?.message ?? e).slice(0, 300));
      // Said in the settings; Ollama answers in its place.
      if (e instanceof Refused) refused.set(name, e.message);
    }
  }
  return patientPost(`${OLLAMA_HOST}/api/chat`, JSON.stringify({ keep_alive: "30m", ...body }), signal);
}
/** The same, whole at once. ollama: a small helper that does not take the place of the model of the conversation. */
export async function wholeChat(body: Record<string, any>, signal: AbortSignal, ollama = false): Promise<Response> {
  uses(String(body.model));
  if (ollama || !byLlama() || refused.has(String(body.model))) return fetch(`${OLLAMA_HOST}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify({ ...body, stream: false }) });
  const res = await localChat({ ...body, stream: true }, signal);
  if (!res.ok) return res;
  let content = "";
  for (const l of (await res.text()).split("\n")) if (l.trim()) { const j = JSON.parse(l); if (j.error) return new Response(l, { status: 500 }); content += j.message?.content ?? ""; }
  return new Response(JSON.stringify({ message: { role: "assistant", content }, done: true }));
}
/** Loads the model before the first question. null: it is for Ollama to do. */
export async function loadLlama(name: string): Promise<boolean | null> {
  uses(name);
  if (!byLlama() || refused.has(name)) return null;
  try {
    release(await ready(name));
    return true;
  } catch (e) {
    if (e instanceof Refused) refused.set(name, e.message);
    return null;
  }
}

// ------------------------------------------------------------------ which is quicker here?
interface Speed { engine: EngineName; read: number; write: number; error?: string }
let test: { running: boolean; model: string; step: string; rows: Speed[] } = { running: false, model: "", step: "", rows: [] };
export const engineState = () => ({ use: engineName(), possible: Boolean(llamaServer()) && local(), running: heldByLlama()?.name ?? "", refused: [...refused].map(([model, why]) => ({ model, why })), test });
async function measure(engine: EngineName, model: string, noThinking: boolean): Promise<Speed> {
  const go = async (predict: number, words: number): Promise<any> => {
    // Another beginning each time: nothing is taken from what was read before.
    const text = Array.from({ length: words }, (_, i) => `Line ${crypto.randomInt(1e6)}: the office received letter ${i} and filed it.`).join("\n");
    const body = { model, stream: true, messages: [{ role: "user", content: `${text}\n\nCount from 1 to 300 in words, one number per line.` }], options: { num_ctx: NUM_CTX, temperature: 0, num_predict: predict }, ...(noThinking ? { think: false } : {}) };
    const signal = AbortSignal.timeout(600_000);
    const res = engine === "llama" ? await chatByLlama(body, signal) : await patientPost(`${OLLAMA_HOST}/api/chat`, JSON.stringify(body), signal);
    const rows = (await res.text()).trim().split("\n"), last = JSON.parse(rows.at(-1) || "{}");
    if (!res.ok || last.error) throw new Error(String(last.error ?? res.statusText));
    return last;
  };
  try {
    await go(4, 5);
    const r = await go(200, 100);
    const per = (n: number, ns: number) => (n && ns ? Math.round((n / (ns / 1e9)) * 10) / 10 : 0);
    return { engine, read: per(r.prompt_eval_count, r.prompt_eval_duration), write: per(r.eval_count, r.eval_duration) };
  } catch (e) {
    return { engine, read: 0, write: 0, error: String((e as any)?.message ?? e).slice(0, 200) };
  }
}
/** The same work given to both, one after the other; the one the user chose stays chosen. */
export async function testEngines(model: string, noThinking: boolean): Promise<void> {
  if (test.running) return;
  test = { running: true, model, step: "Ollama is working…", rows: [] };
  try {
    await stopLlama();
    test.rows.push(await measure("ollama", model, noThinking));
    test.step = "llama.cpp is working…";
    await emptyOllama();
    test.rows.push(await measure("llama", model, noThinking));
    if (engineName() === "ollama") await stopLlama();
  } finally {
    test.running = false;
    test.step = "";
  }
}
