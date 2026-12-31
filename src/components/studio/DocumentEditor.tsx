import { useState } from "react";
import { Download, FileText, Table } from "lucide-react";
import { DocumentData, StudioFile } from "@/src/types/chat";
import { cn } from "@/src/lib/utils";
import { MarkdownContent } from "@/src/components/chat/MarkdownContent";
import { exportDocumentToDocx, exportDocumentToMarkdown, exportDocumentToPdf } from "./exporters";

interface DocumentEditorProps {
  file: StudioFile;
  spreadsheets: StudioFile[];
  onUpdate: (patch: Partial<StudioFile>) => void;
}

type DocViewMode = "split" | "edit" | "preview";

export function DocumentEditor({
  file,
  spreadsheets,
  onUpdate,
}: DocumentEditorProps) {
  const [viewMode, setViewMode] = useState<DocViewMode>("split");

  const doc = file.document ?? {
    subtitle: "",
    format: "pdf",
    body: "",
  };

  const updateDoc = (next: Partial<DocumentData>) => {
    onUpdate({
      document: { ...doc, ...next },
      updatedAt: Date.now(),
    });
  };

  const handleInsertSheetTable = () => {
    const firstSheet = spreadsheets[0]?.spreadsheet;
    if (!firstSheet) return;
    updateDoc({
      tableColumns: [...firstSheet.columns],
      tableRows: firstSheet.rows.map((r) => [...r]),
    });
  };

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-accent-text" />
          <input
            type="text"
            value={file.name}
            onChange={(e) => onUpdate({ name: e.target.value, updatedAt: Date.now() })}
            className="w-48 min-w-0 truncate rounded-md bg-transparent px-1 py-0.5 font-display text-xs font-semibold text-foreground hover:bg-surface-muted focus:bg-surface-muted focus:outline-none sm:w-64"
            aria-label="Document filename"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg bg-surface-elevated p-0.5">
            {(["edit", "split", "preview"] as DocViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={cn(
                  "rounded-md px-2 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer",
                  viewMode === mode
                    ? "bg-surface text-foreground shadow-xs"
                    : "text-subtle-foreground hover:text-foreground"
                )}
              >
                {mode}
              </button>
            ))}
          </div>

          {spreadsheets.length > 0 && (
            <button
              type="button"
              onClick={handleInsertSheetTable}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
              title="Attach table from first spreadsheet"
            >
              <Table className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Embed table</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => exportDocumentToMarkdown(file.name, doc)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            .md
          </button>

          <button
            type="button"
            onClick={() => void exportDocumentToDocx(file.name, doc)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-surface-elevated px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground cursor-pointer"
            title="Download as Word (.docx)"
          >
            Word
          </button>

          <button
            type="button"
            onClick={() => exportDocumentToPdf(file.name, doc)}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-foreground px-2.5 text-xs font-medium text-background transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download PDF</span>
          </button>
        </div>
      </div>

      {/* Editor & Live PDF Sheet Preview */}
      <div
        className={cn(
          "grid min-h-0 flex-1 gap-3",
          viewMode === "split" ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"
        )}
      >
        {(viewMode === "edit" || viewMode === "split") && (
          <div className="flex min-h-[260px] flex-col rounded-xl border border-border bg-surface p-3.5">
            <input
              type="text"
              value={doc.subtitle ?? ""}
              placeholder="Title (optional)"
              onChange={(e) => updateDoc({ subtitle: e.target.value })}
              className="mb-2 border-b border-border pb-2 text-xs text-muted-foreground placeholder:text-subtle-foreground/60 focus:border-border-strong focus:outline-none"
            />
            <textarea
              value={doc.body}
              onChange={(e) => updateDoc({ body: e.target.value })}
              placeholder="Write your report in Markdown. Headings, lists, bold text, and embedded tables export cleanly to PDF."
              dir="auto"
              style={{ unicodeBidi: "plaintext" }}
              className="relay-scroll min-h-0 flex-1 resize-none bg-transparent font-mono text-[12.5px] leading-relaxed text-foreground placeholder:text-subtle-foreground focus:outline-none"
            />
          </div>
        )}

        {(viewMode === "preview" || viewMode === "split") && (
          <div className="relay-scroll overflow-y-auto rounded-xl border border-border bg-[#ffffff] p-6 text-[#18181b] sm:p-8">
            <div className="mx-auto max-w-xl">
              {/* Only a title that the document has: never the name of the file. */}
              {doc.subtitle && (
                <h1 dir="auto" className="mb-4 font-display text-xl font-bold tracking-tight text-[#111113]">
                  {doc.subtitle}
                </h1>
              )}

              <div className="doc-paper prose-light [&_a]:text-[#2563eb] [&_h1]:text-[#111113] [&_h2]:text-[#111113] [&_h3]:text-[#18181b] [&_p]:text-[#27272a] [&_li]:text-[#27272a] [&_strong]:text-[#111113] [&_code]:bg-[#f4f4f5] [&_code]:text-[#18181b] [&_code]:border-[#e4e4e7]">
                <MarkdownContent content={doc.body || "*Start typing to preview your PDF report.*"} />
              </div>

              {doc.tableColumns &&
                doc.tableColumns.length > 0 &&
                doc.tableRows &&
                doc.tableRows.length > 0 && (
                  <div className="mt-6 overflow-x-auto rounded-lg border border-[#e4e4e7]">
                    <table className="w-full border-collapse text-xs tabular-nums">
                      <thead className="bg-[#18181b] text-[#fafafa]">
                        <tr>
                          {doc.tableColumns.map((col, idx) => (
                            <th
                              key={idx}
                              className="px-3 py-2 text-start font-display text-[11px] font-semibold"
                            >
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {doc.tableRows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={rIdx % 2 === 1 ? "bg-[#f4f4f5]" : "bg-white"}
                          >
                            {doc.tableColumns!.map((_, cIdx) => (
                              <td
                                key={cIdx}
                                className="border-t border-[#e4e4e7] px-3 py-1.5 text-start text-[#27272a] [unicode-bidi:plaintext]"
                              >
                                {String(row[cIdx] ?? "")}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
