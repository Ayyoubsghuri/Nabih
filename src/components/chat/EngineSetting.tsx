import { useEffect, useState } from "react";
import { Button } from "@/src/components/ui/button";
import { cn } from "@/src/lib/utils";

type Engine = "ollama" | "llama";
interface EngineState { use: Engine; possible: boolean; refused: Array<{ model: string; why: string }>; test: { running: boolean; model: string; step: string; rows: Array<{ engine: Engine; read: number; write: number; error?: string }> }; error?: string }
const NAMES: Record<Engine, string> = { ollama: "Ollama", llama: "llama.cpp" };

/** What runs the models of this computer, and a test of which is quicker here. */
export function EngineSetting({ open, model }: { open: boolean; model?: string }) {
  const [state, setState] = useState<EngineState | null>(null);
  const [busy, setBusy] = useState(false);
  const [free, setFree] = useState<"" | "now" | "done">("");
  const ask = (body?: object) => fetch("/api/engine", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined).then((r) => r.json()).then(setState).catch(() => {});
  useEffect(() => {
    if (open) setFree(""), void ask();
  }, [open]);
  const testing = state?.test.running;
  useEffect(() => {
    if (!open || !testing) return;
    const t = setInterval(() => void ask(), 1500);
    return () => clearInterval(t);
  }, [open, testing]);

  if (!state) return null;
  const choose = (use: Engine) => { setBusy(true); void ask({ use }).finally(() => setBusy(false)); };
  const { rows } = state.test, [a, b] = rows, faster = !testing && a?.write && b?.write ? b.write / a.write : 0;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">Engine for the models of this computer</p>
          <p className="text-[11px] text-subtle-foreground">
            {!state.possible ? "llama.cpp comes with the installed app for Windows. Here Ollama is used." : state.use === "llama" ? "llama.cpp runs the models you have in Ollama. Nothing is downloaded again." : "Ollama runs your models."}
          </p>
        </div>
        <div role="radiogroup" aria-label="Engine" className="flex shrink-0 rounded-lg border border-border p-0.5">
          {(["ollama", "llama"] as const).map((e) => (
            <button key={e} type="button" role="radio" aria-checked={state.use === e} disabled={busy || testing || (e === "llama" && !state.possible)} onClick={() => choose(e)}
              className={cn("rounded-md px-2.5 py-1 text-[11.5px] font-medium cursor-pointer disabled:cursor-default disabled:opacity-50", state.use === e ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground")}>
              {NAMES[e]}
            </button>
          ))}
        </div>
      </div>
      {state.refused.map((r) => <p key={r.model} className="text-[11px] text-subtle-foreground">{r.model} still uses Ollama: {r.why}.</p>)}
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[11px] text-subtle-foreground">
          {free === "done" ? "The model has left the memory. It loads again at your next question." : "The model stays in the memory up to 30 minutes after an answer, 5 when little memory is left. It leaves when you close Nabih."}
        </p>
        <Button variant="outline" size="sm" className="shrink-0" disabled={busy || testing || free === "now"}
          onClick={() => { setFree("now"); void fetch("/api/memory/free", { method: "POST" }).then((r) => setFree(r.ok ? "done" : ""), () => setFree("")); }}>{free === "now" ? "Freeing…" : "Free memory"}</Button>
      </div>
      {state.possible && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-[11px] text-subtle-foreground tabular-nums">
            {testing ? <p>{state.test.step} It can take a few minutes with a big model.</p> : !rows.length ? <p>Not sure? The test gives both the same work with your model.</p> : null}
            {rows.map((r) => <p key={r.engine}><span className="font-medium text-foreground">{NAMES[r.engine]}</span>: {r.error ? r.error : `writes ${r.write} and reads ${r.read} tokens a second`}</p>)}
            {faster > 0 && <p>{faster > 1.1 ? `llama.cpp writes ${faster.toFixed(1)} times as fast here.` : faster < 0.9 ? `Ollama writes ${(1 / faster).toFixed(1)} times as fast here.` : "Both write at about the same speed here."} ({state.test.model})</p>}
            {state.error && <p className="text-danger">{state.error}</p>}
          </div>
          <Button variant="outline" size="sm" disabled={busy || testing} onClick={() => void ask({ test: true, model })}>{testing ? "Testing…" : "Test speed"}</Button>
        </div>
      )}
    </div>
  );
}
