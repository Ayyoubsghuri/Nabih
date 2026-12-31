import { useEffect, useState } from "react";
import { Button } from "@/src/components/ui/button";

interface State { ollama: boolean; here: boolean; busy: boolean; percent: number; error: string }

/** The small model that finds passages by what they mean, installed only when wanted. */
export function MeaningSetting({ open }: { open: boolean }) {
  const [s, setS] = useState<State | null>(null);
  const ask = (action?: string) => fetch("/api/meaning", action ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) } : undefined).then((r) => r.json()).then(setS).catch(() => {});
  useEffect(() => { if (open) void ask(); }, [open]);
  useEffect(() => {
    if (!open || !s?.busy) return;
    const t = setTimeout(() => void ask(), 1500);
    return () => clearTimeout(t);
  }, [open, s]);
  if (!s) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">Find by meaning in my files</p>
        <p className="text-[11px] text-subtle-foreground tabular-nums">
          {s.busy ? `Downloading the small model: ${s.percent}%` : s.here ? "On: when your words are not written in a file, Nabih looks for passages that say the same thing" : s.ollama ? "Off. A small model (about 640 MB) finds passages that say the same thing in other words. It works on the processor and stays on this computer" : "Needs Ollama, which is not running"}
        </p>
        {s.error && <p role="alert" className="text-[11px] text-destructive">{s.error}</p>}
      </div>
      {s.ollama && <Button variant="outline" size="sm" onClick={() => void ask(s.busy || s.here ? "remove" : "install")}>{s.busy ? "Stop" : s.here ? "Remove" : "Install"}</Button>}
    </div>
  );
}
