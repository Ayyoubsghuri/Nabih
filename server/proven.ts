/**
 * Every tool checks its own work: the file it wrote is opened again right after, and what is really in it goes back to
 * the model with the result of the tool. A mistake is put right at the next step, and no second reading of the whole
 * work by the model is needed at the end. No model is asked here.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { WORK, rel, workPath } from "./config.ts";
import { normValue, read_document, toNum } from "./files.ts";
import { inspectFiles } from "./reviewer.ts";

/** Tools that change a file that is there. */
const CHANGES = /^(edit_excel|edit_word|edit_powerpoint|edit_slide|edit_file)$/;
/** Above this, opening the file again would take longer than the work. */
const BIG = 15_000_000;

/** What a file holds. In an Office file the date of the last save does not count. */
async function printOf(p: string): Promise<string> {
  const data = fs.readFileSync(p), h = createHash("sha1");
  if (!/\.(xlsx|docx|pptx)$/i.test(p)) return h.update(data).digest("hex");
  const z = await JSZip.loadAsync(data);
  for (const n of Object.keys(z.files).filter((n) => !z.files[n].dir && !/^docProps\//.test(n)).sort()) h.update(n).update(await z.files[n].async("nodebuffer"));
  return h.digest("hex");
}

export interface Before { at: number; file?: string; print?: string }

export async function before(name: string, args: Record<string, unknown>): Promise<Before> {
  const b: Before = { at: Date.now() };
  if (CHANGES.test(name) && typeof args.path === "string") try {
    const p = workPath(args.path);
    if (fs.statSync(p).size < BIG) (b.print = await printOf(p)), (b.file = p);
  } catch { /* the tool says itself that the file is not there */ }
  return b;
}

/** The words and figures the model gave to write, each of which must be in the file. */
function given(name: string, a: any): unknown[] {
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
  const of = (v: any): unknown[] => (v && typeof v === "object" ? Object.values(v) : list(v));
  // A later step can take away what an earlier one wrote: then nothing is said.
  if (name === "edit_excel") {
    const ops = list(a.operations);
    return ops.some((o) => /delete|rename|sort|select|total|formula/.test(String(o?.op))) ? [] : ops.flatMap((o) => (o?.op === "set" ? [o.value] : o?.op === "add_row" ? of(o.values) : []));
  }
  if (name === "edit_word") return list(a.table_set_cells).map((c) => c?.value);
  return [];
}

const same = (v: unknown) => { const n = toNum(v as any); return n === null ? normValue(v).replace(/\s+/g, " ") : String(n); };

async function notThere(p: string, values: unknown[]): Promise<string[]> {
  const want = values.filter((v) => (typeof v === "number" || typeof v === "string") && String(v).trim() && !/^=|\d[-/.]\d+[-/.]\d/.test(String(v))).slice(0, 200);
  if (!want.length) return [];
  if (/\.xlsx$/i.test(p)) {
    const wb = XLSX.read(fs.readFileSync(p)), has = new Set<string>();
    for (const s of Object.values(wb.Sheets)) for (const [k, c] of Object.entries(s) as any) if (k[0] !== "!") has.add(same(c.v)).add(same(c.w));
    return want.filter((v) => !has.has(same(v))).map(String);
  }
  const flat = (s: unknown) => normValue(s).replace(/[\s|\\*]+/g, ""), text = flat((await read_document({ path: rel(p), max_chars: 2_000_000 })).text);
  return want.filter((v) => !text.includes(flat(v))).map(String);
}

export interface Proof { /** Everything it made was opened again and is right. */ proven: boolean; /** The tool did not do its work. */ failed?: string; /** Done, but this has to be put right. */ wrong: string[] }

export async function prove(name: string, args: Record<string, unknown>, out: { text: string; links?: string[] }, was: Before): Promise<Proof> {
  const wrong: string[] = [], links = [...new Set(out.links ?? [])];
  // A file the tool only read or showed is not its work.
  const made = links.filter((p) => !fs.existsSync(p) || fs.statSync(p).mtimeMs >= was.at - 2000);
  if (!made.length) return { proven: false, wrong };
  for (const p of made) {
    if (!fs.existsSync(p)) return { proven: false, wrong, failed: `${rel(p)} is not there: it was not saved` };
    if (!fs.statSync(p).size) return { proven: false, wrong, failed: `${rel(p)} is empty (0 bytes)` };
  }
  let all = true;
  const small = made.filter((p) => fs.statSync(p).size < BIG);
  if (small.length < made.length) all = false;
  // A PDF is not read again (a scan would take minutes): it only has to be whole.
  for (const p of small.filter((p) => /\.pdf$/i.test(p))) {
    const d = fs.readFileSync(p);
    if (d.subarray(0, 1024).indexOf("%PDF") < 0 || d.subarray(-2048).indexOf("%%EOF") < 0) return { proven: false, wrong, failed: `${rel(p)} is not a whole PDF: it does not open` };
  }
  // The Excel reader takes any file for a table: an Office file that is no whole archive does not open in Office.
  for (const p of small.filter((p) => /\.(xlsx|docx|pptx)$/i.test(p))) {
    const z = await JSZip.loadAsync(fs.readFileSync(p)).catch(() => null);
    if (!z?.file("[Content_Types].xml")) return { proven: false, wrong, failed: `${rel(p)} is broken: Office does not open it` };
  }
  const office = small.filter((p) => /\.(xlsx|csv|docx|pptx|md|txt)$/i.test(p)).slice(0, 12);
  if (office.length) {
    const entry = { name, args, ok: true, text: out.text, files: links.map((p) => path.relative(WORK, p)) };
    const { auto } = await inspectFiles(office, [entry], true);
    const shut = auto.find((s) => /cannot be read|does not exist/.test(s));
    if (shut) return { proven: false, wrong, failed: shut };
    // In a file of the user, an empty column or three dots were there before.
    if (!was.file) wrong.push(...auto);
  }
  if (was.file) {
    const now = made.find((p) => path.extname(p).toLowerCase() === path.extname(was.file!).toLowerCase());
    if (now && fs.statSync(now).size < BIG) {
      if ((await printOf(now)) === was.print) return { proven: false, wrong, failed: `${rel(now)} is exactly the same as before: nothing was changed` };
      const lost = await notThere(now, given(name, args));
      if (lost.length) wrong.push(`not found in ${rel(now)}: ${lost.slice(0, 8).map((s) => `"${s.slice(0, 80)}"`).join(", ")}`);
    }
  }
  return { proven: all && !wrong.length, wrong };
}

/** The result as the model reads it, with what the check saw. */
export function withProof(text: string, p: Proof): string {
  if (p.failed) return `ERROR: checked after the tool, NOT done: ${p.failed}. Do it another way; if it was already as asked, or cannot be done, say so plainly.\n(The tool had said: ${text.slice(0, 1500)})`;
  if (p.wrong.length) return `${text}\nCHECKED in the saved file, to put right now:\n- ${p.wrong.join("\n- ")}`;
  return p.proven ? `${text}\n(Checked: the saved file was opened again, it opens and holds the work.)` : text;
}
