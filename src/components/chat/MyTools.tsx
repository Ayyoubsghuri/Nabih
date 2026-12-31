import { useEffect, useRef, useState } from "react";
import { FolderOpen, Plug, Plus, X } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Switch } from "@/src/components/ui/switch";

interface Mine { name: string; title: string; about: string; file: string; on: boolean; allowed: boolean; needs: string[] }
interface State { folder: string; tools: Mine[]; services: Array<{ name: string; what: string }>; skills: Array<{ name: string; about: string }> }
const field = "w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground placeholder:text-subtle-foreground focus:border-accent focus:outline-none";

/** The user's own tools: scripts of their folder, tools they connected, saved ways of working. They stay on this computer. */
export function MyTools({ open }: { open: boolean }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<{ name: string; what: string; key: string } | null>(null);
  const [sure, setSure] = useState("");
  const pick = useRef<HTMLInputElement>(null);

  const load = () => fetch("/api/my-tools").then((r) => r.json()).then(setState).catch(() => {});
  const send = async (body: object) => {
    setError("");
    try {
      const r = await fetch("/api/my-tools", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setState(d);
      return true;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "It did not work");
      return false;
    }
  };
  useEffect(() => {
    if (!open) return;
    setSure("");
    void load();
    // Files put in the folder meanwhile are there when the user comes back.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [open]);
  if (!state) return null;

  const take = (id: string, body: object) => (sure === id ? (setSure(""), void send(body)) : setSure(id));
  const remove = (id: string, label: string, body: object) => (
    <Button variant="ghost" size="sm" aria-label={`Remove ${label}`} onClick={() => take(id, body)}>{sure === id ? "Remove it?" : <X className="h-3.5 w-3.5" />}</Button>
  );
  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-display text-xs font-semibold text-foreground">My tools · أدواتي</h3>
        <p className="text-[11px] text-subtle-foreground">Your own Python scripts and connected tools. They stay on this computer. Nabih asks you before it runs a script for the first time.</p>
      </div>
      {state.tools.map((t) => (
        <div key={t.file} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p dir="auto" className="text-xs font-medium text-foreground">{t.title}</p>
            <p dir="auto" className="line-clamp-2 text-[11px] text-subtle-foreground">{t.about || "It does not say what it does: write it in the first line of the file, so that Nabih knows when to use it"}</p>
          </div>
          <Switch aria-label={t.title} checked={t.on} onCheckedChange={(on) => void send({ action: "switch", name: t.file, on })} />
        </div>
      ))}
      {state.services.map((s) => (
        <div key={s.name} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-foreground">{s.name}</p>
            <p className="truncate text-[11px] text-subtle-foreground">Connected · {s.what}</p>
          </div>
          {remove(`s:${s.name}`, s.name, { action: "disconnect", name: s.name })}
        </div>
      ))}
      {state.skills.map((s) => (
        <div key={s.name} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p dir="auto" className="text-xs font-medium text-foreground">{s.name}</p>
            <p dir="auto" className="line-clamp-2 text-[11px] text-subtle-foreground">Skill · {s.about}</p>
          </div>
          {remove(`k:${s.name}`, s.name, { action: "forget_skill", name: s.name })}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => pick.current?.click()}><Plus className="h-3.5 w-3.5" />Add a script</Button>
        <Button variant="outline" size="sm" onClick={() => void send({ action: "open" })}><FolderOpen className="h-3.5 w-3.5" />Open folder</Button>
        <Button variant="outline" size="sm" onClick={() => setForm(form ? null : { name: "", what: "", key: "" })}><Plug className="h-3.5 w-3.5" />Connect (MCP)</Button>
      </div>
      <input ref={pick} type="file" accept=".py" multiple className="hidden" aria-label="Python scripts" onChange={async (e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        for (const f of files) if (!(await send({ action: "add", name: f.name, code: await f.text() }))) break;
      }} />
      {form && (
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await send({ action: "connect", ...form })) setForm(null); }}>
          <input className={field} aria-label="Name" placeholder="Name, e.g. my-notes" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={field} aria-label="Command or address" placeholder="npx -y the-tool, or https://…/mcp" value={form.what} onChange={(e) => setForm({ ...form, what: e.target.value })} />
          <input className={field} type="password" autoComplete="off" aria-label="Key" placeholder="Key, if it needs one (for a command: NAME=key)" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} />
          <Button size="sm" type="submit" disabled={!form.what.trim()}>Connect</Button>
        </form>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </section>
  );
}
