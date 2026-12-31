/**
 * Finding by meaning in the user's files: "who pays when a pipe breaks" finds "repairs are at the charge of the owner". A small model of
 * Ollama turns each passage into numbers (on the processor: the graphics card stays free for the model of the chat), sqlite-vec finds the
 * nearest ones. Optional: it works once the user installed the small model in the settings. Everything stays on this computer.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import { OLLAMA_HOST, STATE, rel } from "./config.ts";
import { uses } from "./llama.ts";

export const MEANING_MODEL = "qwen3-embedding:0.6b";
const DB = path.join(STATE, "meaning.db"), LONG = 700, MOST = 1500;
/** 0.35 = far, 0.6 and more = the same thing said otherwise. */
const NEAR = Number(process.env.NABIH_MEANING_NEAR) || 0.42;

const call = async (route: string, body?: object, ms = 60_000, signal?: AbortSignal) => {
  const r = await fetch(OLLAMA_HOST + route, { ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}), signal: AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]) });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as any)?.error ?? `Ollama: ${r.status}`);
  return r;
};
let seen = { at: 0, here: false };
/** Is the small model there? Asked again after a minute. */
export async function meaningReady(again = false): Promise<boolean> {
  if (!again && Date.now() - seen.at < 60_000) return seen.here;
  const l: any = await call("/api/tags", undefined, 3000).then((r) => r.json()).catch(() => null);
  seen = { at: Date.now(), here: Boolean(l?.models?.some((m: any) => m.name === MEANING_MODEL)) };
  return seen.here;
}
const embed = async (input: string[], ms: number, signal?: AbortSignal) => {
  uses(MEANING_MODEL);
  const d: any = await (await call("/api/embed", { model: MEANING_MODEL, input, truncate: true, keep_alive: "5m", options: { num_gpu: 0, num_ctx: 1024 } }, ms, signal)).json();
  if (d.embeddings?.length !== input.length) throw new Error("the small model gave no numbers");
  return (d.embeddings as number[][]).map((e) => new Float32Array(e));
};

let open: DatabaseSync | null = null;
function db(size: number): DatabaseSync {
  if (open) return open;
  const req = createRequire(import.meta.url), warn = process.emitWarning;
  // "SQLite is an experimental feature" is no news for the user of the terminal.
  process.emitWarning = (() => {}) as typeof warn;
  let lite: typeof import("node:sqlite");
  try { lite = req("node:sqlite"); } finally { process.emitWarning = warn; }
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  const make = () => {
    const d = new lite.DatabaseSync(DB, { allowExtension: true });
    try {
      d.loadExtension((req("sqlite-vec") as typeof import("sqlite-vec")).getLoadablePath());
      d.enableLoadExtension(false);
      d.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY, path TEXT UNIQUE, stamp TEXT); CREATE TABLE IF NOT EXISTS parts(id INTEGER PRIMARY KEY, file INTEGER, place TEXT, text TEXT); CREATE INDEX IF NOT EXISTS of_file ON parts(file); CREATE VIRTUAL TABLE IF NOT EXISTS near USING vec0(e float[${size}] distance_metric=cosine);`);
      return d;
    } catch (e) { d.close(); throw e; }
  };
  try { open = make(); } catch (e: any) {
    // A damaged file of ours is made anew; an extension that does not load is another matter.
    if (!/malformed|not a database/i.test(String(e?.message))) throw e;
    for (const x of ["", "-wal", "-shm"]) fs.rmSync(DB + x, { force: true });
    open = make();
  }
  return open;
}
/** Before the file is deleted (clear all data): Windows does not delete an open one. */
export const closeMeaning = () => { open?.close(); open = null; };

export interface Piece { where: string; text: string }
/** Neighbouring lines together: a passage says more than a line. */
export function passages(units: Piece[]): Piece[] {
  const out: Piece[] = [];
  let now: Piece | null = null;
  for (const u of units) {
    const t = u.text.replace(/\s+/g, " ").trim();
    if (!/\p{L}{2}/u.test(t)) continue;
    if (now && now.text.length + t.length < LONG) now.text += `\n${t}`;
    else {
      if (out.length >= MOST) break;
      out.push((now = { where: u.where, text: t.slice(0, LONG * 2) }));
    }
  }
  return out;
}

export interface Near { path: string; where: string; text: string; close: number }
/**
 * The passages nearest to a question in these files. Files not known yet are read first, as many as the time allows; the rest the next time.
 */
export async function byMeaning(query: string, files: string[], read: (p: string) => Promise<Piece[]>, o: { ms?: number; most?: number; signal?: AbortSignal; say?: (t: string) => void } = {}): Promise<{ hits: Near[]; left: number }> {
  const until = Date.now() + (o.ms ?? 45_000), [q] = await embed([`Instruct: Given a question or a subject, retrieve the passages of documents that answer it\nQuery: ${query.slice(0, 1000)}`], 60_000, o.signal);
  const d = db(q.length), ids: number[] = [];
  let left = 0;
  for (const p of files) {
    let stamp = "";
    try { const s = fs.statSync(p); stamp = `${s.mtimeMs}|${s.size}`; } catch { continue; }
    const had = d.prepare("SELECT id, stamp FROM files WHERE path = ?").get(p) as { id: number; stamp: string } | undefined;
    if (had?.stamp === stamp) { ids.push(had.id); continue; }
    if (Date.now() > until || o.signal?.aborted) { left++; continue; }
    try {
      o.say?.(`Reading for the meaning: ${path.basename(p)}`);
      const parts = passages(await read(p)), e: Float32Array[] = [];
      let whole = true;
      for (let i = 0; i < parts.length; i += 16) {
        if (Date.now() > until + 20_000 || o.signal?.aborted) { whole = false; break; }
        e.push(...await embed(parts.slice(i, i + 16).map((x) => x.text), 60_000, o.signal));
      }
      d.exec("BEGIN");
      try {
        if (had) forget(d, had.id);
        // A long file whose time ran out is kept as far as it went, and read whole the next time.
        const id = Number(d.prepare("INSERT INTO files(path, stamp) VALUES(?, ?)").run(p, whole ? stamp : "part").lastInsertRowid), a = d.prepare("INSERT INTO parts(file, place, text) VALUES(?, ?, ?)"), b = d.prepare("INSERT INTO near(rowid, e) VALUES(?, ?)");
        e.forEach((x, i) => b.run(BigInt(a.run(id, parts[i].where, parts[i].text).lastInsertRowid), new Uint8Array(x.buffer)));
        d.exec("COMMIT");
        ids.push(id);
      } catch (err) { d.exec("ROLLBACK"); throw err; }
      if (!whole) left++;
    } catch (err) {
      if (o.signal?.aborted) throw err;
      left++;
    }
  }
  if (!ids.length) return { hits: [], left };
  const rows = d.prepare("SELECT f.path, p.place, p.text, n.distance FROM near n JOIN parts p ON p.id = n.rowid JOIN files f ON f.id = p.file WHERE n.e MATCH ? AND k = ? AND n.rowid IN (SELECT id FROM parts WHERE file IN (SELECT value FROM json_each(?))) ORDER BY n.distance").all(new Uint8Array(q.buffer), o.most ?? 6, JSON.stringify(ids)) as Array<{ path: string; place: string; text: string; distance: number }>;
  return { hits: rows.map((r) => ({ path: r.path, where: r.place, text: r.text, close: 1 - r.distance })).filter((r) => r.close >= NEAR), left };
}
function forget(d: DatabaseSync, id: number) {
  d.prepare("DELETE FROM near WHERE rowid IN (SELECT id FROM parts WHERE file = ?)").run(id);
  d.prepare("DELETE FROM parts WHERE file = ?").run(id);
  d.prepare("DELETE FROM files WHERE id = ?").run(id);
}
/** Passages of files that are gone do not stay. */
export function tidyMeaning() {
  if (open) for (const f of open.prepare("SELECT id, path FROM files").all() as Array<{ id: number; path: string }>) if (!fs.existsSync(f.path)) forget(open, f.id);
}
export const nearLines = (hits: Near[], long: number) => hits.map((h) => `${rel(h.path)}, ${h.where}: ${h.text.replace(/\s+/g, " ").slice(0, long)}`).join("\n");

// ------------------------------------------------------------------ the settings
let pulling: { done: number; total: number; stop: AbortController } | null = null, wrong = "";
export async function meaningState() {
  const ollama = await call("/api/version", undefined, 3000).then(() => true, () => false);
  return { ollama, here: ollama && (await meaningReady(true)), busy: Boolean(pulling), percent: pulling?.total ? Math.floor((pulling.done / pulling.total) * 100) : 0, error: wrong };
}
export function meaningInstall() {
  if (pulling) return;
  wrong = "";
  const me = (pulling = { done: 0, total: 0, stop: new AbortController() });
  void (async () => {
    const r = await call("/api/pull", { model: MEANING_MODEL }, 7_200_000, me.stop.signal), parts = new Map<string, [number, number]>();
    let rest = "";
    for await (const c of r.body!.pipeThrough(new TextDecoderStream()) as any) {
      const l = (rest + c).split("\n");
      rest = l.pop()!;
      for (const x of l) {
        const m = x.trim() ? JSON.parse(x) : {};
        if (m.error) throw new Error(m.error);
        if (m.digest && m.total) parts.set(m.digest, [m.completed ?? 0, m.total]);
      }
      me.done = [...parts.values()].reduce((s, v) => s + v[0], 0), me.total = [...parts.values()].reduce((s, v) => s + v[1], 0);
    }
  })().catch((e) => { if (!me.stop.signal.aborted) wrong = `The download stopped: ${String(e?.message ?? e).slice(0, 200)}`; }).finally(() => { pulling = null; seen.at = 0; });
}
export async function meaningRemove() {
  pulling?.stop.abort();
  closeMeaning();
  for (const x of ["", "-wal", "-shm"]) fs.rmSync(DB + x, { force: true });
  if (await meaningReady(true)) await fetch(`${OLLAMA_HOST}/api/delete`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: MEANING_MODEL }) });
  seen.at = 0;
}
