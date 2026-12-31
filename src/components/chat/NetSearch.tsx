import { useEffect, useState } from "react";
import { Switch } from "@/src/components/ui/switch";

/** The web search made for models: on or off. */
export function NetSearch({ open }: { open: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  const ask = (value?: boolean) =>
    fetch("/api/net-search", value === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: value }) })
      .then((r) => r.json()).then((r) => setOn(Boolean(r.on))).catch(() => {});
  useEffect(() => { if (open) void ask(); }, [open]);
  if (on === null) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-xs font-medium text-foreground">Better web search (Parallel) · بحث أفضل</p>
        <p className="text-[11px] text-subtle-foreground">Free, no key: gives the text of the pages, not only titles. The words searched are sent to parallel.ai. Off: DuckDuckGo and Bing</p>
      </div>
      <Switch checked={on} aria-label="Better web search" onCheckedChange={(v) => void ask(v)} />
    </div>
  );
}
