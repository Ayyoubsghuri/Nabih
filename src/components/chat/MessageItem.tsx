import { useState } from "react";
import { AlertCircle, Check, Copy, Pencil, RotateCcw, X } from "lucide-react";
import { motion } from "framer-motion";
import { ChatMessage, ReferenceItem, TokensUsed, WorkspaceSettings } from "@/src/types/chat";
import { BrandMark, OrbSpinner } from "@/src/components/brand/Brand";
import { cn } from "@/src/lib/utils";
import { useSmoothText, wholeMarkdown } from "@/src/lib/useSmoothText";
import { MarkdownContent } from "./MarkdownContent";
import { ReasoningPanel } from "./ReasoningPanel";
import { ToolCallCard } from "./ToolCallCard";
import { ReferencesStrip } from "./ReferencesStrip";
import { AttachmentPreview } from "./AttachmentPreview";
import { Button } from "@/src/components/ui/button";

const thousands = (n: number) =>
  n < 1000 ? String(n) : n < 99_500 ? `${(n / 1000).toFixed(1)}k` : n < 1e6 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`;
const tokensTitle = (u: TokensUsed) =>
  `${u.read.toLocaleString("en-US")} read${u.cached ? `, ${Math.round((100 * u.cached) / u.read)}% of them from the provider's cache (much cheaper)` : ""}\n${u.wrote.toLocaleString("en-US")} written\n${u.calls} call${u.calls > 1 ? "s" : ""} to the model`;

/** The answer while it is written: only this part is drawn again at each step. */
function Answer({ text, compact, live }: { text: string; compact: boolean; live: boolean }) {
  const shown = useSmoothText(text, live);
  if (!shown) return null;
  const running = live || shown.length < text.length;
  return <MarkdownContent content={running ? wholeMarkdown(shown) : shown} compact={compact} isStreaming={running} />;
}

/** The question at the end of an answer, to say yes or no to. */
export interface Follow { id: string; conv: string; yes: string; no: string }

interface MessageItemProps {
  follow?: Follow;
  onFollow?: (f: Follow, ok: boolean) => void;
  message: ChatMessage;
  settings: WorkspaceSettings;
  isLastAssistant: boolean;
  isStreamingAny: boolean;
  onRegenerate: () => void;
  /** It was cut off: the work goes on from there. */
  onContinue?: () => void;
  onEditResend: (messageId: string, newText: string) => void;
  onOpenInspector: () => void;
  onPreviewReference?: (ref: ReferenceItem) => void;
}

export function MessageItem({
  follow,
  onFollow,
  message,
  settings,
  isLastAssistant,
  isStreamingAny,
  onRegenerate,
  onContinue,
  onEditResend,
  onOpenInspector,
  onPreviewReference,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);

  const isCompact = settings.density === "compact";
  const isUser = message.role === "user";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSaveEdit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setIsEditing(false);
    onEditResend(message.id, trimmed);
  };

  if (isUser) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className={cn("group", isCompact ? "py-2" : "py-3.5")}
      >
        <div className="flex flex-col items-end gap-2">
          {message.attachments && message.attachments.length > 0 && (
            <AttachmentPreview attachments={message.attachments} />
          )}

          {isEditing ? (
            <div className="w-full rounded-xl border border-border-strong bg-surface p-3">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={3}
                className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-foreground focus:outline-none"
                autoFocus
              />
              <div className="mt-2 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDraft(message.content);
                    setIsEditing(false);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={handleSaveEdit}>
                  Send edit
                </Button>
              </div>
            </div>
          ) : (
            <div className="user-bubble max-w-[88%] rounded-[20px] rounded-ee-md px-4 py-2.5">
              <p
                dir="auto"
                className={cn(
                  "whitespace-pre-wrap leading-relaxed",
                  isCompact ? "text-[13px]" : "text-[13.5px]"
                )}
              >
                {message.content}
              </p>
            </div>
          )}

          {!isStreamingAny && !isEditing && (
            <button
              type="button"
              onClick={() => {
                setDraft(message.content);
                setIsEditing(true);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-subtle-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer"
            >
              <Pencil className="h-3 w-3" />
              Edit prompt
            </button>
          )}
        </div>
      </motion.div>
    );
  }

  const hasReasoning = (message.reasoning?.length ?? 0) > 0;
  const hasTools = (message.toolCalls?.length ?? 0) > 0;
  const hasRefs = (message.references?.length ?? 0) > 0;
  const isStreaming = message.status === "streaming";
  const step = isStreaming ? message.toolCalls?.filter((t) => t.status === "running").at(-1) : undefined;
  const thinking = !message.content || message.reasoning?.some((r) => r.status === "thinking");

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={cn("group relative min-w-0 ps-8", isCompact ? "py-2" : "py-3.5")}
    >
      {isStreaming ? <OrbSpinner className={cn("absolute start-0 h-[22px] w-[22px]", isCompact ? "top-2" : "top-3.5")} /> : <BrandMark className={cn("absolute start-0 h-[22px] w-[22px]", isCompact ? "top-2" : "top-3.5")} />}
      {isStreaming && (
        <h2 role="status" className="mb-2 line-clamp-2 pb-1 font-display text-[25px] font-medium leading-[1.12] tracking-[-0.04em]">
          <bdi>{step ? step.displayName : thinking ? "Thinking" : "Writing"}</bdi> <span className="big-word">now</span>
        </h2>
      )}
      {hasReasoning && (
        <ReasoningPanel
          steps={message.reasoning!}
          defaultOpen={settings.autoExpandReasoning}
          live={
            message.status === "streaming" &&
            (!message.content.trim() || message.reasoning!.some((r) => r.status === "thinking"))
          }
        />
      )}

      {hasTools && (
        <div className="mb-4 overflow-hidden rounded-[20px] bg-surface py-1">
          {message.toolCalls!.map((tc) => (
            <ToolCallCard
              key={tc.id}
              toolCall={tc}
              defaultOpen={settings.autoExpandToolCalls}
            />
          ))}
        </div>
      )}

      {(message.content || isStreaming) && <Answer text={message.content} compact={isCompact} live={isStreaming} />}

      {message.status === "error" && message.error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-[13px] text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-snug">{message.error}</p>
        </div>
      )}

      {hasRefs && (
        <ReferencesStrip
          references={message.references!}
          onInspect={onOpenInspector}
          onPreviewReference={onPreviewReference}
        />
      )}

      {follow && !isStreamingAny && (
        <div className="mt-3 flex gap-2" dir="auto">
          <Button type="button" size="sm" className="min-w-16" onClick={() => onFollow?.(follow, true)}>{follow.yes}</Button>
          <Button type="button" size="sm" variant="outline" className="min-w-16" onClick={() => onFollow?.(follow, false)}>{follow.no}</Button>
        </div>
      )}

      {onContinue && isLastAssistant && !isStreamingAny && (message.status === "stopped" || message.status === "error") && (
        <div className="mt-3 flex items-center gap-3">
          <Button type="button" size="sm" onClick={onContinue}>Continue where it stopped</Button>
          <span className="text-[12px] text-subtle-foreground">What was finished is kept.</span>
        </div>
      )}

      {!isStreaming && (message.content || message.status === "error") && (
        <div className="mt-2.5 flex items-center gap-1 text-[11px] text-subtle-foreground opacity-80 transition-opacity group-hover:opacity-100">
          {message.content && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-surface-muted hover:text-foreground cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
          {isLastAssistant && !isStreamingAny && (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-surface-muted hover:text-foreground cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Retry</span>
            </button>
          )}
          {message.status === "stopped" && (
            <span className="ml-1 text-warning">Stopped</span>
          )}
          {message.meta?.took && (
            <span className="ml-1 tabular-nums" title={`Time: ${message.meta.took}`}>
              {message.meta.took.split(":")[0]}
            </span>
          )}
          {message.meta?.used && (
            <span className="ml-1 tabular-nums" title={tokensTitle(message.meta.used)}>
              {thousands(message.meta.used.read + message.meta.used.wrote)} tokens
            </span>
          )}
        </div>
      )}
    </motion.div>
  );
}
