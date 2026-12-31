import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";
import { Switch } from "@/src/components/ui/switch";

interface Size { n: number; bytes: number }
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

/** Start over: what Nabih remembers is removed. The files, the keys and the engines only when they are ticked. */
export function ClearData({ onBefore }: { onBefore: () => void }) {
  const [open, setOpen] = useState(false);
  const [has, setHas] = useState<{ files: Size; engines: Size; tools: Size } | null>(null);
  const [also, setAlso] = useState({ files: false, tools: false, keys: false, engines: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [left, setLeft] = useState<string[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setAlso({ files: false, tools: false, keys: false, engines: false });
    setError("");
    fetch("/api/clear").then((r) => r.json()).then(setHas).catch(() => setHas(null));
  }, [open]);

  /** The window forgets too, then opens as new. No example conversations: the user asked for an empty Nabih. */
  const fresh = () => {
    for (const k of Object.keys(localStorage)) if (/^nabih/i.test(k)) localStorage.removeItem(k);
    localStorage.setItem("nabih_seeded_v1", "1");
    localStorage.setItem("nabih_studio_files_v1", "[]");
    localStorage.setItem("nabih_cleared", "1");
    location.reload();
  };
  const clear = async () => {
    setBusy(true);
    setError("");
    onBefore();
    try {
      const r = await fetch("/api/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: "clear", ...also }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      if (d.left?.length) setLeft(d.left);
      else fresh();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "It did not work");
    }
    setBusy(false);
  };

  const choices = [
    { id: "files", name: "My files", about: has?.files.n ? `${has.files.n} files, ${size(has.files.bytes)}: what you gave Nabih and what it made. They go to the recycle bin` : "None in Nabih's folder", none: !has?.files.n },
    { id: "tools", name: "My tools and skills", about: has?.tools.n ? `${has.tools.n}: the scripts you added and the ways of working Nabih saved` : "None yet", none: !has?.tools.n },
    { id: "keys", name: "API keys and connections", about: "Claude, ChatGPT, Grok, and the services you connected", none: false },
    { id: "engines", name: "Downloaded engines", about: has?.engines.n ? `${size(has.engines.bytes)}: transcription, voices, PDF reader. They would be downloaded again` : "None downloaded", none: !has?.engines.n },
  ] as const;

  return (
    <section className="space-y-2">
      <h3 className="font-display text-xs font-semibold text-foreground">Start over</h3>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] text-subtle-foreground">Clear what Nabih remembers and begin with an empty one.</p>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Clear data…</Button>
      </div>
      <Dialog open={open} onOpenChange={(o) => !busy && (o || !left ? setOpen(o) : fresh())}>
        <DialogContent className="max-w-md">
          {left ? (
            <>
              <DialogTitle>Cleared, except this</DialogTitle>
              <DialogDescription>These could not be removed. A program may be using them.</DialogDescription>
              <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-xs text-foreground">{left.map((x) => <li key={x} className="break-words">{x}</li>)}</ul>
              <div className="mt-4 flex justify-end"><Button size="sm" onClick={fresh}>Open Nabih</Button></div>
            </>
          ) : (
            <>
              <DialogTitle>Clear Nabih's data?</DialogTitle>
              <DialogDescription>
                All conversations, boards, what Nabih remembers about you, transcripts, saved map layers, scheduled requests, sign-ins of
                its browser, undo of changed files and settings are removed, also for nabih in cmd. This cannot be undone.
              </DialogDescription>
              <div className="mt-3 space-y-3">
                <p className="text-xs font-medium text-foreground">Remove these too? They stay if you leave them off.</p>
                {choices.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-foreground">{c.name}</p>
                      <p className="text-[11px] text-subtle-foreground">{c.about}</p>
                    </div>
                    <Switch aria-label={c.name} disabled={busy || c.none} checked={also[c.id]} onCheckedChange={(v) => setAlso((a) => ({ ...a, [c.id]: v }))} />
                  </div>
                ))}
                <p className="text-[11px] text-subtle-foreground">The models of Ollama are never touched.</p>
              </div>
              {error && <p className="text-xs text-danger">{error}</p>}
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="outline" size="sm" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
                <Button variant="destructive" size="sm" disabled={busy} onClick={() => void clear()}><Trash2 className="h-3.5 w-3.5" />{busy ? "Clearing…" : "Clear"}</Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
