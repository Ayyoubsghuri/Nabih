import { useState } from "react";
import {
    BarChart3,
  BookA,
  BookOpen,
  CirclePlay,
  CloudSun,
  Download,
  MousePointerClick,
  Calculator,
  Check,
  X,
  Code2,
  ChevronDown,
  Clapperboard,
  Newspaper,
  Clock,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe,
  Layers,
  Link2,
  Loader2,
  Mail,
  Brain,
  Files,
  GitMerge,
  Presentation,
  Search,
  Workflow,
  Wrench,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { ToolCallStep } from "@/src/types/chat";
import { cn, formatDuration } from "@/src/lib/utils";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/src/components/ui/collapsible";

interface ToolCallCardProps {
  toolCall: ToolCallStep;
  defaultOpen?: boolean;
}

function getToolIcon(name: string) {
  switch (name) {
    case "evaluate_expression":
      return Calculator;
    case "acronym":
      return BookA;
    case "official_letter":
      return Mail;
    case "list_files":
    case "find_files":
    case "file_manage":
      return FolderOpen;
    case "search_files":
    case "file_outline":
      return Search;
    case "join_excel":
    case "compare_excel":
    case "merge_word":
    case "mail_merge":
      return GitMerge;
    case "pivot_table":
    case "add_column":
    case "clean_excel":
    case "describe_excel":
    case "stack_sheets":
    case "extract_tables":
      return FileSpreadsheet;
    case "edit_excel":
      return FileSpreadsheet;
    case "edit_powerpoint":
    case "edit_slide":
      return Presentation;
    case "edit_word":
    case "fill_word_template":
    case "write_file":
    case "edit_file":
      return FileText;
    case "pdf_tools":
    case "zip_files":
    case "compress_files":
    case "convert_file":
      return Files;
    case "create_presentation":
      return Presentation;
    case "create_diagram":
      return Workflow;
    case "search_news":
    case "read_news":
    case "news_pdf":
    case "news_sources":
      return Newspaper;
    case "gis_import":
    case "gis_layers":
    case "gis_query":
    case "gis_edit":
      return Layers;
    case "create_video":
    case "html_video":
    case "ffmpeg":
    case "news_video":
    case "edit_video":
      return Clapperboard;
    case "memory":
      return Brain;
    case "current_time":
      return Clock;
    case "read_excel":
    case "open_in_studio":
    case "split_excel":
    case "filter_excel":
    case "transform_excel":
    case "merge_excel":
    case "group_stats":
    case "create_spreadsheet":
      return FileSpreadsheet;
    case "run_code":
      return Code2;
    case "read_document":
    case "write_report":
    case "create_document":
      return FileText;
    case "make_chart":
    case "create_chart":
    case "create_dashboard":
      return BarChart3;
    case "get_world_time":
      return Clock;
    case "analyze_dataset":
      return BarChart3;
    case "google_search":
    case "browser":
    case "web_search":
    case "browser_open":
    case "browser_look":
      return Globe;
    case "browser_do":
    case "automate_browser":
      return MousePointerClick;
    case "youtube":
      return CirclePlay;
    case "live_info":
      return CloudSun;
    case "search_site":
    case "web_read":
      return BookOpen;
    case "web_scrape":
      return FileSpreadsheet;
    case "web_download":
    case "find_pictures":
    case "browser_save":
      return Download;
    case "url_context":
    case "fetch_url_metadata":
      return Link2;
    default:
      return Wrench;
  }
}

function getToolSubtitle(toolCall: ToolCallStep): string {
  const args = toolCall.arguments ?? {};
  if (typeof args.description === "string" && args.description) return args.description;
  if (toolCall.name === "browser") return [args.action, args.url ?? args.query ?? args.text ?? (args.index ? `[${args.index}]` : args.key)].filter(Boolean).join(" · ");
  if (toolCall.name === "browser_do" && Array.isArray(args.steps))
    return args.steps.map((s: Record<string, unknown>) => [String(s?.do ?? "").replace(/_/g, " "), s?.target ?? (s?.fields ? "form" : s?.value)].filter(Boolean).join(" ")).join(" → ").slice(0, 160);
  if (Array.isArray(args.urls) && args.urls.length) return args.urls.join(", ").slice(0, 160);
  if (typeof args.expression === "string") return args.expression;
  if (typeof args.location === "string") return args.location;
  if (typeof args.url === "string") return args.url;
  if (Array.isArray(args.queries) && args.queries.length > 0) {
    return String(args.queries[0]);
  }
  if (typeof args.query === "string") return args.query;
  if (typeof args.path === "string") return args.path;
  if (typeof args.excel_path === "string" && args.excel_path) return args.excel_path;
  if (typeof args.filename === "string") return args.filename;
  if (typeof args.field === "string") return args.field;
  if (typeof args.year === "string") return args.year;
  if (typeof args.name === "string") return args.name;
  return toolCall.name;
}

function StructuredToolResult({ toolCall }: { toolCall: ToolCallStep }) {
  const result = toolCall.result as Record<string, unknown> | undefined;
  if (!result || typeof result !== "object") return null;

  if (typeof result.output === "string") {
    return (
      <div className="relay-scroll mb-2.5 max-h-64 overflow-auto rounded-lg border border-border bg-surface-elevated px-3 py-2">
        <pre dir="auto" className="m-0 whitespace-pre-wrap break-words font-sans text-[12px] leading-relaxed text-foreground [unicode-bidi:plaintext]">
          {result.output}
        </pre>
      </div>
    );
  }

  if (toolCall.name === "evaluate_expression" && typeof result.formatted === "string") {
    return (
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2">
        <span className="font-mono text-xs text-muted-foreground break-all">
          {String(result.expression ?? "")}
        </span>
        <span className="font-mono text-base font-semibold text-foreground tabular-nums">
          = {result.formatted}
        </span>
      </div>
    );
  }

  if (toolCall.name === "get_world_time" && typeof result.localTime === "string") {
    return (
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2">
        <div>
          <p className="text-xs font-semibold text-foreground">
            {String(result.location ?? result.timeZone)}
          </p>
          <p className="text-[11px] text-subtle-foreground">
            {String(result.date ?? "")} · {String(result.utcOffset ?? "")}
          </p>
        </div>
        <span className="font-mono text-base font-semibold text-foreground tabular-nums">
          {result.localTime}
        </span>
      </div>
    );
  }

  if (toolCall.name === "analyze_dataset" && typeof result.mean === "number") {
    const unit = typeof result.unit === "string" && result.unit ? ` ${result.unit}` : "";
    const metrics = [
      { label: "Count", value: String(result.count) },
      { label: "Mean", value: `${result.mean}${unit}` },
      { label: "Median", value: `${result.median}${unit}` },
      { label: "Min", value: `${result.min}${unit}` },
      { label: "Max", value: `${result.max}${unit}` },
      { label: "Std dev", value: `${result.stdDev}${unit}` },
    ];
    return (
      <div className="mb-2.5 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-border bg-surface-elevated px-3 py-2 sm:grid-cols-3">
        {metrics.map((metric) => (
          <div key={metric.label} className="min-w-0">
            <div className="text-[10.5px] text-subtle-foreground">{metric.label}</div>
            <div className="truncate font-mono text-xs font-semibold text-foreground tabular-nums">
              {metric.value}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (toolCall.name === "fetch_url_metadata" && typeof result.title === "string") {
    return (
      <div className="mb-2.5 rounded-lg border border-border bg-surface-elevated px-3 py-2">
        <p className="text-xs font-medium text-foreground">{result.title}</p>
        <div className="mt-1 flex items-center gap-2 text-[11px] text-subtle-foreground tabular-nums">
          <span>HTTP {String(result.status ?? "")}</span>
          <span aria-hidden="true">·</span>
          <span>{Number(result.wordCount ?? 0).toLocaleString()} words</span>
        </div>
      </div>
    );
  }

  return null;
}

export function ToolCallCard({ toolCall, defaultOpen = false }: ToolCallCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [showRawJson, setShowRawJson] = useState(false);

  const Icon = getToolIcon(toolCall.name);
  const hasArgs = toolCall.arguments && Object.keys(toolCall.arguments).length > 0;
  const hasResult = toolCall.result !== undefined;

  return (
    <Collapsible open={open} onOpenChange={setOpen} >
      <div>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-3 px-3.5 py-2 text-left transition-colors hover:bg-surface-hover/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          >
            <span className={cn("ink-tile h-7 w-7 rounded-[9px]", toolCall.status === "error" && "bg-danger! text-white!", toolCall.status === "running" && "bg-[var(--mark)]!")}>
              {toolCall.status === "running" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : toolCall.status === "error" ? <X className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" strokeWidth={2.6} />}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-display text-[13px] font-semibold text-foreground">
                  {toolCall.displayName}
                </span>
                <Icon className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" aria-hidden="true" />
              </div>
              <p className="truncate text-[12px] text-muted-foreground tabular-nums">
                {(toolCall.status === "running" && toolCall.progress) || getToolSubtitle(toolCall)}
                {toolCall.durationMs ? ` · ${formatDuration(toolCall.durationMs)}` : ""}
              </p>
            </div>

            <ChevronDown
              className={cn(
                "mr-1 h-3.5 w-3.5 shrink-0 text-subtle-foreground transition-transform duration-150",
                open && "rotate-180"
              )}
            />
          </button>
        </CollapsibleTrigger>

        <AnimatePresence initial={false}>
          {open && (
            <CollapsibleContent forceMount asChild>
              <motion.div
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                className="px-3.5 pb-3 pt-1"
              >
                <StructuredToolResult toolCall={toolCall} />

                {toolCall.error && (
                  <p className="mb-2 text-xs text-danger">{toolCall.error}</p>
                )}

                {(hasArgs || hasResult) && (
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[11px] text-subtle-foreground">
                        {showRawJson ? "Raw JSON" : "Input"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowRawJson((prev) => !prev)}
                        className="text-[11px] font-medium text-accent-text hover:underline cursor-pointer"
                      >
                        {showRawJson ? "Compact" : "JSON"}
                      </button>
                    </div>
                    {showRawJson ? (
                      <div className="relay-scroll max-h-48 overflow-auto rounded-lg border border-border bg-surface-elevated p-2.5">
                        <pre className="m-0 font-mono text-[11px] leading-relaxed text-foreground">
                          {JSON.stringify(
                            { arguments: toolCall.arguments, result: toolCall.result },
                            null,
                            2
                          )}
                        </pre>
                      </div>
                    ) : typeof toolCall.arguments?.code === "string" ? (
                      <div className="relay-scroll max-h-72 overflow-auto rounded-lg border border-border bg-surface-elevated p-2.5" dir="ltr">
                        <pre className="m-0 whitespace-pre font-mono text-[11px] leading-relaxed text-foreground [unicode-bidi:plaintext]">
                          {toolCall.arguments.code}
                        </pre>
                      </div>
                    ) : (
                      <p className="font-mono text-[11px] text-muted-foreground break-all">
                        {JSON.stringify(toolCall.arguments)}
                      </p>
                    )}
                  </div>
                )}
              </motion.div>
            </CollapsibleContent>
          )}
        </AnimatePresence>
      </div>
    </Collapsible>
  );
}
