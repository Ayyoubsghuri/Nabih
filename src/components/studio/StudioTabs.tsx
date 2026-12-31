import { useId } from "react";
import { LiquidPill } from "@/src/components/ui/LiquidPill";
import { cn } from "@/src/lib/utils";
import type { Conversation, StudioFile, WorkspaceTab } from "@/src/types/chat";

/** The pages of the right side, in the bar at the top. */
export function StudioTabs({ active, onTab, files, conversation, designs }: { /** None while the files are hidden. */ active: WorkspaceTab | null; onTab: (tab: WorkspaceTab) => void; files: StudioFile[]; conversation: Conversation | null; /** A presentation waits for its design. */ designs: boolean }) {
  const pill = useId();
  const count = (type: StudioFile["type"]) => files.filter((f) => f.type === type).length;
  const sources = new Set<string>();
  let steps = 0;
  for (const m of conversation?.messages ?? []) {
    if (m.role !== "assistant") continue;
    steps += m.toolCalls?.length ?? 0;
    for (const r of m.references ?? []) sources.add(r.url);
  }
  const web = count("web");
  const tabs: { id: WorkspaceTab; label: string; count?: number }[] = [
    { id: "home", label: "Home" },
    { id: "board", label: "Board" },
    { id: "files", label: "Files", count: files.length },
    { id: "spreadsheet", label: "Excel", count: count("spreadsheet") },
    { id: "charts", label: "Charts", count: count("chart") },
    { id: "document", label: "PDF", count: count("document") },
    ...(web ? [{ id: "web" as WorkspaceTab, label: "Preview", count: web }] : []),
    ...(designs || active === "templates" || files.some((f) => f.web?.kind === "pptx") ? [{ id: "templates" as WorkspaceTab, label: "Designs" }] : []),
    { id: "trace", label: "Trace", count: steps + sources.size },
  ];
  return (
    <div className="card-row flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-full">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onTab(tab.id)}
          aria-current={active === tab.id ? "page" : undefined}
          className={cn(
            "relative isolate inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            active === tab.id ? "text-[#0f1011]" : "text-foreground/80 hover:bg-white/10 hover:text-foreground"
          )}
        >
          {active === tab.id && <LiquidPill id={`studio-tabs-${pill}`} className="bg-white" />}
          {tab.label}
          {tab.count ? <span className="text-[11px] tabular-nums opacity-60">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
