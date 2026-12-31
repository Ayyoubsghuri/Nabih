import { useCallback, useEffect, useRef, useState } from "react";
import { Check, FolderOpen, Loader2 } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { cn } from "@/src/lib/utils";

interface GgufState { status: "idle" | "working" | "ready" | "error"; model: string; label: string; step: string; done: number; total: number; error: string; note: string; works: boolean }
interface Found { path: string; name: string; folder: string; size: number; added: boolean }

const gb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
/** Opens the window from anywhere: with a file or an address, it is added at once. */
export const openGguf = (source = "") => window.dispatchEvent(new CustomEvent("nabih:gguf", { detail: source }));

/** Adds a model from a .gguf file of the computer or a page of Hugging Face. */
export function GgufDialog({ onReady }: { onReady: (model: string) => void }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<GgufState | null>(null);
  const [found, setFound] = useState<Found[] | null>(null);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const mine = useRef(false);
  const desktop = window.nabihDesktop;

  const post = useCallback(async (body: Record<string, string>) => {
    setProblem("");
    try {
      const r = await fetch("/api/gguf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setState((await r.json()).state);
    } catch {
      setProblem("Nabih does not answer. Close it and open it again.");
    }
  }, []);
  const add = useCallback((source: string) => {
    if (!source.trim()) return;
    mine.current = true;
    void post({ source });
  }, [post]);

  useEffect(() => {
    const f = (e: Event) => {
      const source = String((e as CustomEvent).detail ?? "");
      setOpen(true);
      setText("");
      setProblem("");
      setFound(null);
      fetch("/api/gguf?find=1").then((r) => r.json()).then((d) => {
        setFound(d.found ?? []);
        // What was finished before is not said again.
        if (!source) setState(d.state.status === "working" ? d.state : null);
      }).catch(() => setFound([]));
      if (source) add(source);
    };
    window.addEventListener("nabih:gguf", f);
    return () => window.removeEventListener("nabih:gguf", f);
  }, [add]);

  // Followed also when the window is closed: the model is chosen as soon as it is ready.
  const working = state?.status === "working";
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => {
      fetch("/api/gguf").then((r) => r.json()).then((d) => {
        setState(d.state);
        if (d.state.status === "ready") setFound((l) => l && l.map((f) => (f.path.endsWith(d.state.label) ? { ...f, added: true } : f)));
        if (d.state.status === "ready" && mine.current) {
          mine.current = false;
          if (d.state.works) onReady(d.state.model);
        }
      }).catch(() => {});
    }, 700);
    return () => clearInterval(t);
  }, [working, onReady]);

  // Only what is left to add: the others are in the model menu.
  const left = found?.filter((f) => !f.added);
  const have = (found?.length ?? 0) - (left?.length ?? 0);
  const pct = state?.total ? Math.min(100, Math.floor((100 * state.done) / state.total)) : 0;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg space-y-4">
        <div className="space-y-1">
          <DialogTitle className="font-display text-base font-semibold">Add a GGUF model</DialogTitle>
          <DialogDescription className="text-[12.5px] text-muted-foreground">A .gguf file of this computer, or its page on Hugging Face.</DialogDescription>
        </div>

        {state && state.status !== "idle" && (
          <div className="rounded-lg border border-border bg-surface-muted/50 p-3 text-[12.5px]" aria-live="polite">
            <p className="truncate font-medium text-foreground" title={state.label}>{state.label || "This model"}</p>
            {working && (
              <>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                  <div className={cn("h-full rounded-full bg-accent transition-[width] duration-500", !state.total && "w-1/3 animate-pulse")} style={state.total ? { width: `${pct}%` } : undefined} />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <p className="text-[11.5px] text-subtle-foreground tabular-nums">{state.step}{state.total > 0 && ` · ${pct}%`}</p>
                  <button type="button" onClick={() => void post({ action: "stop" })} className="text-[11.5px] font-medium text-muted-foreground hover:text-foreground cursor-pointer">Stop</button>
                </div>
                <p className="mt-1 text-[11.5px] text-subtle-foreground">You can close this window: it goes on.</p>
              </>
            )}
            {state.status === "ready" && <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">{state.works && <Check className="h-3.5 w-3.5 shrink-0 text-accent-text" />}{state.works ? "Added and chosen. You can talk with it now." : state.note}</p>}
            {state.status === "ready" && state.works && state.note && <p className="mt-1 text-[11.5px] text-subtle-foreground">{state.note}</p>}
            {state.status === "error" && <p className="mt-0.5 text-danger">{state.error}</p>}
          </div>
        )}
        {problem && <p className="text-[12px] text-danger">{problem}</p>}

        {!working && (
          <>
            <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), add(text))}>
              <input value={text} onChange={(e) => setText(e.target.value)} dir="ltr" aria-label="File or address of the model" placeholder="huggingface.co/… or C:\…\model.gguf"
                className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-[12.5px] text-foreground outline-none placeholder:text-subtle-foreground focus-visible:ring-2 focus-visible:ring-ring" />
              <Button type="submit" disabled={!text.trim()}>Add</Button>
            </form>
            {desktop?.pathOf && (
              <>
                <Button variant="outline" className="w-full" onClick={() => picker.current?.click()}><FolderOpen className="h-4 w-4" />Choose a file</Button>
                <input ref={picker} type="file" accept=".gguf" hidden onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) add(desktop.pathOf!(f));
                  e.target.value = "";
                }} />
              </>
            )}
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-foreground">Found on this computer</p>
              {!found && <p className="flex items-center gap-1.5 text-[12px] text-subtle-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Looking for .gguf files…</p>}
              {left && !left.length && !have && <p className="text-[12px] text-subtle-foreground">No .gguf file in Downloads, Documents, Desktop or LM Studio.</p>}
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {left?.map((f) => (
                  <button key={f.path} type="button" title={f.path} onClick={() => add(f.path)} className="flex w-full items-center gap-3 rounded-lg border border-border px-3 py-2 text-left hover:bg-surface-hover/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-foreground">{f.name}</span>
                      <span className="block truncate text-[11px] text-subtle-foreground">{gb(f.size)} · {f.folder}</span>
                    </span>
                    <span className="shrink-0 text-[11.5px] font-medium text-accent-text">Add</span>
                  </button>
                ))}
              </div>
              {have > 0 && <p className={cn("text-[12px] text-subtle-foreground", left?.length && "mt-1.5")}>{have === 1 ? "1 file is already added: its model is" : `${have} files are already added: their models are`} in the model menu.</p>}
            </div>
            <p className="text-[11.5px] text-subtle-foreground">Ollama keeps its own copy: once a model is added, its .gguf file can be deleted.</p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
