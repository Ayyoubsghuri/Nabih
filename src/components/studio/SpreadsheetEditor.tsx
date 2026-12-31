import { useMemo, useRef, useState } from "react";
import { CheckBar, Choices, type Suspect, fixes, fromRight, usePicked, useSuspects, sayOf } from "./Checked";
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { SpreadsheetData, StudioFile } from "@/src/types/chat";
import {
  allSheets,
  exportSpreadsheetToCsv,
  exportSpreadsheetToPdf,
  exportSpreadsheetToXlsx,
  importSpreadsheetFile,
} from "./exporters";

interface SpreadsheetEditorProps {
  file: StudioFile;
  onUpdate: (patch: Partial<StudioFile>) => void;
  onCreateChartFromSheet: (file: StudioFile) => void;
  onImportNewSheet: (name: string, data: SpreadsheetData) => void;
}

const waiting = new Map<string, { timer: number; send: () => void }>();
/** What was changed in the tables of a document is saved in their Excel file and on the board, once the user pauses. */
function saveLater(data: SpreadsheetData, say: (s: string) => void) {
  const file = data.file!, body = JSON.stringify({ file, sheets: allSheets(data) });
  window.clearTimeout(waiting.get(file)?.timer);
  const send = () => {
    window.clearTimeout(waiting.get(file)?.timer);
    waiting.delete(file);
    fetch("/api/tables/save", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: body.length < 60_000 }).then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error);
      say(`saved in ${file.split("/").pop()}`);
      if (d.board) window.dispatchEvent(new CustomEvent("nabih-tables", { detail: { board: d.board } }));
    }).catch((e) => say(`Not saved: ${e?.message || "Nabih did not answer"}`));
  };
  waiting.set(file, { timer: window.setTimeout(send, 700), send });
}
window.addEventListener("pagehide", () => waiting.forEach((w) => w.send()));

export function SpreadsheetEditor({
  file,
  onUpdate,
  onCreateChartFromSheet,
  onImportNewSheet,
}: SpreadsheetEditorProps) {
  const importRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const data = file.spreadsheet ?? {
    sheetName: "Sheet1",
    columns: ["Column A", "Column B"],
    rows: [["", ""]],
  };

  const [saved, setSaved] = useState("");
  const updateData = (next: SpreadsheetData) => {
    onUpdate({ spreadsheet: next, updatedAt: Date.now() });
    if (next.file) (setSaved("saving…"), saveLater(next, (s) => setSaved(s)));
  };

  // The tabs: the sheet that is left keeps what was changed in it.
  const sheets = allSheets(data), now = data.at ?? 0;
  const showSheet = (i: number) => {
    if (i === now || !sheets[i]) return;
    setAt(null), picked.stop();
    onUpdate({ spreadsheet: { ...sheets[i], sheets, at: i, file: data.file }, updatedAt: Date.now() });
  };
  /** Wide enough for its text. */
  const wide = useMemo(() => data.columns.map((c, i) => {
    const long = data.rows.slice(0, 300).map((r) => String(r[i] ?? "").length).sort((a, b) => a - b);
    return Math.round(Math.min(380, Math.max(110, String(c).length * 7.5 + 44, (long[Math.floor(long.length * 0.95)] ?? 0) * 6.4 + 28)));
  }), [data]);

  // Words to check: the columns are row 0, as in the Excel file.
  const grid = useMemo(() => [data.columns, ...data.rows].map((r) => r.map((v) => String(v ?? ""))), [data]);
  const suspects = useSuspects(grid, data.keep, data.twice), picked = usePicked(suspects);
  const [at, setAt] = useState<{ s: Suspect; cell: [number, number]; box: DOMRect } | null>(null);
  const fix = fixes(grid, data.keep ?? [], (f) => updateData({ ...data, keep: f.keep, columns: f.rows[0], rows: data.rows.map((r, i) => r.map((v, c) => (f.rows[i + 1][c] === grid[i + 1][c] ? v : typeof v === "number" && /^-?\d+(\.\d+)?$/.test(f.rows[i + 1][c]) ? Number(f.rows[i + 1][c]) : f.rows[i + 1][c]))) }));
  const doubtful = (r: number, c: number) => suspects.find((s) => s.cells.some(([a, b]) => a === r && b === c));
  const rtl = fromRight(grid);

  const handleCellChange = (rIdx: number, cIdx: number, raw: string) => {
    const trimmed = raw.trim();
    const coerced: string | number =
      trimmed !== "" && /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : raw;
    const rows = data.rows.map((row, ri) =>
      ri === rIdx ? row.map((cell, ci) => (ci === cIdx ? coerced : cell)) : row
    );
    updateData({ ...data, rows });
  };

  const handleHeaderChange = (cIdx: number, value: string) => {
    const columns = data.columns.map((col, idx) => (idx === cIdx ? value : col));
    updateData({ ...data, columns });
  };

  const handleAddRow = () => {
    updateData({
      ...data,
      rows: [...data.rows, data.columns.map(() => "")],
    });
  };

  /** The cells kept as they are follow their row or column when another one is deleted. */
  const keptWithout = (gone: number, side: 1 | 2) => data.keep?.flatMap((k) => {
    const m = k.match(/^(.*)@(\d+):(\d+)$/);
    if (!m) return [k];
    const at = [Number(m[2]), Number(m[3])];
    if (at[side - 1] === gone) return [];
    if (at[side - 1] > gone) at[side - 1]--;
    return [`${m[1]}@${at.join(":")}`];
  });

  const handleDeleteRow = (rIdx: number) => {
    updateData({
      ...data,
      keep: keptWithout(rIdx + 1, 1),
      rows: data.rows.filter((_, idx) => idx !== rIdx),
    });
  };

  const handleAddColumn = () => {
    const newCol = `Column ${data.columns.length + 1}`;
    updateData({
      ...data,
      columns: [...data.columns, newCol],
      rows: data.rows.map((row) => [...row, ""]),
    });
  };

  const handleDeleteColumn = (cIdx: number) => {
    if (data.columns.length <= 1) return;
    updateData({
      ...data,
      keep: keptWithout(cIdx, 2),
      columns: data.columns.filter((_, idx) => idx !== cIdx),
      rows: data.rows.map((row) => row.filter((_, idx) => idx !== cIdx)),
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setImportError(null);
    try {
      const result = await importSpreadsheetFile(picked);
      onImportNewSheet(result.name, result.spreadsheet);
    } catch {
      setImportError("Could not parse that file. Please upload a valid .xlsx or .csv file.");
    }
  };

  const columnSummaries = useMemo(() => {
    return data.columns.map((_, cIdx) => {
      const nums = data.rows
        .map((row) => (String(row[cIdx] ?? "").trim() ? Number(row[cIdx]) : NaN))
        .filter((n) => Number.isFinite(n));
      if (nums.length === 0 || cIdx === 0) return null;
      const sum = nums.reduce((a, b) => a + b, 0);
      const avg = sum / nums.length;
      const fmt = (n: number) =>
        Math.abs(n) >= 100
          ? n.toLocaleString("en-US", { maximumFractionDigits: 1 })
          : Number(n.toFixed(2)).toString();
      return { sum: fmt(sum), avg: fmt(avg) };
    });
  }, [data]);

  return (
    <div data-checked="" className="flex h-full flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-success" />
          <input
            type="text"
            value={file.name}
            onChange={(e) => onUpdate({ name: e.target.value, updatedAt: Date.now() })}
            className="w-48 min-w-0 truncate rounded-md bg-transparent px-1 py-0.5 font-display text-xs font-semibold text-foreground hover:bg-surface-muted focus:bg-surface-muted focus:outline-none sm:w-64"
            aria-label="Spreadsheet filename"
          />
          <span className="hidden text-xs text-subtle-foreground sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="hidden font-mono text-[11px] text-subtle-foreground tabular-nums sm:inline">
            {data.rows.length} rows × {data.columns.length} cols
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={importRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => void handleImportFile(e)}
          />
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import</span>
          </button>

          <button
            type="button"
            onClick={() => onCreateChartFromSheet(file)}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-accent-text transition-colors hover:bg-surface-hover cursor-pointer"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Chart</span>
          </button>

          <button
            type="button"
            onClick={() => exportSpreadsheetToCsv(file.name, data)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            CSV
          </button>

          <button
            type="button"
            onClick={() => exportSpreadsheetToPdf(file.name, data)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            PDF
          </button>

          <button
            type="button"
            onClick={() => exportSpreadsheetToXlsx(file.name, data)}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-foreground px-2.5 text-xs font-medium text-background transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>.xlsx</span>
          </button>
        </div>
      </div>

      {importError && (
        <p className="text-xs font-medium text-danger" role="alert">
          {importError}
        </p>
      )}

      {data.file && saved && <p role="status" className={`-mt-1 text-[11.5px] ${/^sav/.test(saved) ? "text-subtle-foreground" : "font-medium text-danger"}`}>{saved}</p>}
      <CheckBar list={suspects} fix={fix} picked={picked} />
      {at && <Choices {...at} fix={fix} onDone={() => setAt(null)} />}

      {/* Editable Excel Grid */}
      <div key={rtl ? "rtl" : "ltr"} dir={rtl ? "rtl" : "ltr"} className="relay-scroll flex-1 overflow-auto rounded-xl border border-border bg-surface">
        <table dir={rtl ? "rtl" : "ltr"} className="w-full min-w-[540px] border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-surface-elevated">
            <tr>
              <th className="w-10 border-b border-r border-border px-2 py-2 text-center font-mono text-[10.5px] font-medium text-subtle-foreground">
                #
              </th>
              {data.columns.map((col, cIdx) => { const doubt = doubtful(0, cIdx); return (
                <th
                  key={cIdx}
                  style={{ minWidth: wide[cIdx] }}
                  className={`group border-b border-x border-border p-0 text-start ${picked.has(0, cIdx) ? "bg-accent-soft ring-2 ring-inset ring-accent" : doubt ? "bg-yellow-300/50" : "bg-surface-muted"}`}
                >
                  <div className="flex items-center justify-between gap-1 px-2.5 py-2">
                    <input
                      type="text"
                      value={col}
                      dir="auto"
                      onMouseDown={doubt && picked.on ? (e) => (e.preventDefault(), picked.toggle(0, cIdx)) : undefined}
                      onChange={(e) => handleHeaderChange(cIdx, e.target.value)}
                      className="min-w-0 flex-1 bg-transparent font-display text-xs font-semibold text-foreground focus:outline-none"
                      aria-label={`Column ${cIdx + 1} header`}
                    />
                    {doubt && <button type="button" data-doubt="" title={sayOf(doubt)} aria-pressed={picked.on ? picked.has(0, cIdx) : undefined} onClick={(e) => (picked.on ? picked.toggle(0, cIdx) : setAt({ s: doubt, cell: [0, cIdx], box: e.currentTarget.getBoundingClientRect() }))} className="shrink-0 cursor-pointer rounded bg-yellow-300/70 px-1.5 py-0.5 text-[11px] font-semibold text-neutral-900 hover:bg-yellow-300"><bdi>{picked.has(0, cIdx) ? "✓ " : ""}{doubt.word}</bdi></button>}
                    {data.columns.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteColumn(cIdx)}
                        className="rounded p-0.5 text-subtle-foreground opacity-0 transition-opacity hover:text-danger group-hover:opacity-100 cursor-pointer"
                        aria-label={`Remove column ${col}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </th>
              ); })}
              <th className="w-10 border-b border-border p-1 text-center">
                <button
                  type="button"
                  onClick={handleAddColumn}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-subtle-foreground hover:bg-surface-hover hover:text-foreground cursor-pointer"
                  aria-label="Add column"
                  title="Add column"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </th>
            </tr>
          </thead>

          <tbody>
            {data.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="group transition-colors hover:bg-surface-elevated/60"
              >
                <td className="border-b border-r border-border bg-surface-elevated/40 px-2 py-1.5 text-center font-mono text-[10.5px] text-subtle-foreground tabular-nums">
                  {rIdx + 1}
                </td>
                {data.columns.map((_, cIdx) => {
                  const val = row[cIdx] ?? "";
                  const isNumeric = typeof val === "number", doubt = doubtful(rIdx + 1, cIdx);
                  return (
                    <td
                      key={cIdx}
                      className={`relative border-b border-x border-border p-0 focus-within:bg-accent-soft/25 focus-within:ring-1 focus-within:ring-inset focus-within:ring-accent ${picked.has(rIdx + 1, cIdx) ? "bg-accent-soft ring-2 ring-inset ring-accent" : ""}`}
                    >
                      <input
                        type="text"
                        value={String(val)}
                        dir="auto"
                        onMouseDown={doubt && picked.on ? (e) => (e.preventDefault(), picked.toggle(rIdx + 1, cIdx)) : undefined}
                        title={String(val).length > 18 ? String(val) : undefined}
                        onChange={(e) => handleCellChange(rIdx, cIdx, e.target.value)}
                        className={`w-full py-2 text-xs text-foreground focus:outline-none ${doubt ? (rtl ? "pr-2.5" : "pl-2.5") : "px-2.5"} ${doubt ? `${doubt.to.length ? (rtl ? "pl-20" : "pr-20") : rtl ? "pl-8" : "pr-8"} ${picked.has(rIdx + 1, cIdx) ? "bg-transparent" : "bg-yellow-300/30"} ${picked.on ? "cursor-pointer" : ""}` : "bg-transparent"} ${
                          isNumeric ? "text-center tabular-nums" : ""
                        }`}
                      />
                      {doubt && <button type="button" data-doubt="" title={sayOf(doubt)} aria-pressed={picked.on ? picked.has(rIdx + 1, cIdx) : undefined} onClick={(e) => (picked.on ? picked.toggle(rIdx + 1, cIdx) : setAt({ s: doubt, cell: [rIdx + 1, cIdx], box: e.currentTarget.getBoundingClientRect() }))} className="absolute end-1 top-1/2 max-w-[60%] -translate-y-1/2 cursor-pointer truncate rounded border border-warning/50 bg-surface px-1 text-[10.5px] font-semibold text-foreground hover:bg-surface-hover"><bdi>{picked.has(rIdx + 1, cIdx) ? "✓ " : ""}{doubt.to[0] ?? ""}?</bdi></button>}
                    </td>
                  );
                })}
                <td className="border-b border-border p-1 text-center">
                  <button
                    type="button"
                    onClick={() => handleDeleteRow(rIdx)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-subtle-foreground opacity-0 transition-opacity hover:bg-surface-hover hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer"
                    aria-label={`Delete row ${rIdx + 1}`}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>

          {/* Live formula summary footer */}
          <tfoot className="bg-surface-elevated">
            <tr>
              <td className="border-r border-border px-2 py-2 text-center font-mono text-[10px] font-semibold text-subtle-foreground">
                AVG
              </td>
              {data.columns.map((_, cIdx) => {
                const summary = columnSummaries[cIdx];
                return (
                  <td
                    key={cIdx}
                    className="border-r border-border px-2.5 py-2 text-right font-mono text-[11px] text-muted-foreground tabular-nums last:border-r-0"
                  >
                    {summary ? (
                      <div className="flex flex-col items-end">
                        <span className="text-foreground">{summary.avg}</span>
                        <span className="text-[10px] text-subtle-foreground">
                          Sum {summary.sum}
                        </span>
                      </div>
                    ) : (
                      <span className="text-subtle-foreground">—</span>
                    )}
                  </td>
                );
              })}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      {sheets.length > 1 && (
        <div role="tablist" aria-label="Sheets" dir={rtl ? "rtl" : "ltr"} className="relay-scroll flex shrink-0 gap-1 overflow-x-auto pb-1">
          {sheets.map((s, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === now}
              onClick={() => showSheet(i)}
              title={`${s.sheetName}: ${s.rows.length} × ${s.columns.length}`}
              className={`h-8 shrink-0 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${i === now ? "border-accent bg-accent-soft text-foreground" : "border-border bg-surface text-muted-foreground hover:bg-surface-hover hover:text-foreground"}`}
            >
              {s.sheetName} <span className="text-subtle-foreground tabular-nums">· {s.rows.length}</span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom add controls */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 font-medium text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add row</span>
          </button>
          <button
            type="button"
            onClick={handleAddColumn}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add column</span>
          </button>
        </div>

        <input
          type="text"
          value={data.sheetName}
          onChange={(e) =>
            updateData({ ...data, sheetName: e.target.value })
          }
          className="h-8 w-36 rounded-lg border border-border bg-surface px-2.5 text-xs text-muted-foreground focus:border-border-strong focus:text-foreground focus:outline-none"
          aria-label="Sheet tab name"
          title="Worksheet tab name"
        />
      </div>
    </div>
  );
}
