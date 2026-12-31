import { useEffect, useState } from "react";
import { Mail, X } from "lucide-react";
import { Button } from "@/src/components/ui/button";

const field = "w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The mailbox Nabih reads and writes in: an address and an app password, tried before they are kept. */
export function MailSetting({ open }: { open: boolean }) {
  const [list, setList] = useState<string[] | null>(null), [form, setForm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [address, setAddress] = useState(""), [password, setPassword] = useState(""), [imap, setImap] = useState(""), [smtp, setSmtp] = useState(""), [more, setMore] = useState(false);
  const send = async (body?: object) => {
    setError("");
    const r = await fetch("/api/mail", body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null), d = await r?.json().catch(() => null);
    if (!r?.ok) return void setError(d?.error || "It did not work"), false;
    setList(d.addresses);
    return true;
  };
  useEffect(() => { if (open) void send(); else setPassword(""), setForm(false); }, [open]);
  if (!list) return null;
  const add = async () => {
    setBusy(true);
    if (await send({ address, password, imap, smtp })) setForm(false), setAddress(""), setPassword("");
    setBusy(false);
  };
  return (
    <section className="space-y-3">
      <h3 className="font-display text-xs font-semibold text-foreground">Mail · البريد</h3>
      <p className="text-[11px] text-subtle-foreground">Read, search, sort and answer your mail from the chat: "what is new in my mail?". Nabih always asks before it sends or deletes. The password stays on this computer</p>
      {list.map((a) => (
        <div key={a} className="flex items-center gap-2 text-xs text-foreground">
          <Mail className="size-3.5 shrink-0" aria-hidden /> <span className="min-w-0 flex-1 truncate">{a}</span>
          <Button variant="ghost" size="icon" aria-label={`Disconnect ${a}`} title="Disconnect" onClick={() => void send({ action: "remove", address: a })}><X className="size-3.5" /></Button>
        </div>
      ))}
      {!form && <Button variant="outline" size="sm" onClick={() => setForm(true)}>{list.length ? "Connect another mailbox" : "Connect a mailbox"}</Button>}
      {form && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (!busy) void add(); }}>
          <input className={field} type="email" autoFocus required placeholder="name@gmail.com" aria-label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
          <input className={field} type="password" autoComplete="off" required placeholder="App password" aria-label="App password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <p className="text-[11px] text-subtle-foreground">Gmail: turn on 2-step verification, then make an app password at <a className="underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">myaccount.google.com/apppasswords</a> and paste its 16 letters here. It is not your usual password</p>
          {more ? (
            <div className="flex gap-2">
              <input className={field} placeholder="imap.example.com:993" aria-label="IMAP server" value={imap} onChange={(e) => setImap(e.target.value)} />
              <input className={field} placeholder="smtp.example.com:465" aria-label="SMTP server" value={smtp} onChange={(e) => setSmtp(e.target.value)} />
            </div>
          ) : <button type="button" className="text-[11px] text-subtle-foreground underline" onClick={() => setMore(true)}>Mail of a company: give its servers</button>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={busy}>{busy ? "Trying…" : "Connect"}</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => (setForm(false), setPassword(""), setError(""))}>Cancel</Button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="text-[11px] text-destructive">{error}</p>}
    </section>
  );
}
