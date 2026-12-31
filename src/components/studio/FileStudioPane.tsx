import { Safe } from "@/src/components/Safe";
import { lazy, Suspense, useMemo, useRef } from "react";
import {
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Brain,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Plus,
  Trash2,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import {
  Conversation,
  ReferenceItem,
  SpreadsheetData,
  StudioFile,
  ToolCallStep,
  WorkspaceTab,
  type WorkspaceSettings,
} from "@/src/types/chat";
import { cn, formatDuration, formatTimestamp } from "@/src/lib/utils";
import { ToolCallCard } from "@/src/components/chat/ToolCallCard";
import { SpreadsheetEditor } from "./SpreadsheetEditor";
import { ChartStudio } from "./ChartStudio";
import { DocumentEditor } from "./DocumentEditor";
import { Light } from "@/src/components/brand/Light";
import type { MadeFile } from "@/src/lib/madeFiles";
import { StudioTabs } from "./StudioTabs";
import { HomePane } from "./HomePane";
import { MadeList } from "./MadeList";
import type { OrbMode } from "@/src/components/brand/Orb";
import { useBlurIn } from "@/src/lib/useBlurIn";
import { WebPreview } from "./WebPreview";
import { TemplatesPane, type DesignPick } from "./TemplatesPane";

const BoardPane = lazy(() => import("./BoardPane").then((m) => ({ default: m.BoardPane })));
import { importSpreadsheetFile } from "./exporters";

interface FileStudioPaneProps {
  activeTab: WorkspaceTab;
  agentMode: OrbMode;
  /** How loud the user speaks. */
  /** The tool at work. */
  doing?: string;
  onTabChange: (tab: WorkspaceTab) => void;
  files: StudioFile[];
  activeFileId: string | null;
  onSelectFile: (file: StudioFile) => void;
  onUpdateFile: (fileId: string, patch: Partial<StudioFile>) => void;
  onCreateFile: (type: "spreadsheet" | "chart" | "document") => void;
  onImportSheet: (name: string, data: SpreadsheetData) => void;
  onCreateChartFromSheet: (file: StudioFile) => void;
  onDeleteFile: (fileId: string) => void;
  activeConversation: Conversation | null;
  /** The files made in every conversation, and the provider the messages go to. */
  made: MadeFile[];
  /** Those of the conversation on screen. */
  madeHere: MadeFile[];
  onDeleteMade: (paths: string[]) => Promise<string>;
  online: string;
  /** On a narrow window it is a drawer, with its own bar. */
  onClose?: () => void;
  settings: WorkspaceSettings;
  /** A document asked from the cards of a board. */
  conversation: { id: string; title: string };
  /** A presentation waits for its design. */
  pick: DesignPick | null;
  onPicked: (choice: string) => void;
  onDeck: (file: StudioFile) => void;
  onMake: (prompt: string, board: { id: string; cards: string[] }) => void;
}


export function FileStudioPane({
  activeTab,
  agentMode,
  doing,
  onTabChange,
  files,
  activeFileId,
  onSelectFile,
  onUpdateFile,
  onCreateFile,
  onImportSheet,
  onCreateChartFromSheet,
  onDeleteFile,
  activeConversation,
  made,
  madeHere,
  onDeleteMade,
  online,
  onClose,
  settings,
  onMake,
  conversation,
  pick,
  onPicked,
  onDeck,
}: FileStudioPaneProps) {
  const canvasRef = useBlurIn<HTMLDivElement>(activeTab);
  const importInputRef = useRef<HTMLInputElement>(null);

  const spreadsheets = useMemo(
    () => files.filter((f) => f.type === "spreadsheet"),
    [files]
  );
  const charts = useMemo(() => files.filter((f) => f.type === "chart"), [files]);
  const documents = useMemo(
    () => files.filter((f) => f.type === "document"),
    [files]
  );

  const webFiles = useMemo(() => files.filter((f) => f.type === "web"), [files]);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) ?? null,
    [files, activeFileId]
  );

  const currentSheet =
    activeFile?.type === "spreadsheet" ? activeFile : spreadsheets[0] ?? null;
  const currentChart =
    activeFile?.type === "chart" ? activeFile : charts[0] ?? null;
  const currentDoc =
    activeFile?.type === "document" ? activeFile : documents[0] ?? null;

  const currentWeb =
    activeFile?.type === "web" ? activeFile : webFiles[0] ?? null;

  const currentDeck = currentWeb?.web?.kind === "pptx" ? currentWeb : webFiles.find((f) => f.web?.kind === "pptx") ?? null;

  const trace = useMemo(() => {
    const msgs = activeConversation?.messages ?? [];
    const seenUrls = new Set<string>();
    const refs: ReferenceItem[] = [];
    const tools: ToolCallStep[] = [];
    const thoughts: Array<{
      id: string;
      text: string;
      status: string;
      durationMs?: number;
    }> = [];

    for (const m of msgs) {
      if (m.role !== "assistant") continue;
      for (const r of m.references ?? []) {
        if (!seenUrls.has(r.url)) {
          seenUrls.add(r.url);
          refs.push(r);
        }
      }
      for (const tc of m.toolCalls ?? []) tools.push(tc);
      for (const th of m.reasoning ?? []) thoughts.push(th);
    }

    return { refs, tools, thoughts };
  }, [activeConversation]);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    try {
      const result = await importSpreadsheetFile(picked);
      onImportSheet(result.name, result.spreadsheet);
    } catch {
      // Invalid spreadsheet ignored
    }
  };

  const getFileMeta = (f: StudioFile) => {
    if (f.type === "spreadsheet" && f.spreadsheet) {
      return `${f.spreadsheet.sheets ? `${f.spreadsheet.sheets.length} sheets · ` : ""}${f.spreadsheet.rows.length} rows × ${f.spreadsheet.columns.length} cols`;
    }
    if (f.type === "chart" && f.chart) {
      return `${f.chart.chartType} chart · ${f.chart.data.length} points`;
    }
    if (f.type === "document" && f.document) {
      const words = f.document.body.trim()
        ? f.document.body.trim().split(/\s+/).length
        : 0;
      return `${f.document.format.toUpperCase()} · ${words} words`;
    }
    if (f.type === "web" && f.web) return f.web.kind.toUpperCase();
    return f.type;
  };

  return (
    <section className={cn("panel flex h-full min-w-0 flex-1 flex-col", onClose && "rounded-none!")}>
      {activeTab === "home" && <Light busy={agentMode !== "idle"} />}
      {onClose && (
        <div className="night relative flex shrink-0 items-center gap-2 p-2.5 pb-0 text-foreground">
          <div className="bar flex h-11 min-w-0 flex-1 items-center px-1.5"><StudioTabs active={activeTab} onTab={onTabChange} files={files} conversation={activeConversation} designs={Boolean(pick)} /></div>
          <button type="button" onClick={onClose} className="bar grid h-11 w-11 shrink-0 place-items-center text-foreground cursor-pointer" aria-label="Hide file studio" title="Hide file studio"><X className="h-4 w-4" /></button>
        </div>
      )}
      {/* Main Studio Canvas */}
      <div className="relative min-h-0 flex-1">
      <div ref={canvasRef} className={cn("relay-scroll h-full overflow-y-auto", activeTab !== "home" && activeTab !== "board" && "p-3.5 sm:p-5", activeTab === "board" && "overflow-hidden")}>
        <Safe key={activeTab} what="This panel">
        {activeTab === "board" && <Suspense fallback={null}><BoardPane key={conversation.id} conversation={conversation} settings={settings} onMake={onMake} /></Suspense>}
        {activeTab === "home" && <HomePane mode={agentMode} doing={doing} made={madeHere} online={online} onAll={() => onTabChange("files")} />}
        {activeTab === "templates" && <TemplatesPane pick={pick} deck={currentDeck} conv={conversation.id} onPicked={onPicked} onDeck={onDeck} />}
        {activeTab === "files" && (
          <div className="mx-auto max-w-3xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-foreground">
                  Workspace File Studio
                </h2>
                <p className="mt-0.5 text-xs text-subtle-foreground">
                  Create, edit, import, and export live Excel workbooks, data charts, and PDF reports.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => void handleImport(e)}
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import .xlsx</span>
                </button>
                <button
                  type="button"
                  onClick={() => onCreateFile("spreadsheet")}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-success" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => onCreateFile("chart")}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-accent-text" />
                  <span>Chart</span>
                </button>
                <button
                  type="button"
                  onClick={() => onCreateFile("document")}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-warning" />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            {files.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface px-6 py-14 text-center">
                <FolderOpen className="mx-auto mb-2.5 h-6 w-6 text-subtle-foreground/60" />
                <p className="text-sm font-medium text-foreground">No files yet</p>
                <p className="mt-1 text-xs text-subtle-foreground">
                  Ask Nabih in chat to generate a spreadsheet, chart, or PDF—or create one above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {files.map((file) => {
                  const Icon =
                    file.type === "spreadsheet"
                      ? FileSpreadsheet
                      : file.type === "chart"
                        ? BarChart3
                        : file.type === "web"
                          ? Globe
                          : FileText;
                  const iconColor =
                    file.type === "spreadsheet"
                      ? "text-success"
                      : file.type === "chart"
                        ? "text-accent-text"
                        : "text-warning";
                  const isActive = file.id === activeFileId;
                  return (
                    <div
                      key={file.id}
                      className={cn(
                        "group flex items-center justify-between gap-2 rounded-xl border p-3.5 transition-colors",
                        isActive
                          ? "border-border-strong bg-surface-muted"
                          : "border-border bg-surface hover:border-border-strong hover:bg-surface-hover/40"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectFile(file)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-elevated">
                          <Icon className={cn("h-5 w-5", iconColor)} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-display text-[13px] font-semibold text-foreground">
                            {file.name}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-subtle-foreground tabular-nums">
                            {getFileMeta(file)} · {formatTimestamp(file.updatedAt)}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteFile(file.id)}
                        className="rounded-md p-1.5 text-subtle-foreground opacity-0 transition-opacity hover:bg-surface-hover hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer"
                        aria-label={`Delete ${file.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* The files of the other conversations stay closed until they are asked for. */}
            <MadeList key={conversation?.id} made={madeHere} title="Made in this chat" onDelete={onDeleteMade} />
            <MadeList key={`others ${conversation?.id}`} made={made.filter((f) => !madeHere.some((h) => h.path === f.path))} title="From your other chats" closed onDelete={onDeleteMade} />
          </div>
        )}

        {activeTab === "spreadsheet" && (
          currentSheet ? (
            <SpreadsheetEditor
              file={currentSheet}
              onUpdate={(patch) => onUpdateFile(currentSheet.id, patch)}
              onCreateChartFromSheet={onCreateChartFromSheet}
              onImportNewSheet={onImportSheet}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <FileSpreadsheet className="h-7 w-7 text-subtle-foreground/60" />
              <p className="text-sm text-muted-foreground">No spreadsheet selected yet.</p>
              <button
                type="button"
                onClick={() => onCreateFile("spreadsheet")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Excel workbook</span>
              </button>
            </div>
          )
        )}

        {activeTab === "charts" && (
          currentChart ? (
            <ChartStudio
              file={currentChart}
              onUpdate={(patch) => onUpdateFile(currentChart.id, patch)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <BarChart3 className="h-7 w-7 text-subtle-foreground/60" />
              <p className="text-sm text-muted-foreground">No chart created yet.</p>
              <button
                type="button"
                onClick={() => onCreateFile("chart")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create data chart</span>
              </button>
            </div>
          )
        )}

        {activeTab === "document" && (
          currentDoc ? (
            <DocumentEditor
              file={currentDoc}
              spreadsheets={spreadsheets}
              onUpdate={(patch) => onUpdateFile(currentDoc.id, patch)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <FileText className="h-7 w-7 text-subtle-foreground/60" />
              <p className="text-sm text-muted-foreground">No PDF report created yet.</p>
              <button
                type="button"
                onClick={() => onCreateFile("document")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-foreground px-3.5 text-xs font-medium text-background cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create PDF report</span>
              </button>
            </div>
          )
        )}

        {activeTab === "web" && (
          currentWeb?.web ? (
            <WebPreview file={currentWeb} settings={settings} onUpdateFile={onUpdateFile} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <Globe className="h-7 w-7 text-subtle-foreground/60" />
              <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
            </div>
          )
        )}

        {activeTab === "trace" && (
          <div className="mx-auto max-w-2xl space-y-6">
            <div>
              <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-semibold text-foreground">
                <Wrench className="h-4 w-4 text-accent-text" />
                <span>Tool calls</span>
                <span className="font-mono text-xs text-subtle-foreground tabular-nums">
                  {trace.tools.length}
                </span>
              </h2>
              {trace.tools.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-xs text-subtle-foreground">
                  File generation, calculations, and web searches appear here.
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-border bg-surface py-1">
                  {trace.tools.map((tc) => (
                    <ToolCallCard key={tc.id} toolCall={tc} defaultOpen />
                  ))}
                </div>
              )}
            </div>

            <div>
              <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-semibold text-foreground">
                <Brain className="h-4 w-4 text-accent-text" />
                <span>Reasoning</span>
                <span className="font-mono text-xs text-subtle-foreground tabular-nums">
                  {trace.thoughts.length}
                </span>
              </h2>
              {trace.thoughts.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-xs text-subtle-foreground">
                  Thought summaries captured during reasoning passes appear here.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {trace.thoughts.map((step, idx) => (
                    <div
                      key={step.id}
                      className="rounded-xl border border-border bg-surface px-4 py-3"
                    >
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-display font-semibold text-foreground">
                          Pass {idx + 1}
                        </span>
                        <span className="font-mono text-[11px] text-subtle-foreground tabular-nums">
                          {step.durationMs ? formatDuration(step.durationMs) : "Completed"}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                        {step.text || "Internal reasoning pass completed."}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-semibold text-foreground">
                <BookOpen className="h-4 w-4 text-accent-text" />
                <span>References</span>
                <span className="font-mono text-xs text-subtle-foreground tabular-nums">
                  {trace.refs.length}
                </span>
              </h2>
              {trace.refs.length === 0 ? (
                <div className="rounded-xl border border-border bg-surface px-4 py-8 text-center text-xs text-subtle-foreground">
                  Grounded citations from web search appear here.
                </div>
              ) : (
                <div className="space-y-2">
                  {trace.refs.map((ref, idx) => (
                    <a
                      key={ref.id}
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 transition-colors hover:border-border-strong"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">
                          {ref.title}
                        </p>
                        <p className="truncate font-mono text-[11px] text-subtle-foreground">
                          {idx + 1} · {ref.domain}
                        </p>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        </Safe>
      </div>
      </div>
    </section>
  );
}
