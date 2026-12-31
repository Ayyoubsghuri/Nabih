import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { ModelProvider } from "@/src/types/chat";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";

/** Opens the window from anywhere. */
export const openModels = () => window.dispatchEvent(new Event("nabih:models"));
/** Sent when a key was added or removed: the lists of models are read again. */
export const MODELS_CHANGED = "nabih:models-changed";

const LOCAL_TIP = "ollama pull qwen3.6:35b-a3b";
const FIELD = "h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-subtle-foreground focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/20";

/** A suggestion for those who want a model on their own computer: nothing is downloaded by Nabih. */
export function LocalTip() {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard?.writeText(LOCAL_TIP).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }).catch(() => {});
  return (
    <div className="space-y-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
      <p>
        <span className="font-semibold text-foreground">Tip for local use:</span> any model of{" "}
        <a className="text-accent-text hover:underline" href="https://ollama.com/library" target="_blank" rel="noopener noreferrer">Ollama</a>{" "}
        works. A good one for Nabih, if your computer has 24 GB of graphics memory (about 24 GB to download):
      </p>
      <div className="flex items-center gap-1.5 rounded-lg bg-surface-muted py-1 pe-1 ps-2.5">
        <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">{LOCAL_TIP}</code>
        <button type="button" onClick={copy} aria-label="Copy the command" className="rounded-md p-1.5 text-subtle-foreground hover:bg-surface hover:text-foreground cursor-pointer">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
}

function ProviderRow({ p, onModel, onChanged }: { p: ModelProvider; onModel: (model: string) => void; onChanged: () => void }) {
  const [key, setKey] = useState("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  const send = async (body: Record<string, string>) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await fetch("/api/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: p.id, ...body }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "The key was not saved.");
      setKey("");
      if (d.note) setNote({ text: d.note, bad: false });
      if (d.model) onModel(d.model);
      onChanged();
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : String(e), bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">
          {p.name} <span className="font-normal text-subtle-foreground">{p.company}</span>
        </p>
        {p.key ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Check className="h-3 w-3 text-accent-text" />
            {p.key === "env" ? `Key from ${p.variable}` : "Key saved"}
            {p.key === "saved" && (
              <button type="button" disabled={busy} onClick={() => void send({ action: "remove" })} className="ms-1.5 text-danger hover:underline cursor-pointer">
                Remove
              </button>
            )}
          </span>
        ) : (
          <a href={p.keyPage} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[11px] text-accent-text hover:underline">
            Get a key <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      {p.key ? (
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (other.trim()) { onModel(`${p.id}:${other.trim()}`); setNote({ text: `Nabih now uses ${other.trim()}.`, bad: false }); setOther(""); } }}>
          <input value={other} onChange={(e) => setOther(e.target.value)} dir="ltr" spellCheck={false} aria-label={`Name of another ${p.name} model`} placeholder="Another model, by its name (optional)" className={FIELD} />
          <Button type="submit" size="sm" variant="outline" disabled={!/^\S+$/.test(other.trim())}>Use</Button>
        </form>
      ) : (
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void send({ key }); }}>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} dir="ltr" autoComplete="off" spellCheck={false} aria-label={`${p.name} API key`} placeholder={`API key (${p.hint})`} className={FIELD} />
          <Button type="submit" size="sm" disabled={busy || !key.trim()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}</Button>
        </form>
      )}
      {(note || p.error) && <p dir="auto" className={`text-[11px] ${note ? (note.bad ? "text-danger" : "text-muted-foreground") : "text-danger"}`}>{note?.text ?? p.error}</p>}
    </div>
  );
}

/** Claude, ChatGPT and Grok with the user's own API key. */
export function ApiKeys({ onModel }: { onModel: (model: string) => void }) {
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const refresh = useCallback(() => {
    fetch("/api/models").then((r) => r.json()).then((d) => setProviders(Array.isArray(d?.providers) ? d.providers : [])).catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(MODELS_CHANGED, refresh);
    return () => window.removeEventListener(MODELS_CHANGED, refresh);
  }, [refresh]);
  return (
    <div className="space-y-2">
      {providers.map((p) => (
        <ProviderRow key={p.id} p={p} onModel={onModel} onChanged={() => window.dispatchEvent(new Event(MODELS_CHANGED))} />
      ))}
      <p className="text-[11px] leading-relaxed text-subtle-foreground">
        With these models, your messages and the content of the files you ask about are sent to the provider, and it bills your key
        (a ChatGPT Plus, Claude Pro or SuperGrok subscription is not an API key). The key stays on this computer.
      </p>
    </div>
  );
}

export function ModelsDialog({ onModel }: { onModel: (model: string) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const f = () => setOpen(true);
    window.addEventListener("nabih:models", f);
    return () => window.removeEventListener("nabih:models", f);
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="relay-scroll max-h-[88vh] max-w-md space-y-4 overflow-y-auto p-5">
        <div>
          <DialogTitle className="font-display text-sm font-semibold">AI models · نماذج الذكاء الاصطناعي</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">Add the key of a provider, or use a model on this computer. The model is chosen in the menu under the message box.</DialogDescription>
        </div>
        <ApiKeys onModel={onModel} />
        <div className="border-t border-border pt-3.5"><LocalTip /></div>
      </DialogContent>
    </Dialog>
  );
}
