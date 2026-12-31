/**
 * Document and file tools: edit Word files (find / replace keeping the formatting, templates, mail merge),
 * PDF tools (merge, split, extract, rotate, delete pages, page numbers, watermark, images to PDF, info),
 * conversions, PowerPoint presentations, diagrams, search in files, write / edit text files,
 * copy / rename / delete files, and a small memory of facts the user asks to keep.
 */
import { paperCss } from "./paper.ts";
import { isLong, wordMarkdown, wordPlain, wordText } from "./docxText.ts";
import { getPicture } from "./pictures.ts";
import { blend, drawSlides, houseGround, lookOf, type Picture, type Slide } from "./slides.ts";
import { hexColor } from "./colors.ts";
import fs from "fs";
import path from "path";
import JSZip from "jszip";
import { isMine } from "./ownFiles.ts";
import { CLI, OUT, STATE, WORK, rel, safeName, workPath } from "./config.ts";
import { upTo, whole } from "./room.ts";
import { trimSheets, Cell, ToolOutput, findImage, loadFrame, writeDocx } from "./files.ts";

const AR = /[\u0600-\u06FF]/;
/** The tool that makes each kind of file: a spreadsheet called "slides.pptx" is not a presentation. */
const MAKER: Record<string, string> = { ".pptx": "create_presentation", ".xlsx": "create_spreadsheet", ".docx": "write_report", ".mp4": "create_video" };
const outFile = (name: string | undefined, fallback: string, ext: string) => {
  const n = safeName(name || fallback), said = path.extname(n).toLowerCase();
  if (whole() && MAKER[said] && said !== ext && MAKER[ext]) throw new Error(`this tool makes ${ext} files, not ${said}. For "${n}" call ${MAKER[said]}; a file cannot be turned into another kind by changing its name.`);
  return path.join(OUT, n.toLowerCase().endsWith(ext) ? n : `${n.replace(/\.[a-z0-9]+$/i, "")}${ext}`);
};
const exists = (file: string) => {
  const p = workPath(file);
  if (!fs.existsSync(p)) throw new Error(`file not found: ${file}. Use list_files.`);
  return p;
};
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const xmlUnesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// ------------------------------------------------------------------ Word: replace text across runs
const WORD_PARTS = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/**
 * Replace `find` by `repl` in every paragraph of a WordprocessingML part. Text split across several runs
 * is found too; the replacement takes the formatting of the run where the match starts.
 */
export function replaceInXml(xml: string, find: string, repl: string, matchCase = true, ns: "w" | "a" = "w"): { xml: string; count: number } {
  let count = 0;
  const paraRe = ns === "w" ? /<w:p[ >][\s\S]*?<\/w:p>/g : /<a:p>[\s\S]*?<\/a:p>/g;
  const out = xml.replace(paraRe, (p) => {
    const nodes: Array<{ start: number; end: number; text: string; open: string }> = [];
    const re = ns === "w" ? /(<w:t(?:\s[^>]*)?>)([\s\S]*?)<\/w:t>|<w:t\s*\/>/g : /(<a:t(?:\s[^>]*)?>)([\s\S]*?)<\/a:t>|<a:t\s*\/>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p))) if (m[1]) nodes.push({ start: m.index, end: m.index + m[0].length, text: xmlUnesc(m[2]), open: m[1] });
    if (!nodes.length) return p;
    const texts = nodes.map((n) => n.text);
    const full = texts.join("");
    const hay = matchCase ? full : full.toLowerCase();
    const needle = matchCase ? find : find.toLowerCase();
    if (!needle || !hay.includes(needle)) return p;
    // Character offset -> node index.
    const owner: number[] = [];
    texts.forEach((t, i) => { for (let k = 0; k < t.length; k++) owner.push(i); });
    let from = 0;
    let idx: number;
    const ops: Array<[number, number]> = [];
    while ((idx = hay.indexOf(needle, from)) >= 0) {
      ops.push([idx, idx + needle.length]);
      from = idx + needle.length;
    }
    // Apply from the end so earlier offsets stay valid.
    for (const [s, e] of ops.reverse()) {
      const first = owner[s], last = owner[e - 1];
      const offInFirst = s - texts.slice(0, first).join("").length;
      const offInLast = e - texts.slice(0, last).join("").length;
      if (first === last) texts[first] = texts[first].slice(0, offInFirst) + repl + texts[first].slice(offInLast);
      else {
        texts[first] = texts[first].slice(0, offInFirst) + repl;
        for (let k = first + 1; k < last; k++) texts[k] = "";
        texts[last] = texts[last].slice(offInLast);
      }
      count++;
      owner.length = 0;
      texts.forEach((t, i) => { for (let k = 0; k < t.length; k++) owner.push(i); });
    }
    let res = "";
    let pos = 0;
    nodes.forEach((n, i) => {
      const open = ns === "a" || /xml:space=/.test(n.open) ? n.open : n.open.replace(/^<w:t/, '<w:t xml:space="preserve"');
      res += p.slice(pos, n.start) + `${open}${xmlEsc(texts[i])}</${ns}:t>`;
      pos = n.end;
    });
    return res + p.slice(pos);
  });
  return { xml: out, count };
}

function paragraphXml(text: string, bold = false): string {
  const rtl = AR.test(text);
  const pPr = rtl ? "<w:pPr><w:bidi/><w:jc w:val=\"right\"/></w:pPr>" : "";
  const rPr = `<w:rPr>${bold ? "<w:b/>" : ""}${rtl ? "<w:rtl/>" : ""}</w:rPr>`;
  return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r></w:p>`;
}

async function loadDocx(file: string) {
  const p = exists(file);
  if (path.extname(p).toLowerCase() !== ".docx") throw new Error("edit_word works on .docx files (convert .doc to .docx in Word first)");
  return { p, zip: await JSZip.loadAsync(fs.readFileSync(p)) };
}

async function applyReplacements(zip: JSZip, pairs: Array<[string, string]>, matchCase = true): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const name of Object.keys(zip.files).filter((n) => WORD_PARTS.test(n))) {
    let xml = await zip.file(name)!.async("string");
    for (const [f, r] of pairs) {
      const res = replaceInXml(xml, f, r, matchCase);
      xml = res.xml;
      counts[f] = (counts[f] ?? 0) + res.count;
    }
    zip.file(name, xml);
  }
  return counts;
}

/** A Word file with a text replaced everywhere, formatting kept (not written). */
export async function replaceInDocx(p: string, find: string, to: string): Promise<{ n: number; data: Buffer }> {
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  const counts = await applyReplacements(zip, [[find, to]]);
  const n = counts[find] ?? 0;
  return { n, data: n ? await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) : Buffer.alloc(0) };
}

/** The same in an Excel file: only the texts are touched, so charts, styles and formulas stay. */
export async function replaceInXlsx(p: string, find: string, to: string): Promise<{ n: number; data: Buffer }> {
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  let n = 0;
  for (const name of Object.keys(zip.files).filter((f) => /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(f))) {
    const xml = await zip.file(name)!.async("string");
    // Texts are in <t>, or straight in the cell (files made by Nabih). Results of formulas are left alone.
    const out = xml.replace(/(<t(?:\s[^>]*)?>|<c [^>]*t="str"[^>]*><v>)([^<]*)(<\/t>|<\/v>)/g, (all, a, t, b) => {
      const parts = xmlUnesc(t).split(find);
      if (parts.length < 2) return all;
      n += parts.length - 1;
      return a + xmlEsc(parts.join(to)) + b;
    });
    if (out !== xml) zip.file(name, out);
  }
  return { n, data: n ? await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) : Buffer.alloc(0) };
}

/** Plain text of a piece of WordprocessingML. */
const wText = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => xmlUnesc(m[1])).join("");

/** Set the text of a table cell, keeping the formatting of its first run. */
function setCellText(tc: string, value: string): string {
  const paras = tc.match(/<w:p[ >][\s\S]*?<\/w:p>/g) ?? [];
  if (!paras.length) return tc.replace("</w:tc>", `${paragraphXml(value)}</w:tc>`);
  const first = paras[0]!;
  const rPr = first.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? (AR.test(value) ? "<w:rPr><w:rtl/></w:rPr>" : "");
  const pPr = first.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? (AR.test(value) ? '<w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr>' : "");
  const newP = `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(value)}</w:t></w:r></w:p>`;
  let out = tc.replace(first, newP);
  for (const extra of paras.slice(1)) out = out.replace(extra, "");
  return out;
}

/** Tables of the document body (top level), in order. */
function bodyTables(doc: string): string[] {
  return doc.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
}

export interface WordLine { at: number; text: string; bullet: boolean }
const PARA = /<w:p[ >][\s\S]*?<\/w:p>/g;
/** The paragraphs of a Word file, with the number that set_paragraphs takes. */
export async function wordLines(file: string): Promise<WordLine[]> {
  const { zip } = await loadDocx(file);
  const doc = await zip.file("word/document.xml")!.async("string");
  // A paragraph that holds others (a text box, a picture with its caption) is left as it is.
  return [...doc.matchAll(PARA)].map((m, at) => ({ at, text: wText(m[0]), bullet: /<w:numPr>/.test(m[0]), odd: /<w:(?:txbxContent|instrText|sectPr)|<w:p[ >][\s\S]*<w:p[ >]/.test(m[0]) })).filter((l) => l.text.trim() && !l.odd).map(({ odd: _, ...l }) => l);
}
/** A paragraph with a new text: only the words that differ are touched, so bold, colours and links stay. */
function setParagraph(p: string, to: string): string {
  const nodes = [...p.matchAll(/(<w:t(?:\s[^>]*)?>)([\s\S]*?)<\/w:t>/g)], texts = nodes.map((m) => xmlUnesc(m[2])), was = texts.join("");
  const lead = /^\s*/.exec(was)![0], tail = was.trim() ? /\s*$/.exec(was)![0] : "", a = was.match(/\s+|[^\s]+/g) ?? [], b = (lead + to + tail).match(/\s+|[^\s]+/g) ?? [];
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const ops: Array<[number, number, string]> = [];
  for (let i = 0, j = 0, pos = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && a[i] === b[j]) { pos += a[i].length; i++; j++; continue; }
    const from = pos;
    let put = "";
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) if (j >= b.length || (i < a.length && len[i + 1][j] >= len[i][j + 1])) pos += a[i++].length; else put += b[j++];
    ops.push([from, pos, put]);
  }
  const start: number[] = [];
  texts.reduce((n, t) => (start.push(n), n + t.length), 0);
  const out = [...texts];
  for (const [s, e, put] of ops.reverse()) {
    // Words added between two styles go with the words before them.
    let first = texts.findIndex((t, k) => s >= start[k] && (s < start[k] + t.length || (s === e && s === start[k] + t.length)));
    if (first < 0) first = texts.length - 1;
    for (let k = texts.length - 1; k >= first; k--) {
      const x = Math.max(0, s - start[k]), y = Math.min(texts[k].length, e - start[k]);
      if (k > first && y <= 0) continue;
      out[k] = out[k].slice(0, x) + (k === first ? put : "") + out[k].slice(Math.max(x, y));
    }
  }
  let res = "", pos = 0;
  nodes.forEach((m, k) => { res += p.slice(pos, m.index) + `${/xml:space=/.test(m[1]) ? m[1] : m[1].replace(/^<w:t/, '<w:t xml:space="preserve"')}${xmlEsc(out[k])}</w:t>`; pos = m.index! + m[0].length; });
  return res + p.slice(pos);
}

export async function edit_word(args: {
  /** From Nabih itself, not from a model: paragraphs by number, null takes one out. */
  set_paragraphs?: Record<number, string | null>;
  path: string; replacements?: Array<{ find: string; replace: string }> | Record<string, string>; append?: string[] | string;
  delete_paragraphs_containing?: string[]; match_case?: boolean; output?: string;
  insert_after?: Array<{ after: string; paragraphs: string[] }>;
  table_add_rows?: Array<{ table?: number; rows: unknown[][] }>;
  table_set_cells?: Array<{ table?: number; row: number; column: number; value: unknown }>;
  table_delete_rows?: Array<{ table?: number; rows?: number[]; containing?: string }>;
}): Promise<ToolOutput> {
  const { p, zip } = await loadDocx(args.path);
  const pairs: Array<[string, string]> = Array.isArray(args.replacements)
    ? args.replacements.map((r) => [String(r.find ?? ""), String(r.replace ?? "")])
    : Object.entries(args.replacements ?? {}).map(([k, v]) => [k, String(v ?? "")]);
  const counts = await applyReplacements(zip, pairs.filter(([f]) => f), args.match_case !== false);
  let doc = await zip.file("word/document.xml")!.async("string");
  let deleted = 0, set = 0;
  if (args.set_paragraphs) {
    let at = -1;
    doc = doc.replace(PARA, (para) => {
      const to = args.set_paragraphs![++at];
      if (to === undefined) return para;
      if (to === null) { deleted++; return ""; }
      set++;
      return setParagraph(para, to);
    });
  }
  for (const needle of args.delete_paragraphs_containing ?? []) {
    doc = doc.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (para) => {
      const text = [...para.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => xmlUnesc(m[1])).join("");
      if (needle && text.includes(needle)) { deleted++; return ""; }
      return para;
    });
  }
  const notes: string[] = [];
  // Paragraphs inserted after the paragraph that contains a text.
  for (const ins of args.insert_after ?? []) {
    let done = false;
    doc = doc.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (para) => {
      if (done || !ins.after || !wText(para).includes(ins.after)) return para;
      done = true;
      return para + (ins.paragraphs ?? []).filter((t) => String(t).trim()).map((t) => paragraphXml(String(t).replace(/^#+\s*/, ""), /^#+\s/.test(String(t)))).join("");
    });
    notes.push(done ? `${ins.paragraphs?.length ?? 0} paragraph(s) inserted after "${ins.after}"` : `WARNING: "${ins.after}" not found (nothing inserted)`);
  }
  // Tables: rows added (copying the last row's formatting), cells changed, rows deleted.
  const tableOp = (n: number | undefined, fn: (tbl: string) => string, label: string) => {
    const tables = bodyTables(doc);
    const i = (Number(n) || 1) - 1;
    if (!tables[i]) {
      notes.push(`WARNING: table ${i + 1} not found (the document has ${tables.length} table(s))`);
      return;
    }
    doc = doc.replace(tables[i], fn(tables[i]));
    notes.push(label);
  };
  for (const t of args.table_add_rows ?? []) {
    tableOp(t.table, (tbl) => {
      const rows = tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? [];
      const model = rows[rows.length - 1] ?? "";
      const added = (t.rows ?? []).map((vals) => {
        const cells = model.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? [];
        let r = model;
        cells.forEach((c, k) => (r = r.replace(c, setCellText(c, vals[k] === null || vals[k] === undefined ? "" : String(vals[k])))));
        return r;
      }).join("");
      return tbl.replace(/<\/w:tbl>$/, `${added}</w:tbl>`);
    }, `${t.rows?.length ?? 0} row(s) added to table ${t.table || 1}`);
  }
  for (const c of args.table_set_cells ?? []) {
    tableOp(c.table, (tbl) => {
      const rows = tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? [];
      const row = rows[Number(c.row) - 1];
      if (!row) return tbl;
      const cells = row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? [];
      const cell = cells[Number(c.column) - 1];
      return cell ? tbl.replace(row, row.replace(cell, setCellText(cell, String(c.value ?? "")))) : tbl;
    }, `table ${c.table || 1} row ${c.row} column ${c.column} = "${c.value}"`);
  }
  for (const d of args.table_delete_rows ?? []) {
    tableOp(d.table, (tbl) => {
      const rows = tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? [];
      let out = tbl;
      rows.forEach((r, k) => {
        if ((d.rows ?? []).includes(k + 1) || (d.containing && wText(r).includes(d.containing))) out = out.replace(r, "");
      });
      return out;
    }, `rows deleted from table ${d.table || 1}`);
  }
  const append = Array.isArray(args.append) ? args.append : args.append ? String(args.append).split(/\n+/) : [];
  if (append.length) {
    const xml = append.filter((t) => t.trim()).map((t) => paragraphXml(t.replace(/^#+\s*/, ""), /^#+\s/.test(t))).join("");
    doc = doc.includes("<w:sectPr") ? doc.replace(/(<w:sectPr[\s\S]*?<\/w:sectPr>\s*<\/w:body>)/, `${xml}$1`) : doc.replace("</w:body>", `${xml}</w:body>`);
  }
  if (pairs.length && !pairs.some(([f]) => counts[f]) && !deleted && !notes.length && !append.length)
    return { text: `ERROR: nothing changed: the text to replace is not in ${args.path}. "find" is the plain text of ONE paragraph or cell as read_document shows it: no Markdown (#, |, **), not several lines. To redo the whole layout, write the file again with write_report.` };
  zip.file("word/document.xml", doc);
  const out = args.output ? outFile(args.output, "", ".docx") : (CLI || p.startsWith(OUT + path.sep)) ? p : outFile(`${path.parse(p).name}_modifie.docx`, "", ".docx");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  const short = (t: string) => (t.length > 80 ? t.slice(0, 80).replace(/\s+/g, " ") + "…" : t);
  const lines = pairs.map(([f, r]) => `"${short(f)}" → "${short(r)}": ${counts[f] ?? 0} replacement(s)`);
  const none = pairs.filter(([f]) => !counts[f]).map(([f]) => short(f));
  if (set) lines.push(`${set} paragraph(s) corrected`);
  if (deleted) lines.push(`${deleted} paragraph(s) deleted`);
  lines.push(...notes);
  if (append.length) lines.push(`${append.length} paragraph(s) added at the end`);
  return {
    text: `Word file saved: ${rel(out)} (formatting kept).\n${lines.join("\n")}${none.length ? `\nWARNING: not found in the document: ${none.join(", ")}. Read it with read_document to copy the exact text.` : ""}`,
    links: [out],
  };
}

/** Placeholders like {{name}}, «name», [name] or <<name>> in a template. */
function placeholders(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}|«\s*([^«»]+?)\s*»|<<\s*([^<>]+?)\s*>>/g)) names.add((m[1] ?? m[2] ?? m[3]).trim());
  return [...names];
}
function placeholderPairs(text: string, values: Record<string, Cell>): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (const m of text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}|«\s*([^«»]+?)\s*»|<<\s*([^<>]+?)\s*>>/g)) {
    const key = (m[1] ?? m[2] ?? m[3]).trim();
    const hit = Object.keys(values).find((k) => k.trim().toLowerCase() === key.toLowerCase());
    if (hit !== undefined) pairs.push([m[0], values[hit] === null ? "" : String(values[hit])]);
  }
  return [...new Map(pairs.map((x) => [x[0], x])).values()];
}

async function docxPlainText(zip: JSZip): Promise<string> {
  let t = "";
  for (const name of Object.keys(zip.files).filter((n) => WORD_PARTS.test(n))) {
    const xml = await zip.file(name)!.async("string");
    t += xml.replace(/<w:p[ >]/g, "\n<w:p ").replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<[^>]+>/g, (_, x) => (x !== undefined ? xmlUnesc(x) : ""));
  }
  return t;
}

export async function fill_word_template(args: { template: string; values: Record<string, unknown>; output?: string }): Promise<ToolOutput> {
  const { p, zip } = await loadDocx(args.template);
  const text = await docxPlainText(zip);
  const names = placeholders(text);
  if (!names.length) return { text: `ERROR: no placeholder found in ${args.template}. Write them as {{name}} or «name» in the Word file, or use edit_word with replacements.` };
  const values = Object.fromEntries(Object.entries(args.values ?? {}).map(([k, v]) => [k, v as Cell]));
  const pairs = placeholderPairs(text, values);
  await applyReplacements(zip, pairs);
  const out = outFile(args.output, `${path.parse(p).name}_rempli.docx`, ".docx");
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  const missing = names.filter((n) => !Object.keys(values).some((k) => k.trim().toLowerCase() === n.toLowerCase()));
  return { text: `Filled ${pairs.length} placeholder(s) → ${rel(out)}${missing.length ? `\nWARNING: no value for: ${missing.join(", ")}` : ""}`, links: [out] };
}

export async function mail_merge(args: { template: string; excel_path: string; filename_column?: string; sheet?: string; output_folder?: string; limit?: number }): Promise<ToolOutput> {
  const p = exists(args.template);
  const buf = fs.readFileSync(p);
  const text = await docxPlainText(await JSZip.loadAsync(buf));
  const names = placeholders(text);
  if (!names.length) return { text: `ERROR: no placeholder in ${args.template}. Write the Excel column names in the Word file as {{column}} or «column».` };
  const f = loadFrame(args.excel_path, args.sheet ?? "");
  const missing = names.filter((n) => !f.columns.some((c) => c.trim().toLowerCase() === n.toLowerCase()));
  if (missing.length === names.length) return { text: `ERROR: the placeholders (${names.join(", ")}) match no column of ${args.excel_path}: ${JSON.stringify(f.columns)}` };
  const folder = path.join(OUT, safeName(args.output_folder || `${path.parse(p).name}_publipostage`));
  fs.mkdirSync(folder, { recursive: true });
  const made: string[] = [];
  const rows = f.rows.slice(0, Math.min(upTo(500, 10_000), Number(args.limit) || upTo(500, 10_000)));
  const fc = args.filename_column ? f.columns.find((c) => c.trim().toLowerCase() === args.filename_column!.trim().toLowerCase()) : undefined;
  for (let i = 0; i < rows.length; i++) {
    const zip = await JSZip.loadAsync(buf);
    await applyReplacements(zip, placeholderPairs(text, rows[i]));
    const base = fc && rows[i][fc] !== null ? safeName(String(rows[i][fc])) : String(i + 1).padStart(3, "0");
    let out = path.join(folder, `${base}.docx`);
    if (made.includes(out)) out = path.join(folder, `${base}_${i + 1}.docx`);
    fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    made.push(out);
  }
  return {
    text: `Mail merge: ${made.length} Word files created in ${rel(folder)} (placeholders: ${names.join(", ")}).${missing.length ? `\nWARNING: no column for: ${missing.join(", ")}` : ""}\n${made.slice(0, upTo(10, 1000)).map(rel).join("\n")}${made.length > upTo(10, 1000) ? "\n…" : ""}`,
    links: made.slice(0, 30),
  };
}

export async function merge_word(args: { paths: string[]; output?: string; title?: string; page_breaks?: boolean }): Promise<ToolOutput> {
  if (!Array.isArray(args.paths) || args.paths.length < 2) return { text: "ERROR: give at least two .docx files in paths" };
  const mammoth = await import("mammoth");
  const { htmlToMarkdown } = await import("./files.ts");
  const parts: string[] = [];
  for (const f of args.paths) {
    const w = await wordText(exists(String(f)));
    if (isLong(w)) {
      parts.push(wordMarkdown(w));
      continue;
    }
    const html = (await (mammoth.default ?? mammoth).convertToHtml({ path: exists(String(f)) })).value;
    parts.push(htmlToMarkdown(html));
  }
  const out = await writeDocx(safeName(args.output || "documents_fusionnes.docx"), String(args.title ?? ""), parts.join("\n\n"));
  return { text: `Merged ${args.paths.length} Word files into ${rel(out)} (text, headings, lists and tables kept; images are not copied).`, links: [out] };
}

// ------------------------------------------------------------------ PDF
function pageList(spec: unknown, total: number): number[] {
  if (Array.isArray(spec)) return spec.map(Number).filter((n) => n >= 1 && n <= total).map((n) => n - 1);
  const s = String(spec ?? "").trim();
  if (!s || s === "all") return Array.from({ length: total }, (_, i) => i);
  const out: number[] = [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)?\s*-\s*(\d+|end)?$/);
    if (m) {
      const a = Number(m[1] ?? 1), b = m[2] === "end" || !m[2] ? total : Number(m[2]);
      for (let i = a; i <= Math.min(b, total); i++) out.push(i - 1);
    } else if (Number(part) >= 1 && Number(part) <= total) out.push(Number(part) - 1);
  }
  return out;
}

export async function pdf_tools(args: {
  action: string; path?: string; paths?: string[]; pages?: string; degrees?: number; text?: string; every?: number; output?: string; position?: string;
}, o: { onStatus?: (s: string) => void } = {}): Promise<ToolOutput> {
  const { PDFDocument, StandardFonts, degrees, rgb } = await import("pdf-lib");
  const action = String(args.action || "info");
  const load = async (f: string) => PDFDocument.load(fs.readFileSync(exists(f)), { ignoreEncryption: true });
  const save = async (doc: any, name: string) => {
    const out = outFile(args.output || name, name, ".pdf");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, await doc.save());
    return out;
  };
  const base = args.path ? safeName(path.parse(String(args.path)).name) : "document";

  if (action === "merge") {
    const files = args.paths ?? [];
    if (files.length < 2) return { text: "ERROR: merge needs at least two PDF files in paths. To put the same file twice, write its path twice" };
    const doc = await PDFDocument.create();
    for (const f of files) {
      const src = await load(String(f));
      for (const pg of await doc.copyPages(src, src.getPageIndices())) doc.addPage(pg);
    }
    const out = await save(doc, "fusion.pdf");
    return { text: `Merged ${files.length} PDF files (${doc.getPageCount()} pages) into ${rel(out)}`, links: [out] };
  }
  if (action === "images_to_pdf") {
    const files = args.paths ?? (args.path ? [args.path] : []);
    if (!files.length) return { text: "ERROR: give the images in paths" };
    const doc = await PDFDocument.create();
    for (const f of files) {
      const p = exists(String(f));
      const data = fs.readFileSync(p);
      const ext = path.extname(p).toLowerCase();
      const img = ext === ".png" ? await doc.embedPng(data) : [".jpg", ".jpeg"].includes(ext) ? await doc.embedJpg(data) : null;
      if (!img) return { text: `ERROR: ${f} is not a PNG or JPG image` };
      const [W, H] = img.width > img.height ? [842, 595] : [595, 842];
      const s = Math.min((W - 40) / img.width, (H - 40) / img.height, 1);
      const page = doc.addPage([W, H]);
      page.drawImage(img, { x: (W - img.width * s) / 2, y: (H - img.height * s) / 2, width: img.width * s, height: img.height * s });
    }
    const out = await save(doc, "images.pdf");
    return { text: `Created ${rel(out)} with ${files.length} page(s)`, links: [out] };
  }
  if (!args.path) return { text: `ERROR: ${action} needs path` };
  const src = await load(args.path);
  const total = src.getPageCount();
  switch (action) {
    case "info": {
      const pages = src.getPages().slice(0, 3).map((p, i) => `page ${i + 1}: ${Math.round(p.getWidth())}×${Math.round(p.getHeight())} pt`);
      return { text: JSON.stringify({ file: args.path, pages: total, title: src.getTitle() ?? "", author: src.getAuthor() ?? "", created: src.getCreationDate()?.toISOString() ?? "", sizes: pages }) };
    }
    case "split": {
      const every = Math.max(1, Number(args.every) || 1);
      const folder = path.join(OUT, `${base}_pages`);
      fs.mkdirSync(folder, { recursive: true });
      const made: string[] = [];
      for (let i = 0; i < total; i += every) {
        const doc = await PDFDocument.create();
        const idx = Array.from({ length: Math.min(every, total - i) }, (_, k) => i + k);
        for (const pg of await doc.copyPages(src, idx)) doc.addPage(pg);
        const out = path.join(folder, every === 1 ? `page_${i + 1}.pdf` : `pages_${i + 1}-${idx[idx.length - 1] + 1}.pdf`);
        fs.writeFileSync(out, await doc.save());
        made.push(out);
      }
      return { text: `Split ${args.path} (${total} pages) into ${made.length} files in ${rel(folder)}`, links: made.slice(0, 30) };
    }
    case "extract":
    case "delete": {
      const chosen = pageList(args.pages, total);
      if (!chosen.length) return { text: `ERROR: give pages, e.g. "1-3,5" (the file has ${total} pages)` };
      const keep = action === "extract" ? chosen : src.getPageIndices().filter((i) => !chosen.includes(i));
      const doc = await PDFDocument.create();
      for (const pg of await doc.copyPages(src, keep)) doc.addPage(pg);
      const out = await save(doc, `${base}_${action === "extract" ? "extrait" : "sans_pages"}.pdf`);
      return { text: `${action === "extract" ? "Extracted" : "Kept"} ${keep.length} of ${total} pages → ${rel(out)}`, links: [out] };
    }
    case "reorder": {
      const order = pageList(args.pages, total);
      if (!order.length) return { text: `ERROR: give the new order in pages, e.g. "3,1,2"` };
      const doc = await PDFDocument.create();
      for (const pg of await doc.copyPages(src, order)) doc.addPage(pg);
      const out = await save(doc, `${base}_ordre.pdf`);
      return { text: `Reordered pages (${order.map((i) => i + 1).join(", ")}) → ${rel(out)}`, links: [out] };
    }
    case "rotate": {
      const fixed = [90, 180, 270, -90].includes(Number(args.degrees)) ? (Number(args.degrees) + 360) % 360 : 0;
      const chosen = args.pages ? pageList(args.pages, total) : src.getPageIndices();
      const { isReady, pagesLying } = await import("./docling.ts");
      if (!fixed) {
        // Each page is looked at: a guess would put a good page on its side.
        if (!isReady()) return { text: "ERROR: Nabih finds the direction of each page only with Docling (Settings, Docling: Install). Without it, ask the user which way the pages must turn, then give degrees: 90, 180 or 270 (clockwise)." };
        const turns = await pagesLying(exists(args.path), chosen.map((i) => i + 1), o.onStatus);
        const wrong = chosen.filter((i) => turns[i + 1]), unsure = chosen.filter((i) => turns[i + 1] == null).map((i) => i + 1);
        const doubt = unsure.length ? ` Not sure for page(s) ${unsure.join(", ")} (too little text): left as they are.` : "";
        if (!wrong.length) return { text: `Every page was looked at: they are already the right way up, so no file was made.${doubt} Do not turn them. Tell the user. If they meant the ORDER OF THE COLUMNS of a table (the first column at the end), that is changed in the Excel file, not by turning the PDF.` };
        for (const i of wrong) {
          const pg = src.getPage(i);
          pg.setRotation(degrees((pg.getRotation().angle + turns[i + 1]! + 360) % 360));
        }
        const out = await save(src, `${base}_rotation.pdf`);
        return { text: `Each page was looked at and turned the right way up: ${wrong.map((i) => `page ${i + 1} by ${turns[i + 1]}°`).join(", ")}${wrong.length + unsure.length < chosen.length ? "; the others were already right" : ""}.${doubt} → ${rel(out)}. The file is finished and complete: a scan has no text of its own, do not read it again to check.`, links: [out] };
      }
      const deg = fixed;
      for (const i of chosen) {
        const pg = src.getPage(i);
        pg.setRotation(degrees((pg.getRotation().angle + deg + 360) % 360));
      }
      const out = await save(src, `${base}_rotation.pdf`);
      const now = isReady() && chosen.length ? (await pagesLying(out, chosen.slice(0, 1).map((i) => i + 1), o.onStatus).catch(() => ({} as Record<number, number | null>)))[chosen[0] + 1] : null;
      return { text: `Rotated ${chosen.length} page(s) by ${deg}° → ${rel(out)}${now ? `\nWARNING: page ${chosen[0] + 1} is now NOT the right way up. Unless the user asked for exactly ${deg}°, call rotate again on ${args.path} WITHOUT degrees: Nabih finds the direction of each page.` : ""}`, links: [out] };
    }
    case "page_numbers":
    case "watermark": {
      const font = await src.embedFont(action === "watermark" ? StandardFonts.HelveticaBold : StandardFonts.Helvetica);
      const text = String(args.text ?? (action === "watermark" ? "CONFIDENTIEL" : ""));
      if (action === "watermark" && /[^\x20-\x7E\u00A0-\u00FF]/.test(text)) {
        return { text: "ERROR: the watermark text must use Latin letters (e.g. CONFIDENTIEL, COPIE, PROJET). For Arabic text, put it in the Word file before converting it to PDF." };
      }
      src.getPages().forEach((pg, i) => {
        const { width, height } = pg.getSize();
        if (action === "watermark") {
          const size = Math.min(width, height) / Math.max(6, text.length * 0.62);
          pg.drawText(text, { x: width / 2 - (font.widthOfTextAtSize(text, size) * 0.7) / 2, y: height / 2 - size, size, font, color: rgb(0.75, 0.1, 0.1), opacity: 0.18, rotate: degrees(35) });
        } else {
          const label = text ? text.replace("{n}", String(i + 1)).replace("{total}", String(total)) : `${i + 1} / ${total}`;
          const size = 10;
          pg.drawText(label, { x: width / 2 - font.widthOfTextAtSize(label, size) / 2, y: 20, size, font, color: rgb(0.25, 0.25, 0.25) });
        }
      });
      const out = await save(src, `${base}_${action === "watermark" ? "filigrane" : "numerote"}.pdf`);
      return { text: `${action === "watermark" ? `Watermark "${text}"` : "Page numbers"} added on ${total} pages → ${rel(out)}`, links: [out] };
    }
    default:
      return { text: "ERROR: action must be info, merge, split, extract, delete, reorder, rotate, page_numbers, watermark or images_to_pdf" };
  }
}

// ------------------------------------------------------------------ conversions
function mdToHtml(md: string, title = ""): string {
  const inline = (s: string) => xmlEsc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(?<![\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])/g, "<i>$1</i>").replace(/(?<!!)\[([^\]\n]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g, '<a href="$2">$1</a>');
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s) continue;
    if (s.startsWith("|")) {
      const block: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) block.push(lines[i++].trim());
      i--;
      const rows = block.filter((l) => !/^\|?\s*:?-{2,}/.test(l)).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      out.push(`<table>${rows.map((r, k) => `<tr>${r.map((c) => (k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join("")}</tr>`).join("")}</table>`);
    } else if (/^#{1,3} /.test(s)) {
      const n = s.match(/^#+/)![0].length;
      // The first line of a report is its title.
      out.push(`<h${n}${n === 1 && !out.length ? ' class="title"' : ""}>${inline(s.slice(n + 1))}</h${n}>`);
    } else if (/^[-*•] /.test(s)) out.push(`<ul><li>${inline(s.slice(2))}</li></ul>`);
    else if (/^!\[[^\]]*\]\(((?:[^()]|\([^()]*\))+)\)$/.test(s)) {
      const src = s.match(/\]\(((?:[^()]|\([^()]*\))+)\)$/)![1];
      try {
        const p = workPath(decodeURIComponent(src));
        if (fs.existsSync(p)) out.push(`<p class="img"><img src="data:${p.endsWith(".svg") ? "image/svg+xml" : p.endsWith(".png") ? "image/png" : "image/jpeg"};base64,${fs.readFileSync(p).toString("base64")}"></p>`);
      } catch { /* skip */ }
    } else out.push(`<p${/^\*[^*].*\*$/.test(s) ? ' class="small"' : /^\d{1,3}[.)]\s/.test(s) ? ' class="nth"' : ""}>${inline(s)}</p>`);
  }
  const rtl = AR.test(md);
  return `<!DOCTYPE html><html lang="${rtl ? "ar" : "fr"}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${xmlEsc(title)}</title><style>
${paperCss(rtl)}
</style></head><body>${out.join("\n").replace(/<\/ul>\n<ul>/g, "")}</body></html>`;
}

export async function convert_file(args: { path: string; to: string; output?: string; sheet?: string; landscape?: boolean; layout?: string }, o: { model?: string; onStatus?: (s: string) => void; signal?: AbortSignal } = {}): Promise<ToolOutput> {
  if (!args.path) return { text: 'ERROR: path is missing: the file to convert, for example path "list.pdf", to "docx".' };
  const p = exists(args.path);
  const ext = path.extname(p).toLowerCase();
  const to = String(args.to || "").toLowerCase().replace(/^\./, "").replace("excel", "xlsx").replace("word", "docx").replace("text", "txt").replace("markdown", "md");
  const base = args.output ? path.parse(args.output).name : path.parse(p).name;
  const tableExt = [".xlsx", ".xls", ".xlsm", ".csv", ".ods", ".tsv"];
  const { htmlToPdf, svgToPng, htmlToPng } = await import("./render.ts");
  const noRenderer = "ERROR: PDF and PNG conversion needs the Nabih desktop app (it uses its built-in browser). In the browser version, open the document in the File Studio and use its PDF export.";
  const writeOut = (ext2: string, data: Buffer | string) => {
    const out = outFile(base, base, ext2);
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(out, data);
    return { text: `Converted ${args.path} to ${rel(out)}`, links: [out] };
  };

  if (tableExt.includes(ext) && ["csv", "json", "xlsx", "md"].includes(to)) {
    const { convertTable } = await import("./excelTools.ts");
    return convertTable(args.path, to, args.output, args.sheet);
  }
  if (tableExt.includes(ext) && (to === "pdf" || to === "docx" || to === "html")) {
    const f = loadFrame(args.path, args.sheet ?? "");
    const md = [`| ${f.columns.join(" | ")} |`, `| ${f.columns.map(() => "---").join(" | ")} |`, ...f.rows.slice(0, upTo(2000, 20_000)).map((r) => `| ${f.columns.map((c) => String(r[c] ?? "").replace(/\|/g, "/")).join(" | ")} |`)].join("\n");
    if (to === "docx") {
      const out = await writeDocx(`${base}.docx`, "", md);
      return { text: `Converted ${args.path} to ${rel(out)}`, links: [out] };
    }
    const html = mdToHtml(md, path.parse(p).name);
    if (to === "html") return writeOut(".html", html);
    const pdf = await htmlToPdf(html, args.landscape ?? f.columns.length > 6);
    return pdf ? writeOut(".pdf", pdf) : { text: noRenderer };
  }
  if ((ext === ".docx" || ext === ".pdf") && ["xlsx", "csv", "json"].includes(to)) {
    const { extract_tables } = await import("./tables.ts");
    if (to === "xlsx") return extract_tables({ path: args.path, output: args.output });
    const { asTable } = await import("./tables.ts");
    const { convertTable } = await import("./excelTools.ts");
    return convertTable(await asTable(args.path), to, args.output || base);
  }
  if (ext === ".docx") {
    const mammoth = await import("mammoth");
    const m = mammoth.default ?? mammoth;
    const w = await wordText(p);
    if (to === "txt") return writeOut(".txt", wordPlain(w));
    const { htmlToMarkdown } = await import("./files.ts");
    const md = isLong(w) ? wordMarkdown(w) : htmlToMarkdown((await m.convertToHtml({ path: p }, { styleMap: ["p[style-name='Title'] => h1:fresh"] })).value
      // A line in italics with links in it comes in pieces: one line again.
      .replace(/<p>(<em>(?:(?!<\/p>).)*<a (?:(?!<\/p>).)*)<\/p>/g, (_x: string, l: string) => `<p>*${l.replace(/<\/?em>/g, "").trim()}*</p>`)
      .replace(/<em>(?!\s)([^*]+?)(?<!\s)<\/em>/g, "*$1*").replace(/<a href="(https?:[^"]+)"[^>]*>([^<\]]+)<\/a>/g, "[$2]($1)"));
    if (to === "md") return writeOut(".md", md);
    const page = mdToHtml(md);
    if (to === "html") return writeOut(".html", page);
    if (to === "pdf") {
      const pdf = await htmlToPdf(page, args.landscape);
      return pdf ? writeOut(".pdf", pdf) : { text: noRenderer };
    }
  }
  if (ext === ".pptx" && to === "pdf") {
    const { deckOf, deckPrint, inline } = await import("./pptxView.ts");
    const pdf = await htmlToPdf(deckPrint(await deckOf(p, inline), path.parse(p).name), false, true);
    return pdf ? writeOut(".pdf", pdf) : { text: noRenderer };
  }
  if (ext === ".pptx" && (to === "txt" || to === "md")) {
    const { pptxText } = await import("./officeEdit.ts");
    return writeOut(`.${to}`, await pptxText(p));
  }
  if (ext === ".pdf" && (to === "png" || to === "jpg")) {
    const { PDFParse } = await import("pdf-parse"), { createCanvas, loadImage } = (await import("@napi-rs/canvas")) as any;
    const parser = new PDFParse({ data: fs.readFileSync(p) });
    try {
      const total = (await parser.getInfo()).total, made: string[] = [], dir = total > 1 ? path.join(OUT, `${base}_images`) : OUT;
      if (total > 200) return { text: `ERROR: ${total} pages: take out the ones needed first with pdf_tools extract.` };
      for (let n = 1; n <= total && !o.signal?.aborted; n++) {
        o.onStatus?.(`Page ${n}/${total} as a picture…`);
        const [g] = (await parser.getScreenshot({ partial: [n], desiredWidth: 1800, imageDataUrl: false, imageBuffer: true } as any)).pages as any[];
        let data = Buffer.from(g.data);
        if (to === "jpg") {
          const i = await loadImage(data), c = createCanvas(i.width, i.height), x = c.getContext("2d");
          (x.fillStyle = "#fff"), x.fillRect(0, 0, c.width, c.height), x.drawImage(i, 0, 0);
          data = await c.encode("jpeg", 88);
        }
        const out = total > 1 ? path.join(dir, `${base}_page_${n}.${to}`) : outFile(args.output || `${base}.${to}`, `${base}.${to}`, `.${to}`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, data);
        made.push(out);
      }
      return { text: `${made.length} page(s) of ${args.path} saved as pictures: ${made.slice(0, 5).map(rel).join(", ")}${made.length > 5 ? "…" : ""}`, links: made.slice(0, 30) };
    } finally { await parser.destroy(); }
  }
  if (ext === ".pdf" && (to === "txt" || to === "md" || to === "docx")) {
    const { pdfMarkdown } = await import("./pdfText.ts");
    if (to === "docx") {
      const { doclingPages } = await import("./docling.ts");
      const { allPages, pdfToWord } = await import("./pdfWord.ts");
      const all = await allPages(p);
      const quick = all.filter((g) => !doclingPages(p).has(g.page)).length;
      const same = /same|exact|ident|m[êe]me/i.test(args.layout ?? "");
      if (!same && !quick && doclingPages(p).size) {
        const { CHART_MODEL, readFigures } = await import("./pdfFigures.ts"), { smartWord, understands } = await import("./smartWord.ts");
        const seen = await readFigures(p, o);
        // Charts are understood and made again; a letter or a form keeps its layout, unless a better one is asked.
        const s = /better|rewrit|clean|smart/i.test(args.layout ?? "") || understands([...doclingPages(p).values()]) ? await smartWord(p) : null;
        if (s) {
          const r = writeOut(".docx", s.data);
          const say = [
            `${s.pages} page(s) of the PDF understood and written again as a clean Word file: titles, paragraphs, ${s.tables} table(s)`,
            s.charts ? `${s.charts} chart(s) made again as real Word charts, each with its data in a table (a click on the chart and "Edit data" changes them)` : "",
            s.measured ? `${s.measured} of these charts had no figures written on them: the values were measured, they are marked ≈ and the original picture is beside the new chart` : "",
            s.pictures ? `${s.pictures} picture(s) kept as they are${s.described ? `, ${s.described} of them explained in a few words` : ""}` : "",
          ].filter(Boolean).join("; ");
          const more = [...s.notes.slice(0, 12), seen.needsModel ? `${seen.unread} chart(s) need a model that sees pictures. The user can install the small one for charts (3.3 GB) with this command in cmd, then ask again: ollama pull ${CHART_MODEL}` : ""].filter(Boolean);
          return { ...r, text: `${r.text}: ${say}.${more.length ? `\nTell the user:\n- ${more.join("\n- ")}` : ""}\n(For a copy with exactly the layout of the PDF instead: layout "same".)` };
        }
      }
      const w = await pdfToWord(all);
      if (w) {
        const r = writeOut(".docx", w.data);
        return { ...r, text: `${r.text}: ${w.pages} page(s), ${w.tables} table(s), ${w.pictures} picture(s), ${quick ? `the text and the tables (${quick === all.length ? "" : `${quick} of the pages `}read by the quick reader, without pictures; some lines of a table can be cut in two: tell the user to check them)` : "with the layout of the PDF (titles, sizes, tables and pictures in their place)"}. It can be edited in Word.` };
      }
    }
    const exact = to === "docx" ? null : await pdfMarkdown(p).catch(() => null);
    if (exact) return writeOut(to === "md" ? ".md" : ".txt", exact);
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: fs.readFileSync(p) });
    try {
      const text = (await parser.getText()).text.replace(/\n{3,}/g, "\n\n").trim();
      if (!text) return { text: "ERROR: no text in this PDF (it may be a scanned image)." };
      if (to === "docx") {
        const out = await writeDocx(`${base}.docx`, "", text);
        return { text: `Converted ${args.path} to ${rel(out)} (text only: the layout of a PDF cannot be recovered exactly)`, links: [out] };
      }
      return writeOut(to === "md" ? ".md" : ".txt", text);
    } finally {
      await parser.destroy();
    }
  }
  if ([".md", ".txt"].includes(ext)) {
    const text = fs.readFileSync(p, "utf-8");
    if (to === "docx") {
      const out = await writeDocx(`${base}.docx`, "", text);
      return { text: `Converted ${args.path} to ${rel(out)}`, links: [out] };
    }
    if (to === "html") return writeOut(".html", mdToHtml(text));
    if (to === "pdf") {
      const pdf = await htmlToPdf(mdToHtml(text), args.landscape);
      return pdf ? writeOut(".pdf", pdf) : { text: noRenderer };
    }
  }
  if (ext === ".svg" && (to === "png" || to === "pdf")) {
    const svg = fs.readFileSync(p, "utf-8");
    if (to === "png") {
      const r = await svgToPng(svg);
      return r ? writeOut(".png", r.png) : { text: noRenderer };
    }
    const pdf = await htmlToPdf(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0}svg{width:100%;height:auto}</style></head><body>${svg.replace(/^<\?xml[^>]*>/, "")}</body></html>`, args.landscape ?? true);
    return pdf ? writeOut(".pdf", pdf) : { text: noRenderer };
  }
  if ((ext === ".html" || ext === ".htm") && (to === "pdf" || to === "png")) {
    const html = fs.readFileSync(p, "utf-8");
    const data = to === "pdf" ? await htmlToPdf(html, args.landscape) : await htmlToPng(html, 1400, 900);
    return data ? writeOut(`.${to}`, data) : { text: noRenderer };
  }
  if ([".png", ".jpg", ".jpeg"].includes(ext) && to === "pdf") return pdf_tools({ action: "images_to_pdf", paths: [args.path], output: args.output || `${base}.pdf` });
  return { text: `ERROR: cannot convert ${ext} to ${to}.${MAKER[`.${to}`] && !whole() ? "" : to === "pptx" ? " A presentation is made with create_presentation: read this file, then give it the slides." : ""} Supported: Excel/CSV ↔ csv, json, xlsx, md, pdf, docx, html; Word → pdf, txt, md, html, xlsx (tables); PowerPoint → pdf, txt, md; PDF → txt, md, docx, xlsx (tables), png and jpg (each page); md/txt → docx, pdf, html; svg → png, pdf; html → pdf, png; images → pdf.` };
}

// ------------------------------------------------------------------ PowerPoint
interface SlideSpec {
  title?: string; subtitle?: string; bullets?: string[] | string; text?: string; image?: string; table?: { columns: string[]; rows: unknown[][] };
  table_from?: string; notes?: string; layout?: string; source?: string;
}

/** A slide as the model wrote it: other spellings, several lines in one bullet, Markdown tables in the text. */
function slideSpec(raw: any): SlideSpec {
  const s: any = raw && typeof raw === "object" ? { ...raw } : { text: String(raw ?? "") };
  const pick = (...keys: string[]) => keys.map((k) => s[k]).find((v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length));
  const body = pick("bullets", "bullet_points", "bulletPoints", "bulleted_lists", "bullet_list", "points", "items", "content", "text", "body");
  const lines = (Array.isArray(body) ? body : body ? [body] : [])
    .flatMap((b: any) => String(typeof b === "object" && b ? b.text ?? b.content ?? JSON.stringify(b) : b).split(/\r?\n/))
    .map((l: string) => l.trim())
    .filter(Boolean);
  const isRow = (l: string) => /^\|.*\|$/.test(l);
  let table = s.table;
  if (!table && !s.table_from) {
    const rows = lines.filter((l) => isRow(l) && !/^\|[\s:|-]+\|$/.test(l)).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.replace(/\*\*/g, "").trim()));
    if (rows.length > 1) table = { columns: rows[0], rows: rows.slice(1) };
  }
  return { ...s, title: pick("title", "heading"), image: pick("image", "image_path", "img", "picture"), table, bullets: lines.filter((l) => !isRow(l)) };
}

type Notes = string[];
const said = (e: any) => String(e?.message ?? e);
async function slidePicture(src: string, notes: Notes): Promise<Picture | null> {
  try {
    // A page or a drawing of the user, or a part of it: "tree.svg [0, 20, 50, 40]" (left, top, width, height in hundredths).
    const asked = /^(.*\.(?:html?|svg|png|jpe?g|webp|pptx|pdf))\s*[[(#]\s*([\d.,;\s%]+)[\])]?\s*$/i.exec(src), drawn = /\.html?$/i.test(src) && !/^https?:/i.test(src);
    if (asked || drawn) {
      const { partOf, viewsOf } = await import("./view.ts");
      const file = findImage(asked ? asked[1] : src)?.path ?? exists(asked ? asked[1] : src);
      const [v] = await viewsOf(file, { part: asked ? partOf(asked[2]) : undefined });
      if (!v) throw new Error(`${src} could not be drawn`);
      return { data: `data:image/png;base64,${v.png.toString("base64")}`, w: v.w, h: v.h };
    }
    const found = findImage(src);
    if (!found || !/\.svg$/i.test(found.path)) {
      const g = await getPicture(src);
      if (g.note) notes.push(g.note);
      return { data: `data:image/${g.ext === "png" ? "png" : "jpeg"};base64,${g.data.toString("base64")}`, w: g.w, h: g.h, ...(!found && g.ext === "jpg" ? { photo: true } : {}) };
    }
    if (found.note) notes.push(found.note);
    const { svgView } = await import("./view.ts");
    const svg = fs.readFileSync(found.path, "utf-8");
    const v = await svgView(svg).catch(() => null), r = v && { png: v.png, width: v.w, height: v.h };
    const vb = svg.match(/viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/);
    if (r) return { data: `data:image/png;base64,${r.png.toString("base64")}`, w: r.width, h: r.height };
    return { data: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, w: Number(vb?.[1] ?? 900), h: Number(vb?.[2] ?? 600) };
  } catch (err) {
    notes.push(said(err));
    return null;
  }
}

/** A slide as the model gives it, ready to be drawn: its table read from its file, its chart checked, its picture found. */
export async function slidePage(raw: SlideSpec, notes: Notes, kept?: Picture | null): Promise<Slide> {
  const { chartPoints } = await import("./video.ts");
  const s = slideSpec(raw);
  let table = s.table && Array.isArray(s.table.columns) && s.table.columns.length ? { columns: s.table.columns.map(String), rows: (Array.isArray(s.table.rows) ? s.table.rows : []).map((r) => (Array.isArray(r) ? r : Object.values(r ?? {}))) } : undefined;
  if (!table && s.table_from) {
    const f = loadFrame(s.table_from);
    table = { columns: f.columns.slice(0, 8), rows: f.rows.slice(0, 14).map((r) => f.columns.slice(0, 8).map((c) => r[c])) };
    if (f.rows.length > 14) notes.push(`slide "${s.title}": only the first 14 rows of ${s.table_from} fit`);
    if (f.columns.length > 8) notes.push(`slide "${s.title}": only the first 8 columns of ${s.table_from} fit`);
  }
  if (table && table.rows.length > 26) {
    notes.push(`slide "${s.title}": only the first 26 of ${table.rows.length} rows fit: use several slides`);
    table.rows = table.rows.slice(0, 26);
  }
  const given = (raw as any)?.chart ?? (raw as any)?.chart_data;
  const data = given ? chartPoints(given.data ?? given.values ?? given) : [];
  if (given && !data.length) notes.push(`slide "${s.title ?? ""}": the chart has no usable data ([{label, value}])`);
  const img = kept !== undefined ? kept : s.image ? await slidePicture(s.image, notes) : null;
  if (s.image && !img) notes.push(`slide "${s.title ?? ""}" has NO image (${s.image})`);
  const bullets = s.bullets as string[];
  const compare = (Array.isArray((raw as any)?.compare) ? (raw as any).compare : []).map((c: any) => ({ title: String(c?.title ?? c?.label ?? ""), points: (Array.isArray(c?.points ?? c?.bullets) ? c.points ?? c.bullets : [c?.points ?? c?.text ?? ""]).map(String).filter(Boolean) })).filter((c: any) => c.title || c.points.length);
  if (!bullets.length && !compare.length && !table && !img && !data.length && !s.subtitle && !/section|title|closing/i.test(String(s.layout ?? ""))) notes.push(`slide "${s.title ?? ""}" is EMPTY: give bullets, table, chart or image`);
  // A line joins moments: things side by side (cars, phosphates, planes) are bars.
  const TIME = /\d|^(?:jan|f[ée]v|feb|mar|avr|apr|mai|may|jui|jun|jul|ao[uû]|aug|sep|oct|nov|d[ée]c|lun|mon|tue|wed|thu|fri|sat|sun|week|day|month|semaine|jour|mois|يناير|فبراير|مارس|أبريل|ماي|يونيو|يوليوز|غشت|شتنبر|أكتوبر|نونبر|دجنبر)/i;
  const joined = (t: string) => (t === "line" && data.filter((d: any) => TIME.test(String(d.label).trim())).length * 2 < data.length ? "bar" : t);
  return {
    title: String(s.title ?? ""), subtitle: s.subtitle ? String(s.subtitle) : undefined, label: (raw as any)?.label ? String((raw as any).label).slice(0, 40) : undefined, bullets, layout: s.layout, table, img,
    ...(compare.length > 1 ? { compare } : {}), notes: s.notes ? String(s.notes) : undefined, ...(s.source ? { source: String(s.source).slice(0, 220) } : {}), chart: data.length ? { type: joined(String(given.type ?? given.kind ?? (raw as any).chart_type ?? "bar")), data } : undefined,
  };
}

/** Backgrounds already drawn. */
const grounds = new Map<string, string>();
/** The file of these slides. */
export async function deckBuffer(o: Omit<Parameters<typeof drawSlides>[1], "back">): Promise<Buffer> {
  const mod: any = await import("pptxgenjs");
  const PptxGen = mod.default?.default ?? mod.default ?? mod;
  const pres = new PptxGen();
  // 13.33 x 7.5 in, or the shape of another presentation.
  if (o.width && Math.abs(o.width - 13.333) > 0.01) (pres.defineLayout({ name: "OWN", width: o.width, height: 7.5 }), (pres.layout = "OWN"));
  else pres.layout = "LAYOUT_WIDE";
  if (o.rtl) pres.rtlMode = true;
  const { svgToPng } = await import("./render.ts");
  const { look } = o;
  const drawn = async (png: Buffer) => {
    const { createCanvas, loadImage } = (await import("@napi-rs/canvas")) as any;
    const c = createCanvas(1920, 1080), g = c.getContext("2d");
    // An Arabic title is on the right: what is drawn behind goes to the left.
    if (o.rtl) (g.translate(1920, 0), g.scale(-1, 1));
    g.drawImage(await loadImage(png), 0, 0, 1920, 1080);
    return `data:image/jpeg;base64,${(await c.encode("jpeg", 90)).toString("base64")}`;
  };
  const styled = async (cover: boolean) => {
    const st = look.style!, key = `${st.id}${st.accent}${cover}${Boolean(o.rtl)}`, known = grounds.get(key);
    if (known) return known;
    const { styleGround } = await import("./slides.ts");
    const r = await svgToPng(styleGround(st, cover)).catch(() => null);
    if (r) grounds.set(key, await drawn(r.png));
    return grounds.get(key);
  };
  const house = async () => {
    if (look.plain) return undefined;
    const ground = look.dark ? look.page : look.blue, key = `${ground}${look.blue}${Boolean(o.rtl)}`, known = grounds.get(key);
    if (known) return known;
    const r = await svgToPng(houseGround(ground, look.dark, look.blue)).catch(() => null);
    if (!r) return undefined;
    if (grounds.size > 20) grounds.clear();
    grounds.set(key, await drawn(r.png));
    return grounds.get(key);
  };
  const front = o.only !== "page" || o.slides.some((d) => /^(section|divider|chapter)/i.test(d.layout ?? "")), art = look.style && !look.plain;
  const back = {
    cover: !front ? undefined : art ? await styled(true) : await house(),
    page: o.only === "cover" || !art ? undefined : await styled(false),
  };
  drawSlides(pres, { ...o, back });
  return (await pres.write({ outputType: "nodebuffer" })) as Buffer;
}

/** What makes a deck look like no work was put in it, told to a model that can do better. */
function deckNotes(pages: Slide[]): string[] {
  const out: string[] = [];
  const shows = (p: Slide) => Boolean(p.img || p.chart || p.table || p.compare?.length || /figures|steps|quote|statement|section|photo|picture/.test(p.layout ?? "") || p.bullets.filter((b) => /^\W*[\d.,\s]+\s*(%|[^\s:]{0,6})\s*[:：]/.test(b)).length > 1);
  const plain = pages.filter((p) => !shows(p)).length;
  if (pages.length < 5) out.push(`only ${pages.length} slide(s) after the title: enough only if the user asked for so few`);
  if (pages.length > 2 && plain > pages.length / 2) out.push(`${plain} of ${pages.length} slides are only lines of text: show the facts (chart, table, large figures, compare, steps, a drawing or a part of one)`);
  const empty = pages.filter((p) => /^(overview|introduction|agenda|contents?|analysis|details?|key (points|features|findings)|features|results?|summary|conclusions?|background|aper[çc]u|analyse|d[ée]tails|r[ée]sultats?|r[ée]sum[ée]|sommaire|مقدمة|تمهيد|تحليل|نتائج|خلاصة|خاتمة|تفاصيل)$/i.test(p.title.trim()));
  if (empty.length) out.push(`titles that say nothing: ${empty.map((p) => `"${p.title}"`).join(", ")}. Write the message of the slide with its fact`);
  if (pages.length > 2 && !pages.some((p) => p.notes)) out.push("no notes for the speaker");
  return out;
}
export async function create_presentation(args: { filename?: string; title?: string; subtitle?: string; slides: SlideSpec[]; theme?: string; accent?: string; label?: string; cover_image?: string }): Promise<ToolOutput> {
  const slides = Array.isArray(args.slides) ? args.slides : [];
  const rtl = AR.test(JSON.stringify(args));
  const notes: string[] = [];
  const pages: Slide[] = [];
  for (const raw of slides) {
    const s: any = raw && typeof raw === "object" ? { ...raw } : { text: String(raw ?? "") };
    if (!s.title && !s.heading && slides.length === 1 && args.title) s.title = String(args.title);
    pages.push(await slidePage(s, notes));
  }
  const imagesIn = pages.filter((d) => d.img).length + (args.cover_image ? 1 : 0);
  // The slide that closes is the last one.
  const end = pages.findIndex((d) => /^\W*(closing|conclusions?|thank you|thanks|merci|cl[ôo]ture|خاتمة|خلاصة|الختام|شكرا)/i.test(d.title));
  if (end > 0 && end < pages.length - 1 && !pages.slice(end + 1).some((d) => /annex|appendix|source|ملحق|مصادر/i.test(d.title))) pages.push(...pages.splice(end, 1));
  const accent = args.accent ? hexColor(args.accent) : undefined;
  if (args.accent && !accent) notes.push(`colour not understood: ${args.accent}`);
  // The green design is the one of the house; the blue and the dark ones are for those who ask.
  const { styleNamed } = await import("./slides.ts");
  const theme = styleNamed(args.theme) ?? (/dark|sombre|noir|داكن/i.test(String(args.theme ?? "")) ? "dark" : /blue|bleu|أزرق/i.test(String(args.theme ?? "")) ? "blue" : "green");
  const title = String(args.title || pages[0]?.title || "Présentation"), subtitle = String(args.subtitle ?? ""), label = args.label ? String(args.label).slice(0, 40) : undefined;
  const front = args.cover_image ? await slidePicture(String(args.cover_image), notes) : null;
  const buf = await deckBuffer({ title, subtitle, slides: pages, look: lookOf(theme, accent), rtl, label, front });
  const out = outFile(args.filename, "presentation.pptx", ".pptx");
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(out, buf);
  const { rememberDeck, forgetVersions } = await import("./slideEdit.ts");
  forgetVersions(out);
  await rememberDeck(buf, { title, subtitle, label, pages, theme, accent, front }).catch(() => {});
  if (whole()) notes.push(...deckNotes(pages));
  return { text: `PowerPoint saved: ${rel(out)} (${slides.length + 1} slides including the title slide${imagesIn ? `, ${imagesIn} image(s) inserted` : ""})${notes.length ? `\nNOTE: ${notes.join("; ")}` : ""}`, links: [out] };
}

// ------------------------------------------------------------------ diagrams
interface DNode { id: string; label: string; shape?: string }
export function create_diagram(args: { title?: string; nodes?: DNode[]; edges?: Array<{ from: string; to: string; label?: string }>; steps?: string[]; direction?: string }) {
  let nodes: DNode[] = Array.isArray(args.nodes) ? args.nodes.map((n, i) => ({ id: String(n.id ?? i), label: String(n.label ?? n.id ?? ""), shape: n.shape })) : [];
  let edges = Array.isArray(args.edges) ? args.edges.map((e) => ({ from: String(e.from), to: String(e.to), label: e.label ? String(e.label) : "" })) : [];
  if (!nodes.length && Array.isArray(args.steps)) {
    nodes = args.steps.map((s, i) => ({ id: `s${i}`, label: String(s), shape: i === 0 || i === args.steps!.length - 1 ? "terminal" : /\?$|؟$/.test(String(s)) ? "decision" : "box" }));
    edges = nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id, label: "" }));
  }
  if (!nodes.length) return { error: "ERROR: give nodes (and edges) or steps" };
  for (const e of edges) for (const id of [e.from, e.to]) if (!nodes.some((n) => n.id === id)) nodes.push({ id, label: id });
  // Layers: longest path from the roots (cycles are cut).
  const layer = new Map<string, number>(nodes.map((n) => [n.id, 0]));
  for (let k = 0; k < nodes.length; k++) for (const e of edges) if (layer.get(e.to)! < layer.get(e.from)! + 1 && layer.get(e.from)! + 1 < nodes.length) layer.set(e.to, layer.get(e.from)! + 1);
  const layers: DNode[][] = [];
  for (const n of nodes) (layers[layer.get(n.id)!] ??= []).push(n);
  const compact = layers.filter(Boolean);
  const horizontal = args.direction === "LR" || args.direction === "RL";
  const wrapL = (t: string) => {
    const out: string[] = [];
    let cur = "";
    for (const w of t.split(/\s+/)) {
      if (cur && (cur + " " + w).length > 22) out.push(cur), (cur = w);
      else cur = cur ? `${cur} ${w}` : w;
    }
    if (cur) out.push(cur);
    return out.slice(0, 4);
  };
  const BW = 210, BH = 74, GX = 50, GY = 70, top = args.title ? 70 : 20;
  const maxPer = Math.max(...compact.map((l) => l.length));
  const W = horizontal ? compact.length * (BW + GX) + 60 : Math.max(500, maxPer * (BW + GX) + 60);
  const H = horizontal ? top + maxPer * (BH + GY) + 40 : top + compact.length * (BH + GY) + 20;
  const pos = new Map<string, { x: number; y: number }>();
  compact.forEach((l, li) => l.forEach((n, i) => {
    if (horizontal) {
      const span = l.length * (BH + GY) - GY;
      const x = args.direction === "RL" ? W - 30 - BW / 2 - li * (BW + GX) : 30 + BW / 2 + li * (BW + GX);
      pos.set(n.id, { x, y: top + (H - top - 40 - span) / 2 + i * (BH + GY) + BH / 2 });
    } else {
      const span = l.length * (BW + GX) - GX;
      pos.set(n.id, { x: (W - span) / 2 + i * (BW + GX) + BW / 2, y: top + li * (BH + GY) + BH / 2 });
    }
  }));
  const esc = (s: string) => xmlEsc(s).replace(/"/g, "&quot;");
  const shapes = nodes.map((n) => {
    const { x, y } = pos.get(n.id)!;
    const lines = wrapL(n.label);
    const fill = n.shape === "terminal" ? "#2f5d46" : n.shape === "decision" ? "#fdf3d8" : "#eef4f0";
    const ink = n.shape === "terminal" ? "#ffffff" : "#16241d";
    const shape = n.shape === "decision"
      ? `<polygon points="${x},${y - BH / 2 - 8} ${x + BW / 2 + 8},${y} ${x},${y + BH / 2 + 8} ${x - BW / 2 - 8},${y}" fill="${fill}" stroke="#b08900" stroke-width="1.5"/>`
      : `<rect x="${x - BW / 2}" y="${y - BH / 2}" width="${BW}" height="${BH}" rx="${n.shape === "terminal" ? BH / 2 : 10}" fill="${fill}" stroke="#2f5d46" stroke-width="1.5"/>`;
    const text = lines.map((l, i) => `<text x="${x}" y="${y + (i - (lines.length - 1) / 2) * 17 + 5}" text-anchor="middle" font-size="14" fill="${ink}"${AR.test(l) ? ' direction="rtl"' : ""}>${esc(l)}</text>`).join("");
    return shape + text;
  });
  const arrows = edges.map((e) => {
    const a = pos.get(e.from)!, b = pos.get(e.to)!;
    let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y;
    if (horizontal) { x1 += (b.x > a.x ? 1 : -1) * BW / 2; x2 -= (b.x > a.x ? 1 : -1) * (BW / 2 + 4); }
    else { y1 += (b.y >= a.y ? 1 : -1) * BH / 2; y2 -= (b.y >= a.y ? 1 : -1) * (BH / 2 + 4); }
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const d = horizontal ? `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`;
    return `<path d="${d}" fill="none" stroke="#51635a" stroke-width="1.6" marker-end="url(#arr)"/>` + (e.label ? `<text x="${mx}" y="${my - 4}" text-anchor="middle" font-size="12.5" fill="#7a4b00" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(e.label)}</text>` : "");
  });
  const title = String(args.title ?? "");
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Tahoma, Arial, sans-serif">
<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#51635a"/></marker></defs>
<rect width="100%" height="100%" fill="#fff"/>
${title ? `<text x="${W / 2}" y="40" text-anchor="middle" font-size="20" font-weight="bold"${AR.test(title) ? ' direction="rtl"' : ""}>${esc(title)}</text>` : ""}
${arrows.join("\n")}
${shapes.join("\n")}
</svg>`;
  return { svg, title: title || "diagramme" };
}

// ------------------------------------------------------------------ files
const TEXTY = new Set([".txt", ".md", ".csv", ".tsv", ".json", ".html", ".htm", ".xml", ".svg", ".log"]);

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  let list: fs.Dirent[] = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out; // a folder Windows keeps closed
  }
  for (const e of list) {
    if (/^(\.|~\$|node_modules$|__pycache__$|\$RECYCLE\.BIN$|System Volume Information$)/i.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
    if (out.length > 3000) break;
  }
  return out;
}

/** A text file. In a terminal, code and any other file without binary content too. */
const texty = (p: string) => {
  if (TEXTY.has(path.extname(p).toLowerCase())) return true;
  if (!CLI || !fs.existsSync(p)) return false;
  const fd = fs.openSync(p, "r");
  try {
    const b = Buffer.alloc(4000);
    return !b.subarray(0, fs.readSync(fd, b, 0, 4000, 0)).includes(0) && !/\.(pdf|docx?|xlsx?|pptx?|zip)$/i.test(p);
  } finally {
    fs.closeSync(fd);
  }
};
const NOT_TEXT = /\.(docx?|xlsx?|xlsm|pptx?|pdf|odt|ods|zip|rar|7z|png|jpe?g|gif|webp|bmp|ico|mp[34]|wav|ogg|m4a|avi|mkv|exe|dll|msi|scr|com)$/i;

const globRe = (g: string) => new RegExp("^" + g.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i");

export function find_files(args: { pattern?: string; folder?: string }): ToolOutput {
  const root = args.folder ? workPath(args.folder) : WORK;
  const pat = String(args.pattern ?? "*").trim() || "*";
  const re = pat.includes("*") ? globRe(pat) : null;
  const hits = walk(root).filter((p) => isMine(p) && (re ? re.test(path.basename(p)) || re.test(rel(p)) : rel(p).toLowerCase().includes(pat.toLowerCase())));
  return {
    text: hits.length
      ? hits.slice(0, upTo(200, 4000)).map((p) => {
          const st = fs.statSync(p);
          return `${rel(p)}  (${Math.max(1, Math.round(st.size / 1024))} KB, ${st.mtime.toISOString().slice(0, 16).replace("T", " ")})`;
        }).join("\n") + (hits.length > upTo(200, 4000) ? `\n… ${hits.length} files in total` : "")
      : `No file matches "${pat}".`,
  };
}

export function write_file(args: { path: string; content: string; append?: boolean }): ToolOutput {
  const name = String(args.path ?? "").trim();
  if (!name) return { text: "ERROR: give path" };
  const ext = path.extname(name).toLowerCase();
  if (CLI ? NOT_TEXT.test(name) : !TEXTY.has(ext)) return { text: `ERROR: write_file writes text files (${[...TEXTY].join(", ")}). For Word use write_report, for Excel create_spreadsheet or run_code.` };
  const p = name.includes("/") || name.includes("\\") ? workPath(name) : path.join(OUT, safeName(name));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (args.append) fs.appendFileSync(p, String(args.content ?? ""), "utf-8");
  else fs.writeFileSync(p, (ext === ".csv" ? "\uFEFF" : "") + String(args.content ?? ""), "utf-8");
  return { text: `${args.append ? "Appended to" : "Saved"} ${rel(p)} (${fs.statSync(p).size} bytes)`, links: [p] };
}

export function edit_file(args: { path: string; find: string; replace: string; all?: boolean }): ToolOutput {
  const p = exists(args.path);
  if (!texty(p)) return { text: "ERROR: edit_file edits text files. For Word files use edit_word." };
  const text = fs.readFileSync(p, "utf-8");
  if (!Buffer.from(text, "utf-8").equals(fs.readFileSync(p))) return { text: "ERROR: this file is not in UTF-8: editing it here would damage its letters." };
  // The line ends of the file (Windows files use two characters).
  const eol = (s: unknown) => (text.includes("\r\n") ? String(s ?? "").replace(/\r?\n/g, "\r\n") : String(s ?? ""));
  const find = eol(args.find);
  const n = find ? text.split(find).length - 1 : 0;
  if (!n) return { text: `ERROR: "${find.slice(0, 80)}" not found in ${args.path}` };
  if (n > 1 && !args.all) return { text: `ERROR: "${find.slice(0, 80)}" appears ${n} times: add more surrounding text, or set all=true` };
  fs.writeFileSync(p, args.all ? text.split(find).join(eol(args.replace)) : text.replace(find, () => eol(args.replace)), "utf-8");
  return { text: `Edited ${rel(p)}: ${args.all ? n : 1} replacement(s)`, links: [p] };
}

export function file_manage(args: { action: string; path: string; to?: string }): ToolOutput {
  const action = String(args.action ?? "");
  const p = workPath(args.path);
  if (action === "mkdir") {
    fs.mkdirSync(p, { recursive: true });
    return { text: `Folder ready: ${rel(p)}` };
  }
  if (!fs.existsSync(p)) return { text: `ERROR: not found: ${args.path}` };
  if (p === WORK || (!CLI && p === path.join(WORK, "uploads")) || p === OUT) return { text: "ERROR: this folder cannot be changed" };
  if (action === "delete") {
    fs.rmSync(p, { recursive: true, force: true });
    return { text: `Deleted ${args.path}` };
  }
  if (!args.to) return { text: `ERROR: ${action} needs 'to'` };
  let dest = args.to.includes("/") || args.to.includes("\\") ? workPath(args.to) : path.join(path.dirname(p), safeName(args.to));
  if (fs.existsSync(dest) && fs.statSync(dest).isDirectory()) dest = path.join(dest, path.basename(p));
  if (fs.existsSync(dest)) return { text: `ERROR: ${rel(dest)} already exists` };
  // "tableau.pptx.xlsx" moved to "tableau.pptx" would only be a presentation that does not open.
  const [was, will] = [p, dest].map((f) => path.extname(f).toLowerCase());
  if (was !== will && fs.statSync(p).isFile() && /^\.(xlsx|docx|pptx|pdf|png|jpe?g|mp4)$/.test(will)) return { text: `ERROR: a new name does not turn a ${was || "file"} into a ${will}. Use convert_file${MAKER[will] ? `, or make the file itself with ${MAKER[will]}` : ""}.` };
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (action === "copy") fs.cpSync(p, dest, { recursive: true });
  else if (action === "move" || action === "rename") fs.renameSync(p, dest);
  else return { text: "ERROR: action must be copy, move, rename, delete or mkdir" };
  return { text: `${action === "copy" ? "Copied" : "Moved"} ${args.path} → ${rel(dest)}`, links: fs.statSync(dest).isFile() ? [dest] : [] };
}

// ------------------------------------------------------------------ memory
const MEMORY = () => path.join(STATE, "memory.json");
interface Memo { id: number; text: string; at: string }
function readMemory(): Memo[] {
  try {
    return JSON.parse(fs.readFileSync(MEMORY(), "utf-8"));
  } catch {
    return [];
  }
}
function writeMemory(m: Memo[]) {
  fs.mkdirSync(path.dirname(MEMORY()), { recursive: true });
  fs.writeFileSync(MEMORY(), JSON.stringify(m, null, 1), "utf-8");
}

export function memory_tool(args: { action?: string; text?: string; id?: number }): ToolOutput {
  const action = String(args.action ?? (args.text ? "remember" : "list"));
  const m = readMemory();
  if (action === "remember") {
    const text = String(args.text ?? "").trim();
    if (!text) return { text: "ERROR: give the text to remember" };
    if (m.some((x) => x.text === text)) return { text: "Already remembered." };
    const id = (m.reduce((a, x) => Math.max(a, x.id), 0) || 0) + 1;
    m.push({ id, text: text.slice(0, upTo(500, 4000)), at: new Date().toISOString().slice(0, 10) });
    writeMemory(m.slice(-1000));
    return { text: `Remembered (#${id}): ${text}` };
  }
  if (action === "forget") {
    const q = String(args.text ?? "").trim().toLowerCase();
    const keep = m.filter((x) => !(x.id === Number(args.id) || (q && x.text.toLowerCase().includes(q))));
    writeMemory(keep);
    return { text: m.length - keep.length ? `Forgot ${m.length - keep.length} note(s).` : "No matching note." };
  }
  return { text: m.length ? m.slice(-upTo(100, 1000)).map((x) => `#${x.id} (${x.at}): ${x.text}`).join("\n") : "Memory is empty." };
}

/** Notes the user asked Nabih to remember, for the system prompt. */
export function memoryPrompt(): string {
  const m = readMemory().slice(-upTo(100, 1000));
  return m.length ? `ما طلب المستخدم تذكره / Notes the user asked you to remember (use them when relevant):\n${m.map((x) => `- ${x.text.slice(0, upTo(500, 4000))}`).join("\n")}` : "";
}

// ------------------------------------------------------------------ time
export function current_time(): ToolOutput {
  const now = new Date();
  const tz = "Africa/Casablanca";
  const f = (loc: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(loc, { timeZone: tz, ...o }).format(now);
  return {
    text: JSON.stringify({
      iso: now.toISOString(),
      morocco_time: f("fr-MA", { dateStyle: "full", timeStyle: "short" }),
      arabic: f("ar-MA", { weekday: "long", year: "numeric", month: "long", day: "numeric" }),
      hijri: f("ar-MA-u-ca-islamic", { year: "numeric", month: "long", day: "numeric" }),
      english: f("en-GB", { dateStyle: "full", timeStyle: "short" }),
    }),
  };
}
