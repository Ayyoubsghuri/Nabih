import { useEffect, useState } from "react";
import { Check, Smartphone } from "lucide-react";

/** Shown only when a phone is connected. */
export function SendToPhone({ path }: { path: string }) {
  const [on, setOn] = useState(false), [said, setSaid] = useState("");
  useEffect(() => {
    setSaid("");
    void fetch("/api/phone").then((r) => r.json()).then((s) => setOn(Boolean(s.on && s.phones?.length))).catch(() => {});
  }, [path]);
  if (!on) return null;
  const send = async () => {
    const r = await fetch("/api/phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send", path }) }).catch(() => null);
    setSaid(r?.ok ? "Sent" : "Not sent");
    setTimeout(() => setSaid(""), 2500);
  };
  return (
    <button type="button" onClick={() => void send()} className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border px-2.5 text-[11px] text-muted-foreground hover:bg-surface-hover hover:text-foreground">
      {said === "Sent" ? <Check className="h-3 w-3" /> : <Smartphone className="h-3 w-3" />}<span>{said || "Send to phone"}</span>
    </button>
  );
}
