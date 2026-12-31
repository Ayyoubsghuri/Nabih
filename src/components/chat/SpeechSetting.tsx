import { useEffect, useState } from "react";
import { Button } from "@/src/components/ui/button";

interface SpeechState { engine: boolean; use: "auto" | "cpu"; card: string; total: number; free: number; good: boolean | null; why: string; last: string }

/** The graphics card for transcriptions and the Arabic voice. */
export function SpeechSetting({ open }: { open: boolean }) {
  const [state, setState] = useState<SpeechState | null>(null);
  const [busy, setBusy] = useState(false);
  const ask = (use?: "auto" | "cpu") => {
    setBusy(true);
    return fetch("/api/speech", use ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ use }) } : undefined)
      .then((r) => r.json()).then(setState).catch(() => {}).finally(() => setBusy(false));
  };
  useEffect(() => {
    if (open) void ask();
  }, [open]);

  if (!state?.engine) return null;
  const gb = (n: number) => (n / 1024).toFixed(1), on = state.use === "auto";
  const text = !state.card ? "No graphics card found: the processor is used"
    : !on ? `Off: the processor is used (${state.card} is left to the chat model)`
    : state.good === false ? `${state.card} is not used: ${state.why}`
    : `${state.card}, ${gb(state.free)} of ${gb(state.total)} GB free${state.good === null ? ". Tried once with the next recording" : ""}`;
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">Graphics card for transcriptions and the Arabic voice</p>
        <p className="text-[11px] text-subtle-foreground tabular-nums">{text}</p>
        {state.last && <p className="text-[11px] text-subtle-foreground">Last time: {state.last}</p>}
      </div>
      {state.card && (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void ask(on && state.good !== false ? "cpu" : "auto")}>
          {!on ? "Turn on" : state.good === false ? "Try again" : "Turn off"}
        </Button>
      )}
    </div>
  );
}
