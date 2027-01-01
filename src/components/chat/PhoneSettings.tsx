import { useEffect, useMemo, useState } from "react";
import { Download, QrCode, Smartphone, X } from "lucide-react";
import qrcode from "qrcode-generator";
import { Button } from "@/src/components/ui/button";
import { Switch } from "@/src/components/ui/switch";
import type { Desk } from "@/src/desktop";

interface Phone { id: string; name: string; at: number; seen: number }
interface State {
  on: boolean; app: boolean; pc: string; network: boolean; phones: Phone[]; get: string | null; saved?: string;
  join: { code?: string; ask?: { name: string; number: string }; left: number } | null;
}

function Qr({ text, label }: { text: string; label: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { d, size: n + 8 };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${svg.size} ${svg.size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="mx-auto block w-56 rounded-xl bg-white">
      <path d={svg.d} fill="#000" />
    </svg>
  );
}
function Row({ title, about, on, set, disabled }: { title: string; about: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-xs font-medium text-foreground">{title}</p>
        <p className="text-[11px] text-subtle-foreground">{about}</p>
      </div>
      <Switch checked={on} aria-label={title} disabled={disabled} onCheckedChange={set} />
    </div>
  );
}
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 3 ? "now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString();
};

/** The phone of the user: joined with a code on this screen, and a yes given here. */
export function PhoneSettings({ open }: { open: boolean }) {
  const [state, setState] = useState<State | null>(null), [error, setError] = useState(""), [sure, setSure] = useState(""), [note, setNote] = useState("");
  const load = () => fetch("/api/phone").then((r) => (r.ok ? r.json() : null)).then((s) => s && setState(s)).catch(() => {});
  const send = async (body: object) => {
    setError("");
    const r = await fetch("/api/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return void setError(d?.error || "It did not work");
    setState(d);
    return d as State;
  };
  useEffect(() => {
    if (!open) return;
    setSure("");
    setNote("");
    void load();
  }, [open]);
  const busy = open && Boolean(state?.join || state?.get);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 1000);
    return () => clearInterval(t);
  }, [busy]);
  if (!state) return null;

  const allow = async () => {
    if (!(await send({ action: "allow" }))) return;
    const desk = window.nabihDesktop?.desk;
    setNote(desk && !(await desk.get())?.keep ? "Connected. Your phone reaches Nabih while its window is open. To reach it with the window closed too, switch on “Keep Nabih running when I close it” below." : "Connected.");
  };
  const { join } = state;
  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-display text-xs font-semibold text-foreground">Phone · الهاتف</h3>
        <p className="text-[11px] text-subtle-foreground">See your conversations on your Android phone, be told when a work is done, open the result, and say yes or no when Nabih asks. It stays between your phone and this computer.</p>
      </div>
      <Row title="Let my phone connect" about="On the same Wi-Fi only. Only the phones you accept here get in. If Windows asks whether Nabih may use the network, say yes for private networks" on={state.on} set={(v) => void send({ action: v ? "on" : "off" })} />
      {state.on && (
        <>
          {!state.network && <p className="text-[11px] text-warning">This computer is not on a Wi-Fi or a network now.</p>}
          {join?.ask ? (
            <div className="space-y-2.5 rounded-xl border border-accent bg-accent-soft p-3 text-center">
              <p dir="auto" className="text-xs text-foreground">“{join.ask.name}” wants to connect. Do you see this number on it?</p>
              <p className="font-mono text-3xl font-semibold tracking-[0.2em] text-foreground">{join.ask.number}</p>
              <div className="flex justify-center gap-2">
                <Button size="sm" onClick={() => void allow()}>Yes, let it in</Button>
                <Button size="sm" variant="outline" onClick={() => void send({ action: "deny" })}>No</Button>
              </div>
            </div>
          ) : join?.code ? (
            <div className="space-y-2 rounded-xl border border-border p-3 text-center">
              <Qr text={join.code} label="Code to connect the phone" />
              <p className="text-[11px] text-subtle-foreground">In the Nabih app of the phone: “Scan the code”. {join.left} s left</p>
              <div className="flex justify-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(join.code!).then(() => setNote("Copied. It works once, for two minutes."))}>Copy as text</Button>
                <Button size="sm" variant="ghost" onClick={() => void send({ action: "cancel" })}>Cancel</Button>
              </div>
            </div>
          ) : state.get ? (
            <div className="space-y-2 rounded-xl border border-border p-3 text-center">
              <Qr text={state.get} label="Address of the app" />
              <p className="text-[11px] text-subtle-foreground">1. Scan it with the camera of the phone. 2. Open the file, and let Android install it (it asks because it does not come from the Play Store). 3. Come back here: “Connect a phone”. Do this on your own Wi-Fi; on a shared one, choose “Save the app as a file” and copy it with a cable.</p>
              <p dir="ltr" className="break-all font-mono text-[10.5px] text-muted-foreground">{state.get}</p>
              <Button size="sm" variant="outline" onClick={() => void send({ action: "get_stop" })}>Done</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {state.app && <Button size="sm" variant="outline" onClick={() => void send({ action: "get" })}><Download className="h-3.5 w-3.5" />1. Get the app</Button>}
              <Button size="sm" variant="outline" onClick={() => (setNote(""), void send({ action: "join" }))}><QrCode className="h-3.5 w-3.5" />{state.app ? "2. " : ""}Connect a phone</Button>
              {state.app && <Button size="sm" variant="ghost" onClick={() => void send({ action: "save_app" }).then((s) => s?.saved && setNote(`Saved: ${s.saved}`))}>Save the app as a file</Button>}
            </div>
          )}
          {state.phones.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-accent-text" />
                <div className="min-w-0">
                  <p dir="auto" className="truncate text-xs font-medium text-foreground">{p.name}</p>
                  <p className="text-[11px] text-subtle-foreground">Seen {ago(p.seen)}</p>
                </div>
              </div>
              <Button variant="ghost" size="sm" aria-label={`Remove ${p.name}`} onClick={() => (sure === p.id ? (setSure(""), void send({ action: "forget", id: p.id })) : setSure(p.id))}>{sure === p.id ? "Remove it?" : <X className="h-3.5 w-3.5" />}</Button>
            </div>
          ))}
        </>
      )}
      {note && <p dir="auto" className="break-words text-[11px] text-success">{note}</p>}
      {error && <p className="text-[11px] text-danger">{error}</p>}
    </section>
  );
}

const nice = (key: string) => key.replace("Control", "Ctrl").replace(/\+/g, " + ");
/** What Nabih does outside its window. */
export function DeskSettings({ open }: { open: boolean }) {
  const [d, setD] = useState<Desk | null>(null);
  const api = window.nabihDesktop!.desk!;
  useEffect(() => {
    if (!open) return;
    void api.get().then(setD);
  }, [open]);
  if (!d) return null;
  const set = (patch: Partial<Desk>) => void api.set(patch).then(setD);
  return (
    <section className="space-y-3">
      <h3 className="font-display text-xs font-semibold text-foreground">On this computer · على الحاسوب</h3>
      <Row title="Tell me when it is done" about="A Windows notification when a work ends or waits for you, not while you look at Nabih" on={d.notify} set={(notify) => set({ notify })} />
      <Row title="Quick key" about={d.select ? "Select a text in any program and press the keys: translate it, correct it, sum it up" : "Opens a small Nabih from any program"} on={d.quick} set={(quick) => set({ quick })} />
      {d.quick && (
        <div className="flex flex-wrap gap-1.5">
          {d.keys.map((k) => (
            <button key={k} type="button" aria-pressed={d.key === k} onClick={() => set({ key: k })} className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] ${d.key === k ? "border-accent bg-accent-soft text-accent-text" : "border-border bg-background text-foreground hover:bg-surface-muted"}`}>{nice(k)}</button>
          ))}
        </div>
      )}
      {d.quick && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-foreground">Small window</p>
          <p className="text-[11px] text-subtle-foreground">{{ notch: "One thin line at the top of the screen. When it waits, only its face is there", island: "The same line as a small pill that floats just below the top of the screen", glass: "A window at the edge of the screen. What is behind shows through", black: "A window at the edge of the screen, all black" }[d.style]}</p>
          <div role="group" aria-label="Style of the small window" className="flex flex-wrap gap-1.5">
            {(["notch", "island", "glass", "black"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={d.style === s} onClick={() => set({ style: s })} className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] ${d.style === s ? "border-accent bg-accent-soft text-accent-text" : "border-border bg-background text-foreground hover:bg-surface-muted"}`}>{{ notch: "Notch", island: "Island", glass: "Glass", black: "All black" }[s]}</button>
            ))}
          </div>
        </div>
      )}
      {d.problem && <p className="text-[11px] text-warning">{d.problem}</p>}
      <Row title="Keep Nabih running when I close it" about="It stays near the clock: for the quick key and the phone. To stop it: right click on its icon, Quit" on={d.keep} set={(keep) => set({ keep })} />
    </section>
  );
}
