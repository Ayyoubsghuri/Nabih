import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { ReasoningStep } from "@/src/types/chat";
import { cn, formatDuration } from "@/src/lib/utils";
import { useSmoothText } from "@/src/lib/useSmoothText";
import { useStickToBottom } from "@/src/lib/useStickToBottom";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/src/components/ui/collapsible";

interface ReasoningPanelProps {
  steps: ReasoningStep[];
  defaultOpen?: boolean;
  /** The agent is still working on this message: the panel stays open and follows the text. */
  live?: boolean;
}

export function ReasoningPanel({ steps, defaultOpen = false, live = false }: ReasoningPanelProps) {
  // Open while it works, folded when it is done, unless the user opened or closed it.
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? (live || defaultOpen);
  const { boxRef, contentRef } = useStickToBottom();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!live) return;
    const started = Date.now();
    setSeconds(0);
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [live]);

  const isThinking = steps.some((step) => step.status === "thinking");
  const totalDuration = steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0);
  const combinedText = steps
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join("\n\n");
  const shown = useSmoothText(combinedText, live);

  if (steps.length === 0) return null;

  const label = live || isThinking
    ? `${isThinking ? "Thinking" : "Working"}…${seconds > 0 ? ` ${seconds}s` : ""}`
    : totalDuration > 0
      ? `Thought for ${formatDuration(totalDuration)}`
      : `Thought (${steps.length} ${steps.length === 1 ? "step" : "steps"})`;

  return (
    <Collapsible open={open} onOpenChange={setChoice} className="mb-2.5">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group inline-flex items-center gap-1.5 rounded-md py-1 pr-2 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-subtle-foreground transition-colors group-hover:text-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-subtle-foreground transition-colors group-hover:text-foreground" />
          )}
          <span className={cn("tabular-nums", live && "thinking-shimmer")}>{label}</span>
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
              className={cn("mt-1.5 overflow-hidden rounded-xl border border-border bg-surface", live && "thinking-live")}
            >
              <div ref={boxRef} className="relay-scroll max-h-[45vh] overflow-y-auto px-3.5 py-2.5">
              <div ref={contentRef}>
              {combinedText ? (
                <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted-foreground">
                  {shown}
                  {live && <span className="thinking-caret" aria-hidden="true" />}
                </p>
              ) : (
                <p className="text-[12.5px] text-subtle-foreground">
                  {isThinking
                    ? "Evaluating prompt and planning tool calls…"
                    : "Completed internal reasoning pass before responding."}
                </p>
              )}
              </div>
              </div>
            </motion.div>
          </CollapsibleContent>
        )}
      </AnimatePresence>
    </Collapsible>
  );
}
