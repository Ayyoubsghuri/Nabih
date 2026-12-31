/**
 * "nabih gaia": the public GAIA test, level 1 (53 questions with one right answer), asked to the model of the user.
 * The questions come from Hugging Face with the user's own key, stay on this computer and are never part of Nabih:
 * whoever made the test asks that nobody shares them. The right answers are kept here, not given to the terminal's folder.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const PAGE = "https://huggingface.co/datasets/gaia-benchmark/GAIA", FROM = `${process.env.NABIH_GAIA_URL || PAGE}/resolve/main/2023/validation`;
const HOME = process.env.NABIH_GAIA ?? "", TABLE = path.join(HOME, "level1.parquet"), FILES = path.join(HOME, "files");
/** The folder the questions are worked on in: emptied before each. */
export const DESK = path.join(HOME, "desk");
interface Row { id: string; question: string; answer: string; file: string }
let rows: Row[] | null = null;

async function readTable(): Promise<Row[]> {
  const { parquetReadObjects } = await import("hyparquet");
  const b = fs.readFileSync(TABLE), file = b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
  const open = (f: (x: Uint8Array) => Buffer) => (x: Uint8Array) => new Uint8Array(f(x));
  const all = await parquetReadObjects({ file, compressors: { GZIP: open(zlib.gunzipSync), BROTLI: open(zlib.brotliDecompressSync), ZSTD: open((zlib as any).zstdDecompressSync) } });
  return all.map((r: any) => ({ id: String(r.task_id), question: String(r.Question), answer: String(r["Final answer"]), file: path.basename(String(r.file_name ?? "").replace(/\\/g, "/")) })).filter((r) => r.id && r.question && r.answer !== "?");
}
async function take(name: string, to: string, key: string) {
  const r = await fetch(`${FROM}/${encodeURIComponent(name)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(120_000) }).catch((e) => { throw new Error(`Hugging Face could not be reached: ${e?.cause?.code ?? e?.message ?? e}`); });
  if (r.status === 401) throw new Error("KEY: Hugging Face does not take this key. Make one of the kind Read at https://huggingface.co/settings/tokens");
  if (r.status === 403) throw new Error(`KEY: the rules of the test are not accepted yet, or the key may not read it. Open ${PAGE} , sign in, accept, then try again. The key must be of the kind Read.`);
  if (!r.ok) throw new Error(`Hugging Face answered ${r.status} for ${name}`);
  fs.writeFileSync(`${to}.part`, Buffer.from(await r.arrayBuffer()));
  fs.renameSync(`${to}.part`, to);
}
/** The questions, fetched the first time. The key is used here and kept nowhere. */
export async function load(key: string): Promise<{ need?: boolean; questions: Array<{ id: string; question: string; file: string }>; home?: string }> {
  if (!HOME) throw new Error("the test was not started with nabih gaia");
  fs.mkdirSync(FILES, { recursive: true });
  const ready = path.join(HOME, "ready");
  if (!fs.existsSync(ready)) {
    if (!key) return { need: true, questions: [] };
    await take("metadata.level1.parquet", TABLE, key);
    for (const f of (await readTable()).map((r) => r.file).filter(Boolean)) if (!fs.existsSync(path.join(FILES, f))) await take(f, path.join(FILES, f), key);
    fs.writeFileSync(ready, "1");
  }
  rows = await readTable();
  return { questions: rows.map(({ id, question, file }) => ({ id, question, file })), home: HOME };
}
/** An empty desk with the file of this question on it, and nothing of the ones before. */
export function lay(id: string) {
  const row = rows?.find((r) => r.id === id);
  if (!row) throw new Error("no such question");
  fs.mkdirSync(DESK, { recursive: true });
  for (const f of fs.readdirSync(DESK)) fs.rmSync(path.join(DESK, f), { recursive: true, force: true });
  if (row.file) fs.copyFileSync(path.join(FILES, row.file), path.join(DESK, row.file));
}

// ------------------------------------------------------------------ right or wrong
const number = (s: string) => { const t = s.replace(/[$%,]/g, "").trim(); return t !== "" && Number.isFinite(Number(t)) ? Number(t) : NaN; };
const plain = (s: string, marks = true) => { const t = s.replace(/\s+/g, "").toLowerCase(); return marks ? t.replace(/[!-/:-@[-`{-~]/g, "") : t; };
const real = (s: string) => s.trim() !== "" && Number.isFinite(Number(s));
/** As the test itself counts: a number as a number, a list one by one, words without capitals, spaces and marks. */
export function right(said: string, truth: string): boolean {
  if (real(truth)) return number(said) === Number(truth);
  if (/[,;]/.test(truth)) {
    const a = said.split(/[,;]/), b = truth.split(/[,;]/);
    return a.length === b.length && b.every((t, i) => (real(t) ? number(a[i]) === Number(t) : plain(a[i], false) === plain(t, false)));
  }
  return plain(said) === plain(truth);
}
/** The last words after FINAL ANSWER. */
export const finalOf = (text: string) => [...text.matchAll(/FINAL\s+ANSWER\W*?[:：]\s*(.+)/gi)].at(-1)?.[1].replace(/^[\s*_`"“[]+|[\s*_`"”\]]+$/g, "").replace(/(?<=\p{L})\.$/u, "").trim() ?? "";
export function judge(id: string, text: string) {
  const row = rows?.find((r) => r.id === id);
  if (!row) throw new Error("no such question");
  const said = finalOf(text);
  return { said, truth: row.answer, ok: Boolean(said) && right(said, row.answer) };
}
