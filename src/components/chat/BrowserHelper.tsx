import { Check, FolderOpen, Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/src/components/ui/button";

interface State { connected: string[]; folder: string; added: boolean }
/** The helper for Chrome and Edge: what it is for, whether it is there, and how to add it. */
export function BrowserHelper({ open }: { open: boolean }) {
  const [s, setS] = useState<State | null>(null), [how, setHow] = useState(false), [note, setNote] = useState("");
  useEffect(() => {
    if (!open) return;
    const look = () => void fetch("/api/browser-helper").then((r) => r.json()).then(setS).catch(() => {});
    look();
    const t = setInterval(look, 3000);
    return () => clearInterval(t);
  }, [open]);
  if (!s) return null;
  const add = async () => {
    setHow(true); setNote("");
    const r = await fetch("/api/browser-helper", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"add":true}' }).then((x) => x.json()).catch(() => null);
    if (!r?.folder) return setNote(r?.error ?? "The folder could not be made.");
    setS(r);
  };
  const copy = (t: string) => void navigator.clipboard.writeText(t).then(() => setNote("Copied."));
  return (
    <section className="space-y-3">
      <h3 className="font-display text-xs font-semibold text-foreground">Browser helper · مساعد المتصفح</h3>
      <div className="flex items-start gap-2">
        {s.connected.length ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <Globe className="mt-0.5 h-4 w-4 shrink-0 text-subtle-foreground" />}
        <p className="text-[11px] text-subtle-foreground">{s.connected.length ? `Connected: ${s.connected.join(", ")}. Nabih finds things in the whole page, scrolls to them and uses them.` : "A small extension for Chrome and Edge. With it Nabih finds things in the whole page, scrolls to them and uses them. It speaks only with Nabih on this computer."}</p>
      </div>
      {!s.connected.length && <Button size="sm" variant="outline" onClick={() => void add()}><FolderOpen className="h-3.5 w-3.5" />Add it to my browser</Button>}
      {how && !s.connected.length && (
        <ol className="list-decimal space-y-1.5 rounded-xl border border-border p-3 ps-7 text-[11px] text-muted-foreground">
          <li>In the browser, open <button type="button" className="cursor-pointer font-mono text-accent-text" onClick={() => copy("chrome://extensions")}>chrome://extensions</button> (Edge: <button type="button" className="cursor-pointer font-mono text-accent-text" onClick={() => copy("edge://extensions")}>edge://extensions</button>). A click here copies it.</li>
          <li>Turn on “Developer mode”.</li>
          <li>Press “Load unpacked” and choose this folder: <button type="button" dir="ltr" className="cursor-pointer break-all text-start font-mono text-accent-text" onClick={() => copy(s.folder)}>{s.folder}</button></li>
          <li>Here it says “Connected” within half a minute.</li>
        </ol>
      )}
      {note && <p className="text-[11px] text-success">{note}</p>}
    </section>
  );
}
