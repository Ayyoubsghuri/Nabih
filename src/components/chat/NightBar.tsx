import { useEffect, useState } from "react";
import { Moon, Square } from "lucide-react";

const clock = (ms: number) => `${Math.floor(ms / 3600_000)}:${String(Math.floor(ms / 60_000) % 60).padStart(2, "0")}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** A long task runs: since when, and how to stop it. */
export function NightBar({ from, hours, onStop }: { from: number; hours: number; onStop: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div className="mb-2 flex items-center gap-2.5 rounded-2xl border border-border bg-surface px-3.5 py-2 text-[12px] text-foreground" role="status">
      <Moon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">Working on its own · <span className="tabular-nums">{clock(now - from)}</span> of {hours} h. Leave Nabih open; the computer stays awake.</span>
      <button type="button" onClick={onStop} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface-muted px-3 font-medium hover:bg-surface-hover cursor-pointer"><Square className="h-2.5 w-2.5 fill-current" />Stop</button>
    </div>
  );
}
