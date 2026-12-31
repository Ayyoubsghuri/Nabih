import { useEffect, useState } from "react";
import { Check, Download } from "lucide-react";
import type { WorkspaceSettings } from "@/src/types/chat";
import { Button } from "@/src/components/ui/button";

interface Row { name: string; label: string; provider?: string }
interface Adding { status: "idle" | "working" | "ready" | "error"; model: string; label: string; step: string; done: number; total: number; error: string; note: string; works: boolean }

/** The model proposed for Darija: made for it, and small enough for most computers. */
const ATLAS = "huggingface.co/mradermacher/Atlas-Chat-9B-GGUF:Q4_K_M", isAtlas = (name: string) => /atlas-chat-9b/i.test(name);

// The download is followed here and not in the sheet: it goes on, and the model is chosen, also when the sheet is closed.
let adding: Adding | null = null, timer: ReturnType<typeof setInterval> | null = null, choose: ((name: string) => void) | null = null;
const seen = new Set<() => void>();
const tell = (s: Adding | null) => { adding = s; seen.forEach((f) => f()); };
const stopFollowing = () => { if (timer) clearInterval(timer); timer = null; };
function follow() {
  timer ??= setInterval(() => {
    fetch("/api/gguf").then((r) => r.json()).then((d) => {
      const s: Adding = d.state;
      if (!timer) return;
      if (s.status !== "working") stopFollowing();
      if (s.status === "ready" && s.works && isAtlas(s.model)) choose?.(s.model);
      tell(s);
    }).catch(() => {});
  }, 700);
}
async function post(body: Record<string, string>) {
  try {
    const r = await fetch("/api/gguf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const s: Adding = (await r.json()).state;
    if (s.status === "working") follow(); // also after a stop: it takes a moment
    else stopFollowing();
    tell(s);
  } catch {
    tell({ status: "error", model: "", label: "Atlas-Chat-9B", step: "", done: 0, total: 0, note: "", works: false, error: "Nabih does not answer. Close it and open it again." });
  }
}

/** A model for one thing: the Darija of a recording put into standard Arabic, before the notes. */
export function DarijaModel({ open, settings, onUpdateSettings }: { open: boolean; settings: WorkspaceSettings; onUpdateSettings: (patch: Partial<WorkspaceSettings>) => void }) {
  const [models, setModels] = useState<Row[] | null>(null);
  const [, again] = useState(0);
  choose = (name) => onUpdateSettings({ darijaModel: name });
  useEffect(() => {
    const f = () => again((n) => n + 1);
    seen.add(f);
    return () => void seen.delete(f);
  }, []);
  const ready = adding?.status === "ready";
  useEffect(() => {
    if (open) fetch("/api/models").then((r) => r.json()).then((d) => setModels(Array.isArray(d?.models) ? d.models : [])).catch(() => {});
  }, [open, ready]);
  useEffect(() => {
    // The window was opened again in the middle of the download.
    if (open && !timer) fetch("/api/gguf").then((r) => r.json()).then((d) => { if (d.state?.status === "working") (follow(), tell(d.state)); }).catch(() => {});
  }, [open]);
  const now = settings.darijaModel ?? "", online = /^(claude|openai|xai):/.test(now), list = models ?? [];
  const atlas = list.find((m) => isAtlas(m.name)), working = adding?.status === "working", ours = Boolean(adding && isAtlas(adding.label || adding.model));
  const pct = adding?.total ? Math.min(100, Math.floor((100 * adding.done) / adding.total)) : 0;
  return (
    <section className="space-y-2">
      <h3 className="font-display text-xs font-semibold text-foreground">Darija model · نموذج الدارجة</h3>
      <p className="text-[11px] text-subtle-foreground">
        Optional. Puts the Darija of a recording into standard Arabic, once, and it is kept. Your usual model then makes the notes and the documents from it
      </p>
      <select
        aria-label="Darija model"
        value={now}
        onChange={(e) => onUpdateSettings({ darijaModel: e.target.value })}
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground"
      >
        <option value="">None</option>
        {now && !list.some((m) => m.name === now) && <option value={now}>{now}{models ? " (not found)" : ""}</option>}
        {list.map((m) => <option key={m.name} value={m.name}>{m.label}{m.provider ? " (online)" : ""}</option>)}
      </select>
      {online && <p className="text-[11px] text-accent-text">This model is online: the text of your recordings leaves your computer.</p>}

      {working && ours && (
        <div aria-live="polite">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
            <div className={`h-full rounded-full bg-accent transition-[width] duration-500 ${adding!.total ? "" : "w-1/3 animate-pulse"}`} style={adding!.total ? { width: `${pct}%` } : undefined} />
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
            <p className="text-subtle-foreground tabular-nums">{adding!.step}{adding!.total > 0 && ` · ${pct}% of ${(adding!.total / 1e9).toFixed(1)} GB`}</p>
            <button type="button" onClick={() => void post({ action: "stop" })} className="font-medium text-muted-foreground hover:text-foreground cursor-pointer">Stop</button>
          </div>
          <p className="mt-1 text-[11px] text-subtle-foreground">You can close this and go on working: it is chosen when it is ready.</p>
        </div>
      )}
      {working && !ours && <p className="text-[11px] text-subtle-foreground">Another model is being added. Atlas can be installed after it.</p>}
      {!working && models && !atlas && (
        <Button variant="outline" size="sm" className="w-full" onClick={() => void post({ source: ATLAS })}>
          <Download className="h-3.5 w-3.5" /> Install Atlas-Chat 9B (5.8 GB)
        </Button>
      )}
      {!working && atlas && now !== atlas.name && (
        <Button variant="outline" size="sm" className="w-full" onClick={() => onUpdateSettings({ darijaModel: atlas.name })}>
          <Check className="h-3.5 w-3.5" /> Use Atlas-Chat 9B
        </Button>
      )}
      {!working && ours && adding!.status === "error" && <p className="text-[11px] text-danger">{adding!.error}</p>}
      {!working && ours && ready && !adding!.works && <p className="text-[11px] text-danger">{adding!.note}</p>}
    </section>
  );
}
