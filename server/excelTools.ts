/**
 * More Excel tools: join two files by an identical column (VLOOKUP / merge), pivot tables, computed columns,
 * compare two versions, clean, describe, stack all sheets. Every tool also takes the tables of Word / PDF files
 * (converted by tables.ts before the call).
 */
import fs from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { OUT, rel, safeName, workPath } from "./config.ts";
import { upTo } from "./room.ts";
import { trimSheets, Cell, Frame, ToolOutput, aggregate, checkColumns, columnTypes, loadFrame, normValue, resolveColumn, saveExcel, studioSheet, toNum } from "./files.ts";
import { safeEvaluateMath } from "./math.ts";

type Row = Record<string, Cell>;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const xlsxName = (s: string | undefined, fallback: string) => safeName(s ? (/\.xlsx$/i.test(s) ? s : `${s}.xlsx`) : fallback);

/** Join key: values are compared without case, diacritics and alef forms. */
function keyOf(v: Cell): string {
  if (v === null || v === undefined || String(v).trim() === "") return "";
  const n = toNum(v);
  if (n !== null && typeof v !== "boolean") return `#n:${n}`;
  return normValue(v).replace(/\s+/g, " ");
}

/** Same column name in both files, else the first column whose values overlap most. */
function guessKey(a: Frame, b: Frame): [string, string] {
  for (const c of a.columns) {
    const hit = b.columns.find((x) => normValue(x) === normValue(c));
    if (hit) return [c, hit];
  }
  let best: [string, string] = ["", ""];
  let bestHits = 0;
  // All the values of one file against a sample spread over the other: long lists are rarely in the same order.
  const keysA = (c: string) => new Set([...new Set(a.rows.map((r) => r[c]))].map((v) => keyOf(v)).filter(Boolean));
  const step = Math.max(1, Math.floor(b.rows.length / 300));
  const sample = b.rows.filter((_, i) => i % step === 0);
  const cache = new Map<string, string[]>();
  const keysB = (c: string) => cache.get(c) ?? cache.set(c, [...new Set(sample.map((r) => keyOf(r[c])))].filter(Boolean)).get(c)!;
  for (const ca of a.columns) {
    const sa = keysA(ca);
    for (const cb of b.columns) {
      const hits = keysB(cb).filter((k) => sa.has(k)).length;
      if (hits > bestHits) (bestHits = hits), (best = [ca, cb]);
    }
  }
  return best;
}

export function join_excel(args: {
  left: string; right: string; left_on?: string; right_on?: string; how?: string; columns?: string[];
  left_sheet?: string; right_sheet?: string; output?: string;
}): ToolOutput {
  const A = loadFrame(args.left, args.left_sheet ?? "");
  const B = loadFrame(args.right, args.right_sheet ?? "");
  let lo = resolveColumn(A, args.left_on ?? "");
  let ro = resolveColumn(B, args.right_on || args.left_on || "");
  if (!lo || !ro) {
    const [gl, gr] = guessKey(A, B);
    lo = lo || gl;
    ro = ro || (lo === gl ? gr : resolveColumn(B, lo));
  }
  if (!lo || !ro) return { text: `ERROR: give left_on and right_on (the identical column). Left columns: ${JSON.stringify(A.columns)}; right columns: ${JSON.stringify(B.columns)}` };
  const e1 = checkColumns(A, [lo]);
  if (e1) return { text: e1.replace("not found", "not found in the left file") };
  const e2 = checkColumns(B, [ro]);
  if (e2) return { text: e2.replace("not found", "not found in the right file") };
  const how = ["left", "inner", "outer", "right"].includes(String(args.how)) ? String(args.how) : "left";

  let takeCols = Array.isArray(args.columns) && args.columns.length ? args.columns.map((c) => resolveColumn(B, String(c))) : B.columns.filter((c) => c !== ro);
  const e3 = checkColumns(B, takeCols);
  if (e3) return { text: e3.replace("not found", "not found in the right file") };
  takeCols = takeCols.filter((c) => c !== ro);
  const outName = (c: string) => (A.columns.includes(c) ? `${c} (${path.parse(args.right).name})` : c);

  const index = new Map<string, Row[]>();
  for (const r of B.rows) {
    const k = keyOf(r[ro]);
    if (!k) continue;
    if (!index.has(k)) index.set(k, []);
    index.get(k)!.push(r);
  }
  const used = new Set<string>();
  const rows: Row[] = [];
  const unmatched: string[] = [];
  let dupKeys = 0;
  for (const r of A.rows) {
    const k = keyOf(r[lo]);
    const hits = k ? index.get(k) : undefined;
    if (hits?.length) {
      used.add(k);
      if (hits.length > 1) dupKeys++;
      for (const h of hits) rows.push({ ...r, ...Object.fromEntries(takeCols.map((c) => [outName(c), h[c] ?? null])) });
    } else {
      if (r[lo] !== null && String(r[lo]).trim()) unmatched.push(String(r[lo]));
      if (how === "left" || how === "outer") rows.push({ ...r, ...Object.fromEntries(takeCols.map((c) => [outName(c), null])) });
    }
  }
  const rightOnly = B.rows.filter((r) => !used.has(keyOf(r[ro])));
  if (how === "outer" || how === "right") {
    for (const r of rightOnly) rows.push({ ...Object.fromEntries(A.columns.map((c) => [c, c === lo ? r[ro] : null])), ...Object.fromEntries(takeCols.map((c) => [outName(c), r[c] ?? null])) });
  }
  const columns = [...A.columns, ...takeCols.map(outName)];
  const out = saveExcel(xlsxName(args.output, `${safeName(path.parse(args.left).name)}_${safeName(path.parse(args.right).name)}_jointure.xlsx`), columns, rows, A.sheet);
  const lines = [
    `Joined on ${lo} = ${ro}, ${how} join: ${rows.length} rows, ${columns.length} columns saved to ${rel(out)}.`,
    `Matched ${A.rows.length - unmatched.length} of ${A.rows.length} left rows; added columns: ${takeCols.map(outName).join(", ")}.`,
  ];
  if (unmatched.length) lines.push(`WARNING: ${unmatched.length} left rows have no match: ${[...new Set(unmatched)].slice(0, upTo(15, 5000)).join(", ")}${unmatched.length > upTo(15, 5000) ? "…" : ""}`);
  if (rightOnly.length) lines.push(`${rightOnly.length} right rows were not used: ${rightOnly.slice(0, upTo(10, 5000)).map((r) => String(r[ro] ?? "")).join(", ")}${rightOnly.length > upTo(10, 5000) ? "…" : ""}`);
  if (dupKeys) lines.push(`NOTE: ${dupKeys} keys appear several times in the right file, so those rows were repeated.`);
  return { text: lines.join("\n"), links: [out], studio: studioSheet(path.basename(out), A.sheet, columns, rows) };
}

export function pivot_table(args: { path: string; rows: string; columns?: string; values?: string; operation?: string; sheet?: string; output?: string; totals?: boolean }): ToolOutput {
  const f = loadFrame(args.path, args.sheet ?? "");
  const rc = resolveColumn(f, args.rows);
  const cc = resolveColumn(f, args.columns ?? "");
  const vc = resolveColumn(f, args.values ?? "");
  const err = checkColumns(f, [rc, cc, vc]);
  if (err) return { text: err };
  const op = ["sum", "mean", "count", "min", "max", "median"].includes(String(args.operation)) ? String(args.operation) : vc ? "sum" : "count";
  const label = (v: Cell) => (v === null || String(v).trim() === "" ? "(vide)" : String(v).trim());
  const rowKeys: string[] = [];
  const colKeys: string[] = [];
  const cells = new Map<string, number[]>();
  for (const r of f.rows) {
    const rk = label(r[rc]);
    const ck = cc ? label(r[cc]) : op === "count" || !vc ? "count" : `${op}(${vc})`;
    if (!rowKeys.includes(rk)) rowKeys.push(rk);
    if (!colKeys.includes(ck)) colKeys.push(ck);
    const k = `${rk}\u0000${ck}`;
    if (!cells.has(k)) cells.set(k, []);
    const n = vc ? toNum(r[vc]) : 1;
    if (n !== null || op === "count") cells.get(k)!.push(n ?? 1);
  }
  colKeys.sort((a, b) => a.localeCompare(b, "ar", { numeric: true }));
  const value = (vals: number[] | undefined) => (vals && vals.length ? r4(op === "count" ? vals.length : aggregate(vals, op)) : null);
  const totals = args.totals !== false && (op === "sum" || op === "count");
  const columns = [rc, ...colKeys, ...(totals && colKeys.length > 1 ? ["المجموع / Total"] : [])];
  const rows: Row[] = rowKeys.map((rk) => {
    const o: Row = { [rc]: rk };
    let t = 0;
    for (const ck of colKeys) {
      const v = value(cells.get(`${rk}\u0000${ck}`));
      o[ck] = v;
      t += v ?? 0;
    }
    if (columns.length > colKeys.length + 1) o["المجموع / Total"] = r4(t);
    return o;
  });
  if (totals) {
    const tr: Row = { [rc]: "المجموع / Total" };
    for (const c of columns.slice(1)) tr[c] = r4(rows.reduce((s, r) => s + (toNum(r[c]) ?? 0), 0));
    rows.push(tr);
  }
  const out = saveExcel(xlsxName(args.output, `pivot_${safeName(rc)}${cc ? "_" + safeName(cc) : ""}.xlsx`), columns, rows, "pivot");
  const preview = [columns.join(" | "), ...rows.slice(0, upTo(30, 5000)).map((r) => columns.map((c) => r[c] ?? "").join(" | "))].join("\n");
  return { text: `Pivot table (${op}${vc ? ` of ${vc}` : ""}, rows: ${rc}${cc ? `, columns: ${cc}` : ""}) saved to ${rel(out)}:\n${preview}`, links: [out], studio: studioSheet(path.basename(out), "pivot", columns, rows) };
}

/** Value of a computed column: {column} placeholders; math when every part is numeric, else text. */
function computeCell(formula: string, r: Row, f: Frame): Cell {
  let numeric = true;
  const filled = formula.replace(/\{([^}]+)\}/g, (_, name) => {
    const c = resolveColumn(f, String(name).trim());
    const v = r[c];
    const n = toNum(v);
    if (n === null) numeric = false;
    return n === null ? String(v ?? "") : String(n);
  });
  const isMath = /^[\d\s.+\-*/%^()]+$|sqrt|round|min|max|abs|pow|log/.test(filled.replace(/\{|\}/g, ""));
  if (numeric && isMath) {
    try {
      return r4(safeEvaluateMath(filled));
    } catch {
      return null;
    }
  }
  return filled;
}

export function add_column(args: { path: string; name: string; formula?: string; kind?: string; column?: string; mapping?: Record<string, string>; sheet?: string; output?: string }): ToolOutput {
  const f = loadFrame(args.path, args.sheet ?? "");
  const name = String(args.name || "nouvelle_colonne");
  const kind = String(args.kind || (args.formula ? "formula" : "row_number"));
  const col = resolveColumn(f, args.column ?? "");
  if (["percent", "rank", "map", "cumulative"].includes(kind)) {
    const err = checkColumns(f, [col]);
    if (err || !col) return { text: err ?? `ERROR: kind '${kind}' needs column` };
  }
  if (kind === "formula") {
    const missing = [...String(args.formula ?? "").matchAll(/\{([^}]+)\}/g)].map((m) => resolveColumn(f, m[1].trim())).filter((c) => !f.columns.includes(c));
    if (missing.length) return { text: `ERROR: column(s) ${missing.join(", ")} not found. Columns: ${JSON.stringify(f.columns)}. Write column names in braces, e.g. "{الذكور} + {الإناث}".` };
  }
  const nums = col ? f.rows.map((r) => toNum(r[col]) ?? 0) : [];
  const total = nums.reduce((a, b) => a + b, 0);
  const sorted = [...nums].sort((a, b) => b - a);
  let running = 0;
  const rows = f.rows.map((r, i) => {
    let v: Cell = null;
    switch (kind) {
      case "formula": v = computeCell(String(args.formula ?? ""), r, f); break;
      case "percent": v = total ? r4((100 * nums[i]) / total) : null; break;
      case "rank": v = sorted.indexOf(nums[i]) + 1; break;
      case "cumulative": running += nums[i]; v = r4(running); break;
      case "map": {
        const m = args.mapping ?? {};
        const key = Object.keys(m).find((k) => normValue(k) === normValue(r[col]));
        v = key !== undefined ? m[key] : null;
        break;
      }
      default: v = i + 1;
    }
    return { ...r, [name]: v };
  });
  const columns = f.columns.includes(name) ? f.columns : [...f.columns, name];
  const out = saveExcel(xlsxName(args.output, `${safeName(path.parse(args.path).name)}_${safeName(name)}.xlsx`), columns, rows, f.sheet);
  const empty = rows.filter((r) => r[name] === null || r[name] === "").length;
  return {
    text: `Added column '${name}' (${kind}${kind === "formula" ? `: ${args.formula}` : col ? ` of ${col}` : ""}) to ${rows.length} rows, saved to ${rel(out)}. First values: ${rows.slice(0, upTo(5, 50)).map((r) => r[name]).join(", ")}${empty ? `\nWARNING: ${empty} rows got no value.` : ""}`,
    links: [out],
    studio: studioSheet(path.basename(out), f.sheet, columns, rows),
  };
}

export function compare_excel(args: { old_path: string; new_path: string; key?: string; sheet?: string; output?: string }): ToolOutput {
  const A = loadFrame(args.old_path, args.sheet ?? "");
  const B = loadFrame(args.new_path, args.sheet ?? "");
  const key = resolveColumn(A, args.key ?? "") || guessKey(A, B)[0] || A.columns[0];
  const kb = resolveColumn(B, key);
  if (!A.columns.includes(key) || !B.columns.includes(kb)) return { text: `ERROR: key column '${key}' must be in both files. Old: ${JSON.stringify(A.columns)}; new: ${JSON.stringify(B.columns)}` };
  const ia = new Map(A.rows.map((r) => [keyOf(r[key]), r]));
  const ib = new Map(B.rows.map((r) => [keyOf(r[kb]), r]));
  const common = A.columns.filter((c) => B.columns.includes(c) && c !== key);
  const changes: Row[] = [];
  for (const [k, ra] of ia) {
    if (!k) continue;
    const rb = ib.get(k);
    if (!rb) {
      changes.push({ [key]: ra[key], change: "removed / محذوف", column: "", old: "", new: "" });
      continue;
    }
    for (const c of common) {
      const x = ra[c], y = rb[c];
      const nx = toNum(x), ny = toNum(y);
      const same = nx !== null && ny !== null ? Math.abs(nx - ny) < 1e-9 : normValue(x) === normValue(y);
      if (!same) changes.push({ [key]: ra[key], change: "changed / معدل", column: c, old: x, new: y, ...(nx !== null && ny !== null ? { difference: r4(ny - nx) } : {}) });
    }
  }
  for (const [k, rb] of ib) if (k && !ia.has(k)) changes.push({ [key]: rb[kb], change: "added / مضاف", column: "", old: "", new: "" });
  const columns = [key, "change", "column", "old", "new", "difference"];
  const out = saveExcel(xlsxName(args.output, `comparaison_${safeName(path.parse(args.old_path).name)}.xlsx`), columns, changes, "comparaison");
  const count = (s: string) => changes.filter((c) => String(c.change).startsWith(s)).length;
  const colDiff = [
    ...A.columns.filter((c) => !B.columns.includes(c)).map((c) => `column removed: ${c}`),
    ...B.columns.filter((c) => !A.columns.includes(c)).map((c) => `column added: ${c}`),
  ];
  return {
    text: `Compared by ${key}: ${count("changed")} changed cells, ${count("added")} added rows, ${count("removed")} removed rows (old ${A.rows.length} rows, new ${B.rows.length}). Saved to ${rel(out)}.` +
      (colDiff.length ? `\n${colDiff.join("; ")}` : "") +
      (changes.length ? "\n" + changes.slice(0, upTo(25, 5000)).map((c) => `${c[key]}: ${c.change}${c.column ? ` ${c.column}: ${c.old} → ${c.new}` : ""}`).join("\n") : "\nNo difference."),
    links: [out],
    studio: changes.length ? studioSheet(path.basename(out), "comparaison", columns, changes) : undefined,
  };
}

export function clean_excel(args: {
  path: string; sheet?: string; output?: string; trim?: boolean; drop_empty_rows?: boolean; drop_empty_columns?: boolean; dedupe?: boolean;
  numbers?: boolean; fill_down?: string[];
}): ToolOutput {
  const f = loadFrame(args.path, args.sheet ?? "");
  const notes: string[] = [];
  let rows = f.rows.map((r) => ({ ...r }));
  let columns = [...f.columns];
  if (args.trim !== false) {
    let n = 0;
    for (const r of rows) for (const c of columns) if (typeof r[c] === "string") {
      const t = (r[c] as string).replace(/\s+/g, " ").trim();
      if (t !== r[c]) (r[c] = t === "" ? null : t), n++;
    }
    if (n) notes.push(`${n} cells trimmed`);
  }
  if (args.numbers !== false) {
    let n = 0;
    for (const c of columns) {
      const vals = rows.map((r) => r[c]).filter((v) => v !== null && v !== "");
      if (vals.length && vals.every((v) => toNum(v) !== null) && vals.some((v) => typeof v === "string")) {
        for (const r of rows) if (typeof r[c] === "string") (r[c] = toNum(r[c])), n++;
      }
    }
    if (n) notes.push(`${n} numbers stored as text converted`);
  }
  for (const c of (args.fill_down ?? []).map((x) => resolveColumn(f, String(x)))) {
    if (!columns.includes(c)) continue;
    let last: Cell = null, n = 0;
    for (const r of rows) {
      if (r[c] === null || r[c] === "") (r[c] = last), n++;
      else last = r[c];
    }
    notes.push(`${n} empty cells of ${c} filled from above`);
  }
  if (args.drop_empty_rows !== false) {
    const before = rows.length;
    rows = rows.filter((r) => columns.some((c) => r[c] !== null && r[c] !== ""));
    if (before - rows.length) notes.push(`${before - rows.length} empty rows removed`);
  }
  if (args.drop_empty_columns !== false) {
    const keep = columns.filter((c) => rows.some((r) => r[c] !== null && r[c] !== "") || !/^col_\d+$/.test(c));
    const gone = columns.filter((c) => !keep.includes(c));
    const allEmpty = keep.filter((c) => !rows.some((r) => r[c] !== null && r[c] !== ""));
    columns = keep.filter((c) => !allEmpty.includes(c));
    if (gone.length + allEmpty.length) notes.push(`${gone.length + allEmpty.length} empty columns removed`);
  }
  if (args.dedupe !== false) {
    const seen = new Set<string>();
    const before = rows.length;
    rows = rows.filter((r) => {
      const k = JSON.stringify(columns.map((c) => normValue(r[c])));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (before - rows.length) notes.push(`${before - rows.length} duplicate rows removed`);
  }
  const out = saveExcel(xlsxName(args.output, `${safeName(path.parse(args.path).name)}_propre.xlsx`), columns, rows, f.sheet);
  return { text: `Cleaned ${args.path}: ${rows.length} rows × ${columns.length} columns saved to ${rel(out)}.\n${notes.join("\n") || "Nothing needed cleaning."}`, links: [out], studio: studioSheet(path.basename(out), f.sheet, columns, rows) };
}

export function describe_excel(args: { path: string; sheet?: string }): ToolOutput {
  const f = loadFrame(args.path, args.sheet ?? "");
  const types = columnTypes(f);
  const lines = [`${args.path} — sheet ${f.sheet} (sheets: ${f.sheets.join(", ")}): ${f.rows.length} rows × ${f.columns.length} columns`];
  for (const c of f.columns) {
    const vals = f.rows.map((r) => r[c]).filter((v) => v !== null && String(v).trim() !== "");
    const empty = f.rows.length - vals.length;
    if (types[c] === "number" || types[c] === "mostly number") {
      const n = vals.map(toNum).filter((x): x is number => x !== null);
      lines.push(`- ${c} (number): sum ${r4(aggregate(n, "sum"))}, mean ${r4(aggregate(n, "mean"))}, median ${r4(aggregate(n, "median"))}, min ${aggregate(n, "min")}, max ${aggregate(n, "max")}${empty ? `, ${empty} empty` : ""}`);
    } else {
      const counts = new Map<string, number>();
      for (const v of vals) counts.set(String(v).trim(), (counts.get(String(v).trim()) ?? 0) + 1);
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, upTo(6, 60)).map(([k, v]) => `${k} (${v})`).join(", ");
      lines.push(`- ${c} (${types[c]}): ${counts.size} distinct values${empty ? `, ${empty} empty` : ""}; most frequent: ${top}`);
    }
  }
  const dup = f.rows.length - new Set(f.rows.map((r) => JSON.stringify(f.columns.map((c) => normValue(r[c]))))).size;
  if (dup) lines.push(`${dup} duplicate rows.`);
  return { text: lines.join("\n") };
}

export function stack_sheets(args: { path: string; output?: string; sheets?: string[] }): ToolOutput {
  const p = workPath(args.path);
  if (!fs.existsSync(p)) return { text: `ERROR: file not found: ${args.path}` };
  const wb = trimSheets(XLSX.read(fs.readFileSync(p), { type: "buffer" }));
  const names = Array.isArray(args.sheets) && args.sheets.length ? args.sheets.filter((s) => wb.SheetNames.includes(s)) : wb.SheetNames;
  const columns: string[] = [];
  const rows: Row[] = [];
  for (const s of names) {
    const f = loadFrame(args.path, s);
    for (const c of f.columns) if (!columns.includes(c)) columns.push(c);
    for (const r of f.rows) rows.push({ ...r, sheet: s });
  }
  columns.push("sheet");
  const out = saveExcel(xlsxName(args.output, `${safeName(path.parse(args.path).name)}_toutes_feuilles.xlsx`), columns, rows);
  return { text: `Stacked ${names.length} sheets (${names.join(", ")}): ${rows.length} rows saved to ${rel(out)} with a 'sheet' column.`, links: [out], studio: studioSheet(path.basename(out), "Sheet1", columns, rows) };
}

/** Excel / CSV / JSON conversions (Word and PDF tables arrive here already converted to Excel). */
export function convertTable(file: string, to: string, output?: string, sheet = ""): ToolOutput {
  const f = loadFrame(file, sheet);
  const base = safeName(output ? path.parse(output).name : path.parse(file).name);
  fs.mkdirSync(OUT, { recursive: true });
  let out = "";
  if (to === "csv") {
    out = path.join(OUT, `${base}.csv`);
    const ws = XLSX.utils.aoa_to_sheet([f.columns, ...f.rows.map((r) => f.columns.map((c) => r[c] ?? null))]);
    fs.writeFileSync(out, "\uFEFF" + XLSX.utils.sheet_to_csv(ws), "utf-8");
  } else if (to === "json") {
    out = path.join(OUT, `${base}.json`);
    fs.writeFileSync(out, JSON.stringify(f.rows, null, 2), "utf-8");
  } else if (to === "xlsx") {
    out = saveExcel(`${base}.xlsx`, f.columns, f.rows, f.sheet);
  } else if (to === "md" || to === "markdown") {
    out = path.join(OUT, `${base}.md`);
    fs.writeFileSync(out, [`| ${f.columns.join(" | ")} |`, `| ${f.columns.map(() => "---").join(" | ")} |`, ...f.rows.map((r) => `| ${f.columns.map((c) => String(r[c] ?? "").replace(/\|/g, "/")).join(" | ")} |`)].join("\n"), "utf-8");
  } else return { text: `ERROR: cannot convert a table to ${to}` };
  return { text: `Converted ${file} (${f.rows.length} rows) to ${rel(out)}`, links: [out] };
}
