/**
 * Edit existing Excel and PowerPoint files and keep their formatting.
 *  - edit_excel (exceljs): change cells and rows found by a column value, add / delete rows and columns,
 *    formulas, sheets, styles, sort, freeze panes.
 *  - edit_powerpoint (zip + XML): replace texts (also across runs), add / replace / remove pictures, delete, duplicate, reorder slides,
 *    and read the text of the slides.
 * The user's own files in uploads/ are never changed: the edited copy goes to resultats/.
 */
import fs from "fs";
import path from "path";
import { readTable } from "./tableShape.ts";
import JSZip from "jszip";
import { CLI, OUT, rel, safeName, workPath } from "./config.ts";
import { ToolOutput, normValue, toNum } from "./files.ts";
import { replaceInXml } from "./docTools.ts";
import { hereNow } from "./board.ts";
import { NOT_YOURS, copyOfPaper, fromPaper, userWrote } from "./tables.ts";
import { moveSpec } from "./slideEdit.ts";
import { Side, getPicture, placePicture } from "./pictures.ts";

const exists = (file: string) => {
  const p = workPath(file);
  if (!fs.existsSync(p)) throw new Error(`file not found: ${file}. Use list_files.`);
  return p;
};
/** Edited copy: files already in resultats/ are edited in place, others are copied there. */
function targetPath(p: string, output: string | undefined, ext: string): string {
  if (output) {
    const n = safeName(output);
    return path.join(OUT, n.toLowerCase().endsWith(ext) ? n : `${n.replace(/\.[a-z0-9]+$/i, "")}${ext}`);
  }
  return (CLI || p.startsWith(OUT + path.sep)) ? p : path.join(OUT, path.basename(p));
}

// ------------------------------------------------------------------ Excel
type Op = Record<string, any> & { op: string };

function cellValue(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") {
    const o = v as any;
    if ("result" in o) return o.result;
    if ("richText" in o) return o.richText.map((t: any) => t.text).join("");
    if ("text" in o) return o.text;
    if (o instanceof Date) return o.toISOString().slice(0, 10);
  }
  return v;
}

/** A value from the model: numbers stay numbers, "=..." becomes a formula. */
function toCell(v: unknown): any {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "boolean") return v;
  const s = String(v);
  if (s.startsWith("=")) return { formula: s.slice(1) };
  const n = toNum(s);
  return n !== null && s.replace(/\D/g, "").length <= 15 && /^-?(0|[1-9][\d\s]*)([.,]\d+)?$/.test(s.trim()) ? n : s;
}

const argb = (c: string) => {
  const hex = String(c).trim().replace(/^#/, "");
  const named: Record<string, string> = { red: "FF0000", green: "00B050", yellow: "FFFF00", blue: "0070C0", orange: "FFC000", gray: "BFBFBF", grey: "BFBFBF", black: "000000", white: "FFFFFF" };
  const h = named[hex.toLowerCase()] ?? (/^[0-9a-f]{3}$/i.test(hex) ? hex.split("").map((x) => x + x).join("") : hex);
  return "FF" + h.toUpperCase().slice(0, 6);
};

/**
 * Store a value with the formulas we can compute (arithmetic on cells, SUM / AVERAGE / MIN / MAX / COUNT of ranges),
 * so previews and other tools see the numbers; Excel recomputes everything when the file is opened.
 */
function computeFormulas(wb: any) {
  for (const ws of wb.worksheets) {
    const num = (ref: string): number => {
      const v = cellValue(ws.getCell(ref).value);
      const n = typeof v === "number" ? v : toNum(v as any);
      return n ?? 0;
    };
    const rangeVals = (a: string, b: string): number[] => {
      const A = ws.getCell(a), B = ws.getCell(b);
      const out: number[] = [];
      for (let r = Number(A.row); r <= Number(B.row); r++)
        for (let c = Number(A.col); c <= Number(B.col); c++) {
          const v = cellValue(ws.getRow(r).getCell(c).value);
          const n = typeof v === "number" ? v : toNum(v as any);
          if (n !== null && v !== null && v !== "") out.push(n);
        }
      return out;
    };
    for (let pass = 0; pass < 3; pass++)
      ws.eachRow({ includeEmpty: false }, (row: any) =>
        row.eachCell({ includeEmpty: false }, (cell: any) => {
          const v = cell.value;
          if (!v || typeof v !== "object" || !("formula" in v)) return;
          let f = String(v.formula).toUpperCase();
          f = f.replace(/(SUM|AVERAGE|MIN|MAX|COUNT)\(([A-Z]+\d+):([A-Z]+\d+)\)/g, (_, fn, a, b) => {
            const vals = rangeVals(a, b);
            const sum = vals.reduce((x, y) => x + y, 0);
            const r = fn === "SUM" ? sum : fn === "AVERAGE" ? (vals.length ? sum / vals.length : 0) : fn === "MIN" ? vals.reduce((x, y) => (y < x ? y : x), Infinity) : fn === "MAX" ? vals.reduce((x, y) => (y > x ? y : x), -Infinity) : vals.length;
            return `(${Number.isFinite(r) ? r : 0})`;
          });
          f = f.replace(/\$?([A-Z]{1,3})\$?(\d+)/g, (_, c, r) => `(${num(c + r)})`);
          if (!/^[\d\s.+\-*/()^%]+$/.test(f)) return;
          try {
            const r = Function(`"use strict"; return (${f.replace(/\^/g, "**")});`)();
            if (typeof r === "number" && Number.isFinite(r)) cell.value = { formula: v.formula, result: Math.round(r * 1e6) / 1e6 };
          } catch { /* left to Excel */ }
        })
      );
  }
}

export async function edit_excel(args: { path: string; sheet?: string; operations: Op[]; output?: string }): Promise<ToolOutput> {
  const p = exists(args.path);
  if (path.extname(p).toLowerCase() !== ".xlsx") return { text: "ERROR: edit_excel edits .xlsx files. Convert a CSV / .xls first with convert_file (to xlsx)." };
  const mod: any = await import("exceljs");
  const ExcelJS = mod.default ?? mod;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(p);
  let ws = args.sheet ? wb.getWorksheet(args.sheet) : wb.worksheets[0];
  if (!ws) return { text: `ERROR: sheet '${args.sheet}' not found. Sheets: ${wb.worksheets.map((w: any) => w.name).join(", ")}` };
  const ops: Op[] = Array.isArray(args.operations) ? args.operations : [];
  const paper = fromPaper(p), asked = hereNow.getStore()?.asked ?? "";
  if (paper && !ops.length) return { text: NOT_YOURS };
  /** A cell of a table taken from a document: a word that is there is changed only for what the user wrote. */
  const mayWrite = (cell: any, v: unknown) => {
    const was = cellValue(cell.value), old = normValue(was);
    if (!paper || old === "" || old === normValue(v)) return;
    if (userWrote(asked, v) || (normValue(v) === "" && (userWrote(asked, was) || userWrote(asked, cell.address)))) return;
    throw new Error(NOT_YOURS.replace(/^ERROR: /, ""));
  };
  if (!ops.length) return { text: "ERROR: give operations, e.g. [{\"op\": \"update\", \"where_column\": \"المصلحة\", \"where_value\": \"الصيانة\", \"set\": {\"الميزانية\": 1500000}}]" };
  const log: string[] = [];

  // The line of the names of the columns, the same as when the file is read: under the titles and the letterhead.
  const headerInfo = () => {
    const n = Math.min(ws.rowCount, 400), wide = Math.min(ws.columnCount, 300);
    const rows: string[][] = [];
    const joined = new Map<number, Set<number>>();
    for (let r = 1; r <= n; r++) {
      const row = ws.getRow(r);
      rows.push(Array.from({ length: wide }, (_, c) => {
        const cell = row.getCell(c + 1);
        if (cell.isMerged && cell.master.col < c + 1) joined.set(r - 1, (joined.get(r - 1) ?? new Set()).add(c));
        const v = cellValue(cell.value) as unknown;
        return v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
      }));
    }
    const t = readTable({ rows, joined });
    const hr = t.kind === "list" && t.names && t.start ? t.start : Math.max(0, rows.slice(0, 30).findIndex((r) => r.filter((v) => v.trim()).length >= 2)) + 1;
    const cols = new Map<string, number>();
    ws.getRow(hr).eachCell({ includeEmpty: false }, (c: any, n: number) => cols.set(String(cellValue(c.value)).trim(), n));
    // Names on two lines ("Contact" over "Téléphone"), or repeated ("Date", "Date_2").
    if (t.start === hr && t.names) {
      const seen: Record<string, number> = {};
      const used = rows.reduce((n, r) => { let k = r.length; while (k > n && !r[k - 1].trim()) k--; return Math.max(n, k); }, 0);
      t.names.slice(0, used).forEach((v, i) => {
        const name = v || `col_${i + 1}`;
        seen[name] = (seen[name] ?? 0) + 1;
        cols.set(seen[name] > 1 ? `${name}_${seen[name]}` : name, i + 1);
      });
    }
    return { hr, cols };
  };
  const colIndex = (cols: Map<string, number>, name: unknown): number => {
    const s = String(name ?? "").trim();
    // The names first: "CIN", "NOM", "AGE" are also letters of Excel columns.
    if (cols.has(s)) return cols.get(s)!;
    for (const [k, v] of cols) if (normValue(k) === normValue(s)) return v;
    if (/^[A-Z]{1,3}$/.test(s)) {
      const n = ws.getColumn(s).number;
      if (n <= Math.max(0, ...cols.values())) return n;
    }
    return 0;
  };
  const lastRow = () => {
    // Only the rows that exist: some sheets are formatted down to line 1,048,576.
    let last = 1;
    ws.eachRow({ includeEmpty: false }, (row: any, r: number) => {
      if (r > last && (row.values as unknown[]).some((v) => v !== null && v !== undefined && String(cellValue(v)).trim() !== "")) last = r;
    });
    return last;
  };
  /** The last column that holds something. */
  const lastCol = () => {
    let last = 1;
    ws.eachRow({ includeEmpty: false }, (row: any) => {
      const v = row.values as unknown[];
      for (let k = v.length - 1; k > last; k--) if (v[k] !== null && v[k] !== undefined && String(cellValue(v[k])).trim() !== "") last = k;
    });
    return last;
  };
  const matches = (v: unknown, want: unknown, op = "=") => {
    const a = toNum(cellValue(v) as any), b = toNum(want as any);
    const s = normValue(cellValue(v)), t = normValue(want);
    switch (op) {
      case "!=": return s !== t;
      case ">": return a !== null && b !== null && a > b;
      case "<": return a !== null && b !== null && a < b;
      case ">=": return a !== null && b !== null && a >= b;
      case "<=": return a !== null && b !== null && a <= b;
      case "contains": return s.includes(t);
      case "empty": return s === "";
      default: return a !== null && b !== null ? a === b : s === t;
    }
  };
  /** Does this column hold a value under its name? */
  const filled = (c: number, hr: number) => {
    for (let r = hr + 1, last = lastRow(); r <= last; r++) if (normValue(cellValue(ws.getRow(r).getCell(c).value))) return true;
    return false;
  };
  const rowsWhere = (o: Op, cols: Map<string, number>, hr: number): number[] => {
    const c = colIndex(cols, o.where_column);
    if (!c) throw new Error(`column '${o.where_column}' not found. Columns: ${[...cols.keys()].join(", ")}`);
    const out: number[] = [];
    const last = lastRow();
    for (let r = hr + 1; r <= last; r++) if (matches(ws.getRow(r).getCell(c).value, o.where_value, o.operator)) out.push(r);
    return out;
  };

  for (const o of ops) {
    const { hr, cols } = headerInfo();
    switch (String(o.op)) {
      case "set": {
        mayWrite(ws.getCell(String(o.cell)), o.value);
        ws.getCell(String(o.cell)).value = toCell(o.value);
        log.push(`${ws.name}!${o.cell} = ${o.value}`);
        break;
      }
      case "update": {
        const rows = rowsWhere(o, cols, hr);
        const set = (o.set && typeof o.set === "object" ? o.set : o.column && o.value !== undefined ? { [String(o.column)]: o.value } : {}) as Record<string, unknown>;
        if (!Object.keys(set).length) throw new Error('update needs set: {"column": new value}');
        for (const [k, v] of Object.entries(set)) if (!colIndex(cols, k)) throw new Error(`column '${k}' not found. Columns: ${[...cols.keys()].join(", ")}`);
        for (const r of rows) for (const [k, v] of Object.entries(set)) mayWrite(ws.getRow(r).getCell(colIndex(cols, k)), v);
        for (const r of rows) for (const [k, v] of Object.entries(set)) ws.getRow(r).getCell(colIndex(cols, k)).value = toCell(v);
        log.push(`${rows.length} row(s) where ${o.where_column} ${o.operator ?? "="} ${o.where_value}: ${Object.entries(set).map(([k, v]) => `${k} = ${v}`).join(", ")}`);
        if (!rows.length) log.push(`WARNING: no row has ${o.where_column} = ${o.where_value}`);
        break;
      }
      case "add_row": {
        const at = lastRow() + 1;
        const model = ws.getRow(at - 1);
        const row = ws.getRow(at);
        if (Array.isArray(o.values)) o.values.forEach((v: unknown, i: number) => (row.getCell(i + 1).value = toCell(v)));
        else for (const [k, v] of Object.entries(o.values ?? {})) {
          const c = colIndex(cols, k);
          if (!c) throw new Error(`column '${k}' not found. Columns: ${[...cols.keys()].join(", ")}`);
          row.getCell(c).value = toCell(v);
        }
        // Same look as the row above.
        model.eachCell({ includeEmpty: true }, (c: any, n: number) => (row.getCell(n).style = { ...c.style }));
        row.commit?.();
        log.push(`row added at line ${at}`);
        break;
      }
      case "delete_rows": {
        const rows = rowsWhere(o, cols, hr).reverse();
        if (rows.length) {
          // The rows kept move up once, then the end is removed (spliceRows is slow, and forgets the last row).
          const gone = new Set(rows), last = lastRow(), width = lastCol();
          let to = hr + 1;
          for (let r = hr + 1; r <= last; r++) {
            if (gone.has(r)) continue;
            if (r !== to) {
              const a = ws.getRow(r), b = ws.getRow(to);
              for (let k = 1; k <= width; k++) {
                const v = a.getCell(k).value;
                b.getCell(k).value = v && typeof v === "object" && "formula" in v ? { ...v, formula: String(v.formula).replace(new RegExp(`(\\$?[A-Z]{1,3}\\$?)${r}(?!\\d)`, "g"), `$1${to}`) } : v;
                b.getCell(k).style = { ...a.getCell(k).style };
              }
              if (a.height) b.height = a.height;
            }
            to++;
          }
          ws._rows.length = to - 1;
        }
        log.push(`${rows.length} row(s) deleted where ${o.where_column} ${o.operator ?? "="} ${o.where_value}`);
        break;
      }
      case "add_column": {
        // Asked again for a column that is there: it is filled if it is empty, never made twice.
        const there = o.name && [...cols].find(([k]) => normValue(k) === normValue(o.name))?.[1];
        const gives = o.formula !== undefined || o.value !== undefined || (Array.isArray(o.values) && o.values.length > 0);
        if (there && !gives) {
          log.push(`the column '${o.name}' is already there: nothing added`);
          break;
        }
        const n = there && !filled(there, hr) ? there : Math.max(0, ...cols.values()) + 1;
        const head = ws.getRow(hr).getCell(n);
        head.value = String(o.name ?? `col_${n}`);
        const prev = ws.getRow(hr).getCell(n - 1);
        head.style = { ...prev.style };
        const last = lastRow();
        for (let r = hr + 1; r <= last; r++) {
          let v: unknown = Array.isArray(o.values) ? o.values[r - hr - 1] : o.value;
          if (typeof o.formula === "string") v = "=" + o.formula.replace(/^=/, "").replace(/\{row\}/g, String(r));
          if (v !== undefined) ws.getRow(r).getCell(n).value = toCell(v);
          ws.getRow(r).getCell(n).style = { ...ws.getRow(r).getCell(n - 1).style };
        }
        ws.getColumn(n).width = Math.max(10, String(o.name ?? "").length + 4);
        log.push(`column '${o.name}' added (${ws.getColumn(n).letter})`);
        break;
      }
      case "delete_column": {
        const c = colIndex(cols, o.column);
        if (!c) throw new Error(`column '${o.column}' not found`);
        ws.spliceColumns(c, 1);
        log.push(`column '${o.column}' deleted`);
        break;
      }
      case "rename_column": {
        const c = colIndex(cols, o.column);
        if (!c) throw new Error(`column '${o.column}' not found`);
        if (!/renam|renomm|translat|tradui|ترجم|سمي|سمّ|تسمية/i.test(asked)) mayWrite(ws.getRow(hr).getCell(c), o.to);
        ws.getRow(hr).getCell(c).value = String(o.to);
        log.push(`column '${o.column}' renamed '${o.to}'`);
        break;
      }
      case "formula": {
        mayWrite(ws.getCell(String(o.cell)), o.formula);
        ws.getCell(String(o.cell)).value = { formula: String(o.formula).replace(/^=/, "") };
        log.push(`${o.cell} = ${o.formula}`);
        break;
      }
      case "total_row": {
        const at = lastRow() + 1;
        const row = ws.getRow(at);
        const first = Math.min(...cols.values());
        row.getCell(first).value = String(o.label ?? "المجموع / Total");
        const wanted: string[] = Array.isArray(o.columns) ? o.columns : [...cols.keys()].filter((k) => {
          const c = cols.get(k)!;
          const v = cellValue(ws.getRow(hr + 1).getCell(c).value);
          return typeof v === "number";
        });
        for (const k of wanted) {
          const c = colIndex(cols, k);
          if (!c) continue;
          const L = ws.getColumn(c).letter;
          row.getCell(c).value = { formula: `${String(o.function ?? "SUM").toUpperCase()}(${L}${hr + 1}:${L}${at - 1})` };
        }
        row.font = { bold: true };
        log.push(`total row at line ${at} (${wanted.join(", ")})`);
        break;
      }
      case "sort": {
        const c = colIndex(cols, o.column);
        if (!c) throw new Error(`column '${o.column}' not found`);
        let last = lastRow();
        const width = lastCol(), firstCol = Math.min(...cols.values());
        // A total row at the end stays at the end.
        const firstText = (r: number) => String(cellValue(ws.getRow(r).getCell(firstCol).value) ?? "");
        const hasFormula = (r: number) => (ws.getRow(r).values as any[]).some((v) => v && typeof v === "object" && "formula" in v);
        if (/مجموع|total|somme/i.test(firstText(last)) || hasFormula(last)) last--;
        const data = [];
        for (let r = hr + 1; r <= last; r++) {
          const row = ws.getRow(r);
          const vals: unknown[] = [];
          const styles: unknown[] = [];
          for (let k = 1; k <= width; k++) (vals[k] = row.getCell(k).value), (styles[k] = { ...row.getCell(k).style });
          data.push({ vals, styles, key: cellValue(row.getCell(c).value), from: r });
        }
        const dir = o.descending ? -1 : 1;
        data.sort((x, y) => {
          const a = toNum(x.key as any), b = toNum(y.key as any);
          if (a !== null && b !== null) return (a - b) * dir;
          return String(x.key ?? "").localeCompare(String(y.key ?? ""), "ar") * dir;
        });
        data.forEach((d, i) => {
          const row = ws.getRow(hr + 1 + i);
          const to = hr + 1 + i;
          for (let k = 1; k <= width; k++) {
            const v = d.vals[k] as any;
            // A formula that points to its own row follows the row.
            row.getCell(k).value = v && typeof v === "object" && "formula" in v
              ? { formula: String(v.formula).replace(new RegExp(`(\\$?[A-Z]{1,3}\\$?)${d.from}(?!\\d)`, "g"), `$1${to}`) }
              : v;
            row.getCell(k).style = d.styles[k] as any;
          }
        });
        log.push(`sorted by ${o.column}${o.descending ? " (largest first)" : ""}`);
        break;
      }
      case "style": {
        for (const [k, to] of [["borders", "border"], ["background", "fill"], ["background_color", "fill"], ["font_color", "color"], ["borderColor", "border_color"]]) if (o[k] !== undefined && o[to] === undefined) o[to] = o[k];
        const lines = o.border !== undefined && o.border !== null && !/^(false|none|no|0|)$/i.test(String(o.border));
        if (o.bold === undefined && o.border === undefined && !["color", "size", "fill", "number_format", "align", "width"].some((k) => o[k])) throw new Error("style needs what to change: bold, fill, color, size, number_format, align, border or width");
        // Without a range: the whole table, its header too.
        const range = String(o.range || o.cell || `A${hr}:${ws.getColumn(lastCol()).letter}${lastRow()}`).replace(/^.*!/, "").replace(/\$/g, "");
        if (!/^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/i.test(range)) throw new Error(`'${range}' is not a range like A1:D10`);
        const [a, b] = range.split(":");
        const A = ws.getCell(a), B = ws.getCell(b ?? a);
        for (let r = Number(A.row); r <= Number(B.row); r++)
          for (let c = Number(A.col); c <= Number(B.col); c++) {
            const cell = ws.getRow(r).getCell(c);
            if (o.bold !== undefined || o.color || o.size) cell.font = { ...cell.font, ...(o.bold !== undefined ? { bold: Boolean(o.bold) } : {}), ...(o.color ? { color: { argb: argb(o.color) } } : {}), ...(o.size ? { size: Number(o.size) } : {}) };
            if (o.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(o.fill) } };
            if (o.number_format) cell.numFmt = String(o.number_format);
            if (o.align) cell.alignment = { ...cell.alignment, horizontal: o.align };
            if (lines) { const l = { style: "thin", color: { argb: argb(o.border_color ?? "#000000") } }; cell.border = { top: l, left: l, bottom: l, right: l } as any; }
            else if (o.border !== undefined) cell.border = {};
          }
        if (o.width) for (let c = Number(A.col); c <= Number(B.col); c++) ws.getColumn(c).width = Number(o.width);
        log.push(`style on ${range}${lines ? ": black lines around every cell (the preview beside the chat does not draw them: they are seen when the file is opened in Excel)" : ""}`);
        break;
      }
      case "highlight_rows": {
        const rows = rowsWhere(o, cols, hr);
        for (const r of rows) ws.getRow(r).eachCell({ includeEmpty: true }, (c: any) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(o.fill ?? "#FFF2CC") } }));
        log.push(`${rows.length} row(s) coloured where ${o.where_column} ${o.operator ?? "="} ${o.where_value}`);
        break;
      }
      case "freeze": {
        const c = ws.getCell(String(o.cell ?? `A${hr + 1}`));
        ws.views = [{ state: "frozen", xSplit: Number(c.col) - 1, ySplit: Number(c.row) - 1, rightToLeft: ws.views?.[0]?.rightToLeft }];
        log.push(`panes frozen at ${o.cell ?? `A${hr + 1}`}`);
        break;
      }
      case "add_sheet": {
        if (wb.getWorksheet(String(o.name))) throw new Error(`sheet '${o.name}' already exists`);
        const ns = wb.addWorksheet(String(o.name), { views: ws.views });
        if (Array.isArray(o.rows)) for (const r of o.rows) ns.addRow((Array.isArray(r) ? r : [r]).map(toCell));
        log.push(`sheet '${o.name}' added`);
        break;
      }
      case "copy_table": case "copy_sheet": {
        // From a sheet of this file, or of another one, into a sheet that is made when there is none.
        const other = o.from_file ? exists(String(o.from_file)) : p, same = path.resolve(other) === path.resolve(p);
        if (path.extname(other).toLowerCase() !== ".xlsx") throw new Error("from_file must be .xlsx: convert it first with convert_file");
        let from = wb;
        if (!same) { from = new ExcelJS.Workbook(); await from.xlsx.readFile(other); }
        const src = o.from_sheet ? from.getWorksheet(String(o.from_sheet)) : same ? ws : from.worksheets[0];
        if (!src) throw new Error(`sheet '${o.from_sheet}' not found in ${path.basename(other)}. Sheets: ${from.worksheets.map((w: any) => w.name).join(", ")}`);
        let top = 0, left = 1e9, bottom = 0, right = 0;
        const asks = String(o.range ?? "").replace(/^.*!/, "").replace(/\$/g, "");
        if (asks) {
          if (!/^[A-Z]{1,3}\d+(:[A-Z]{1,3}\d+)?$/i.test(asks)) throw new Error(`'${asks}' is not a range like A1:D10`);
          const [a, b] = asks.split(":"), A = src.getCell(a), B = src.getCell(b ?? a);
          (top = Number(A.row)), (left = Number(A.col)), (bottom = Number(B.row)), (right = Number(B.col));
        } else src.eachRow({ includeEmpty: false }, (row: any, r: number) => row.eachCell({ includeEmpty: false }, (c: any, n: number) => { if (c.value === null || c.value === "") return; top ||= r; bottom = r; left = Math.min(left, n); right = Math.max(right, n); }));
        if (!top) throw new Error(`the sheet '${src.name}' is empty: nothing to copy`);
        const name = String(o.to_sheet ?? o.name ?? src.name).slice(0, 31);
        let to = wb.getWorksheet(name);
        const fresh = !to;
        if (to === src && !o.to_cell) throw new Error("copy_table needs to_sheet: the name of the other sheet");
        to ??= wb.addWorksheet(name, { views: src.views?.map((v: any) => ({ rightToLeft: v.rightToLeft })) });
        // Under what the sheet holds, unless a cell is given.
        let under = 0;
        to.eachRow({ includeEmpty: false }, (row: any, r: number) => { if ((row.values as unknown[]).some((v) => v !== null && v !== undefined && v !== "")) under = r; });
        const at = o.to_cell ? to.getCell(String(o.to_cell).replace(/^.*!/, "").replace(/\$/g, "")) : to.getCell(under ? under + 2 : 1, 1), r0 = Number(at.row), c0 = Number(at.col);
        // Read first: the two places can lie over each other.
        const cells = Array.from({ length: bottom - top + 1 }, (_, i) => Array.from({ length: right - left + 1 }, (_, j) => {
          const c = src.getCell(top + i, left + j), v = c.value as any, isFormula = v && typeof v === "object" && ("formula" in v || "sharedFormula" in v);
          // A formula follows only when it looks at the same cells there; else its result.
          const keeps = isFormula && same && r0 === top && c0 === left && !asks && v.formula && !/!/.test(v.formula);
          return { v: c.isMerged && c.master.address !== c.address ? null : isFormula ? (keeps ? { formula: v.formula, result: v.result } : v.result ?? null) : v, style: { ...c.style } };
        }));
        let over = 0;
        for (const [i, row] of cells.entries()) for (const j of row.keys()) { const v = to.getCell(r0 + i, c0 + j).value; if (v !== null && v !== "") over++; }
        for (const [i, row] of cells.entries()) for (const [j, x] of row.entries()) { const c = to.getCell(r0 + i, c0 + j); c.value = x.v; c.style = x.style; }
        for (const m of (src.model.merges ?? []) as string[]) {
          const [a, b] = m.split(":").map((x) => src.getCell(x)), box = [Number(a.row), Number(a.col), Number(b.row), Number(b.col)];
          if (box[0] >= top && box[2] <= bottom && box[1] >= left && box[3] <= right) try { to.mergeCells(box[0] - top + r0, box[1] - left + c0, box[2] - top + r0, box[3] - left + c0); } catch { /* joined already */ }
        }
        if (fresh || !under) for (let c = left; c <= right; c++) { const w = src.getColumn(c).width; if (w) to.getColumn(c - left + c0).width = w; }
        log.push(`${cells.length} row(s) x ${right - left + 1} column(s) copied from ${same ? "" : `${path.basename(other)}, `}sheet '${src.name}' to sheet '${to.name}' at ${at.address}${fresh ? " (new sheet)" : ""}${over ? `. ${over} filled cell(s) there were written over: tell the user` : ""}`);
        break;
      }
      case "delete_sheet": {
        const t = wb.getWorksheet(String(o.name));
        if (!t) throw new Error(`sheet '${o.name}' not found`);
        wb.removeWorksheet(t.id);
        if (t === ws) ws = wb.worksheets[0];
        log.push(`sheet '${o.name}' deleted`);
        break;
      }
      case "rename_sheet": {
        const t = wb.getWorksheet(String(o.name ?? ws.name));
        if (!t) throw new Error(`sheet '${o.name}' not found`);
        t.name = String(o.to).slice(0, 31);
        log.push(`sheet renamed '${t.name}'`);
        break;
      }
      case "select_sheet": {
        const t = wb.getWorksheet(String(o.name));
        if (!t) throw new Error(`sheet '${o.name}' not found`);
        ws = t;
        break;
      }
      default:
        throw new Error(`unknown op '${o.op}'. Ops: set, update, add_row, delete_rows, add_column, delete_column, rename_column, formula, total_row, sort, style, highlight_rows, freeze, add_sheet, copy_table, delete_sheet, rename_sheet, select_sheet`);
    }
  }
  computeFormulas(wb);
  const out = targetPath(p, args.output, ".xlsx");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await wb.xlsx.writeFile(out);
  copyOfPaper(p, out);
  return { text: `Excel file saved: ${rel(out)} (formatting kept).\n${log.join("\n")}`, links: [out] };
}

// ------------------------------------------------------------------ PowerPoint
interface SlideRef { rid: string; id: string; file: string }

async function slidesOf(zip: JSZip): Promise<{ pres: string; rels: string; slides: SlideRef[] }> {
  const pres = await zip.file("ppt/presentation.xml")!.async("string");
  const rels = await zip.file("ppt/_rels/presentation.xml.rels")!.async("string");
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [m[0].match(/Id="([^"]+)"/)?.[1] ?? "", m[0].match(/Target="([^"]+)"/)?.[1] ?? ""]));
  const slides = [...pres.matchAll(/<p:sldId\b[^>]*\/>/g)].map((m) => {
    const rid = m[0].match(/r:id="([^"]+)"/)?.[1] ?? "";
    return { rid, id: m[0].match(/\bid="(\d+)"/)?.[1] ?? "", file: "ppt/" + String(target.get(rid) ?? "").replace(/^\/?ppt\//, "") };
  });
  return { pres, rels, slides };
}

const unx = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const runText = (x: string) => [...x.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => unx(m[1])).join("");
/** Text of a slide: paragraphs, and tables as "a | b | c" rows. */
const slideText = (xml: string): string[] => {
  const out: string[] = [];
  const tables: string[] = [];
  const rest = xml.replace(/<a:tbl>[\s\S]*?<\/a:tbl>/g, (t) => {
    tables.push((t.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) ?? []).map((tr) => "| " + (tr.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) ?? []).map(runText).join(" | ") + " |").join("\n"));
    return "<a:p><a:r><a:t>\u0000TABLE" + (tables.length - 1) + "</a:t></a:r></a:p>";
  });
  for (const line of slideTextRaw(rest)) {
    const m = line.match(/^\u0000TABLE(\d+)$/);
    out.push(m ? tables[Number(m[1])] : line);
  }
  return out;
};
const slideTextRaw = (xml: string) =>
  (xml.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []).map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")).join("")).filter((t) => t.trim());

/** The text of every slide (and its notes). */
export async function pptxText(p: string): Promise<string> {
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  const { slides } = await slidesOf(zip);
  const out: string[] = [];
  for (const [i, s] of slides.entries()) {
    const xml = (await zip.file(s.file)?.async("string")) ?? "";
    // The arrows are decoration, and the number of the slide is not its title.
    const lines = slideText(xml).filter((l) => !/^[←→]$/.test(l));
    if (/^\d{1,2}$/.test(lines[0] ?? "") && lines.length > 1) lines.shift();
    out.push(`## Slide ${i + 1}${lines[0] && !lines[0].startsWith("|") ? `: ${lines[0]}` : ""}\n${lines.slice(lines[0]?.startsWith("|") ? 0 : 1).map((l) => (l.startsWith("|") ? l : `- ${l}`)).join("\n")}`);
    const relsXml = (await zip.file(s.file.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels"))?.async("string")) ?? "";
    const pics = (xml.match(/<p:pic>/g) ?? []).length;
    if (pics) out.push(`[slide ${i + 1} contains ${pics} image(s), correctly inserted]`);
    const notes = relsXml.match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/)?.[1];
    if (notes) {
      const nt = slideText((await zip.file(`ppt/notesSlides/${notes}`)?.async("string")) ?? "").filter((l) => !/^\d+$/.test(l));
      if (nt.length) out.push(`Notes: ${nt.join(" ")}`);
    }
  }
  return out.join("\n\n");
}

export async function edit_powerpoint(args: {
  path: string; replacements?: Array<{ find: string; replace: string; slide?: number }>; delete_slides?: number[];
  duplicate_slides?: Array<{ slide: number; position?: number; replacements?: Array<{ find: string; replace: string }> }>;
  add_images?: Array<{ slide?: number; image: string; position?: string; replace?: boolean }>; illustrate?: boolean; remove_images?: number[];
  order?: number[]; output?: string;
}): Promise<ToolOutput> {
  const p = exists(args.path);
  if (path.extname(p).toLowerCase() !== ".pptx") return { text: "ERROR: edit_powerpoint edits .pptx files" };
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  let { pres, rels, slides } = await slidesOf(zip);
  let ctypes = await zip.file("[Content_Types].xml")!.async("string");
  const log: string[] = [];
  const total = slides.length;
  if (![args.replacements, args.add_images, args.remove_images, args.duplicate_slides, args.delete_slides, args.order].some((l) => l?.length) && !args.illustrate)
    return { text: "ERROR: nothing to do was given: add_images (pictures), replacements (texts), duplicate_slides, delete_slides, order, remove_images or illustrate." };

  for (const r of args.replacements ?? []) {
    let count = 0;
    const which = r.slide ? [slides[Number(r.slide) - 1]].filter(Boolean) : slides;
    for (const s of which) {
      const xml = await zip.file(s.file)!.async("string");
      const res = replaceInXml(xml, String(r.find ?? ""), String(r.replace ?? ""), true, "a");
      if (res.count) {
        zip.file(s.file, res.xml), (count += res.count);
        moveSpec(xml, res.xml, (t) => t.split(String(r.find)).join(String(r.replace ?? "")));
      }
    }
    log.push(`"${r.find}" → "${r.replace}": ${count} replacement(s)${count ? "" : " (WARNING: not found)"}`);
  }
  if (args.replacements?.length && log.every((l) => l.includes("WARNING")) && !args.duplicate_slides?.length && !args.delete_slides?.length && !args.order?.length && !args.add_images?.length && !args.illustrate && !args.remove_images?.length)
    return { text: `ERROR: nothing changed: none of the texts is in the presentation (images are not texts: use add_images, with replace: true to change one). Read it with read_document to copy the exact text.\n${log.slice(0, 5).join("\n")}` };
  // Pictures.
  const relsOf = (f: string) => f.replace(/([^/]+\.xml)$/, "_rels/$1.rels");
  for (const n of args.remove_images ?? []) {
    const s = slides[Number(n) - 1];
    if (!s) { log.push(`WARNING: slide ${n} does not exist (${total} slides)`); continue; }
    const xml = await zip.file(s.file)!.async("string");
    const out = xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g, "");
    zip.file(s.file, out);
    log.push(out === xml ? `WARNING: slide ${n} has no picture` : `picture(s) of slide ${n} removed`);
  }
  const wants = (args.add_images ?? []).map((w: any) => (typeof w === "string" ? { image: w } : w)).filter((w) => String(w?.image ?? "").trim()) as NonNullable<typeof args.add_images>;
  if (args.illustrate) for (const [i, s] of slides.entries()) {
    // One free picture for each slide that has none, about its title.
    const xml = await zip.file(s.file)!.async("string");
    const title = (slideText(xml).find((l) => !l.startsWith("|")) ?? "").replace(/^[\d.)\-\s]+/, "").slice(0, 80);
    if (!/<p:pic>/.test(xml) && title && !wants.some((w) => Number(w.slide) === i + 1)) wants.push({ slide: i + 1, image: title });
  }
  let put = 0;
  if (wants.length) {
    const size = pres.match(/<p:sldSz\b[^>]*>/)?.[0] ?? "";
    const S = { w: Number(size.match(/cx="(\d+)"/)?.[1] ?? 12192000), h: Number(size.match(/cy="(\d+)"/)?.[1] ?? 6858000) };
    // Without a slide number: one picture per slide, in order (the title slide last).
    let next = total > 1 ? 1 : 0;
    const used = new Set<string>();
    const got = await Promise.all(wants.map((w) => getPicture(w.image, used).catch((err) => String(err?.message ?? err))));
    for (const [k, w] of wants.entries()) {
      const g = got[k];
      const n = w.slide === undefined || w.slide === null ? (next++ % total) + 1 : Number(w.slide);
      const s = slides[n - 1];
      if (typeof g === "string") { log.push(`WARNING: slide ${n}: picture not added: ${g}`); continue; }
      if (!s) { log.push(`WARNING: slide ${w.slide} does not exist (${total} slides)`); continue; }
      const file = relsOf(s.file);
      let srels = (await zip.file(file)?.async("string")) ?? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
      const layouts: string[] = [];
      for (let from = s.file, r = srels, kind = "slideLayout"; kind; kind = kind === "slideLayout" ? "slideMaster" : "") {
        const t = [...r.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((m) => m.includes(`/relationships/${kind}"`))?.match(/Target="([^"]+)"/)?.[1];
        if (!t) break;
        from = t.startsWith("/") ? t.slice(1) : path.posix.join(path.posix.dirname(from), t);
        layouts.push((await zip.file(from)?.async("string")) ?? "");
        r = (await zip.file(relsOf(from))?.async("string")) ?? "";
      }
      const rid = `rId${Math.max(0, ...[...srels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]))) + 1}`;
      const side = (/^(left|right|top|bottom|full|background)$/i.exec(String(w.position ?? ""))?.[1].toLowerCase() ?? "auto") as Side;
      const r = placePicture({ xml: await zip.file(s.file)!.async("string"), layouts, size: S, rid, ratio: g.w / g.h, name: `Picture ${put + 1}`, side, replace: w.replace });
      if (!r.ok) { log.push(`WARNING: slide ${n}: picture not added: ${r.said}`); continue; }
      let i = 1;
      while (zip.file(`ppt/media/nabih${i}.${g.ext}`)) i++;
      zip.file(`ppt/media/nabih${i}.${g.ext}`, g.data);
      srels = srels.replace(/<Relationships([^>]*)\/>/, "<Relationships$1></Relationships>").replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/nabih${i}.${g.ext}"/></Relationships>`);
      zip.file(file, srels);
      zip.file(s.file, r.xml);
      if (!new RegExp(`<Default\\b[^>]*Extension="${g.ext}"`, "i").test(ctypes)) ctypes = ctypes.replace(/<Types\b[^>]*>/, (t) => `${t}<Default Extension="${g.ext}" ContentType="image/${g.ext === "png" ? "png" : "jpeg"}"/>`);
      put++;
      log.push(`slide ${n}: picture added ${r.said} (${g.note ?? g.from})`);
    }
    if (!put && !args.replacements?.length && !args.duplicate_slides?.length && !args.delete_slides?.length && !args.order?.length && !args.remove_images?.length)
      return { text: `ERROR: no picture was added, the file is unchanged.\n${log.slice(0, 8).join("\n")}` };
  } else if (args.illustrate) log.push("WARNING: every slide already has a picture, or no text to choose one");
  // Then duplicates (original numbering; the copy gets its own replacements), deletions, order.
  let order = slides.map((_, i) => i);
  let nextSlide = Math.max(0, ...Object.keys(zip.files).map((f) => Number(f.match(/^ppt\/slides\/slide(\d+)\.xml$/)?.[1] ?? 0))) + 1;
  let nextId = Math.max(255, ...slides.map((s) => Number(s.id))) + 1;
  let nextRid = Math.max(0, ...[...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  for (const d of args.duplicate_slides ?? []) {
    const src = slides[Number(d.slide) - 1];
    if (!src) { log.push(`WARNING: slide ${d.slide} does not exist (${total} slides)`); continue; }
    let xml = await zip.file(src.file)!.async("string");
    for (const r of d.replacements ?? []) {
      const res = replaceInXml(xml, String(r.find ?? ""), String(r.replace ?? ""), true, "a");
      xml = res.xml;
      if (!res.count) log.push(`WARNING: "${r.find}" not found in the copy of slide ${d.slide}`);
    }
    const name = `slide${nextSlide++}.xml`;
    zip.file(`ppt/slides/${name}`, xml);
    const srcRels = await zip.file(src.file.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels"))?.async("string");
    if (srcRels) zip.file(`ppt/slides/_rels/${name}.rels`, srcRels.replace(/<Relationship\b[^>]*notesSlide[^>]*\/>/g, ""));
    ctypes = ctypes.replace("</Types>", `<Override PartName="/ppt/slides/${name}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`);
    const rid = `rId${nextRid++}`;
    rels = rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/${name}"/></Relationships>`);
    slides.push({ rid, id: String(nextId++), file: `ppt/slides/${name}` });
    const pos = Math.min(order.length, Math.max(0, (Number(d.position) || Number(d.slide) + 1) - 1));
    order.splice(pos, 0, slides.length - 1);
    log.push(`slide ${d.slide} duplicated at position ${pos + 1}`);
  }
  if (Array.isArray(args.delete_slides) && args.delete_slides.length) {
    const del = new Set(args.delete_slides.map((n) => Number(n) - 1));
    order = order.filter((i) => !del.has(i));
    for (const i of del) {
      const s = slides[i];
      if (!s) continue;
      const relsPath = s.file.replace(/slides\/(slide\d+\.xml)$/, "slides/_rels/$1.rels");
      const srels = (await zip.file(relsPath)?.async("string")) ?? "";
      const notes = srels.match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/)?.[1];
      if (notes) {
        zip.remove(`ppt/notesSlides/${notes}`);
        zip.remove(`ppt/notesSlides/_rels/${notes}.rels`);
        ctypes = ctypes.replace(new RegExp(`<Override PartName="/ppt/notesSlides/${notes}"[^>]*/>`), "");
      }
      zip.remove(s.file);
      zip.remove(relsPath);
      ctypes = ctypes.replace(new RegExp(`<Override PartName="/${s.file}"[^>]*/>`), "");
      rels = rels.replace(new RegExp(`<Relationship\\b[^>]*Id="${s.rid}"[^>]*/>`), "");
    }
    log.push(`slide(s) ${[...del].map((i) => i + 1).join(", ")} deleted`);
  }
  if (Array.isArray(args.order) && args.order.length) {
    const wanted = args.order.map((n) => Number(n) - 1).filter((i) => order.includes(i));
    order = [...wanted, ...order.filter((i) => !wanted.includes(i))];
    log.push(`new order: ${order.map((i) => i + 1).join(", ")}`);
  }
  const list = `<p:sldIdLst>${order.map((i) => `<p:sldId id="${slides[i].id}" r:id="${slides[i].rid}"/>`).join("")}</p:sldIdLst>`;
  pres = /<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>|<p:sldIdLst\/>/.test(pres) ? pres.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>|<p:sldIdLst\/>/, list) : pres;
  zip.file("ppt/presentation.xml", pres);
  zip.file("ppt/_rels/presentation.xml.rels", rels);
  zip.file("[Content_Types].xml", ctypes);
  const out = targetPath(p, args.output, ".pptx");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  return { text: `PowerPoint saved: ${rel(out)} (${order.length} slides, formatting kept).\n${log.join("\n") || "No change."}`, links: [out] };
}
