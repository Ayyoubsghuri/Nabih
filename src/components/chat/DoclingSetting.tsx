import { useEffect, useState } from "react";
import { Button } from "@/src/components/ui/button";

interface DoclingState { status: "ready" | "installing" | "no" | "off" | "unsupported"; step: string; error: string; best?: boolean }

const DOCLING = {
  url: "/api/docling", title: "Exact PDF reader (Docling)",
  ready: "Installed: titles, tables and pictures are kept, scans are read too",
  no: "Keeps titles, tables and pictures, reads scans. About 0.8 GB, one time",
  off: "Removed: PDF files are read by the quick reader",
}, SCANS = {
  url: "/api/scan", title: "Reader of scans (PaddleOCR-VL 1.8)",
  ready: "Installed: scanned pages and tables are read on this computer and kept on the board",
  no: "Reads scanned pages and tables more exactly. 1.8 GB, installed with the first scan",
  off: "Removed: scans are read by Docling alone",
};
/** The exact reader of PDF files, and the one of scans: installed once, in Nabih's own folder. */
export const DoclingSetting = ({ open }: { open: boolean }) => <><Reader open={open} of={DOCLING} /><OnCard open={open} /><Reader open={open} of={SCANS} /></>;
function Reader({ open, of }: { open: boolean; of: typeof DOCLING }) {
  const [state, setState] = useState<DoclingState | null>(null);
  const [sure, setSure] = useState(false);
  const ask = (action?: "install" | "remove" | "best" | "normal") =>
    fetch(of.url, action ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) } : undefined)
      .then((r) => r.json()).then(setState).catch(() => {});

  useEffect(() => {
    if (!open) return;
    setSure(false);
    void ask();
    const t = setInterval(() => void ask(), 2000);
    return () => clearInterval(t);
  }, [open]);

  if (!state || state.status === "unsupported") return null;
  const text = { ready: of.ready, installing: state.step || "Installing…", no: of.no, off: of.off, unsupported: "" }[state.status];
  return (<>
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">{of.title}</p>
        <p className="text-[11px] text-subtle-foreground tabular-nums">{text}</p>
        {state.error && state.status !== "ready" && <p className="text-[11px] text-danger">{state.error}</p>}
      </div>
      {state.status === "ready" ? (
        <Button variant="outline" size="sm" onClick={() => (sure ? (setSure(false), void ask("remove")) : setSure(true))}>{sure ? "Remove it?" : "Remove"}</Button>
      ) : (
        <Button variant="outline" size="sm" disabled={state.status === "installing"} onClick={() => void ask("install")}>
          {state.status === "installing" ? "Installing" : "Install"}
        </Button>
      )}
    </div>
    {state.best !== undefined && state.status === "ready" && (
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">Best accuracy for scans</p>
          <p className="text-[11px] text-subtle-foreground">{state.best ? "Now on: every page is read fully, each table cell by cell. Slower" : "Now off: each table is read whole. Faster"}</p>
        </div>
        <div role="group" aria-label="Best accuracy for scans" className="flex shrink-0 rounded-lg border border-border p-0.5">
          {[false, true].map((on) => (
            <button key={String(on)} type="button" aria-pressed={state.best === on} onClick={() => void ask(on ? "best" : "normal")}
              className={`h-7 min-w-10 rounded-md px-2.5 text-xs font-medium transition-colors ${state.best === on ? (on ? "bg-green-600 text-white" : "bg-foreground text-background") : "text-subtle-foreground hover:text-foreground"}`}>{on ? "On" : "Off"}</button>
          ))}
        </div>
      </div>
    )}
  </>);
}

interface CardState { card: string; status: "no" | "installing" | "ready" | "bad"; step: string; error: string; last: string }
/** Docling on the graphics card: only shown when there is an NVIDIA card. */
function OnCard({ open }: { open: boolean }) {
  const [state, setState] = useState<CardState | null>(null), [sure, setSure] = useState(false);
  const ask = (action?: "install" | "remove") =>
    fetch("/api/docling/card", action ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) } : undefined).then((r) => r.json()).then(setState).catch(() => {});
  useEffect(() => {
    if (!open) return;
    setSure(false);
    void ask();
    const t = setInterval(() => void ask(), 2000);
    return () => clearInterval(t);
  }, [open]);
  if (!state?.card) return null;
  const on = state.status === "ready", busy = state.status === "installing";
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">Docling on the graphics card</p>
        <p className="text-[11px] text-subtle-foreground tabular-nums">{on ? `Installed: PDF files are read on ${state.card}` : busy ? state.step || "Installing…" : `Reads PDF files faster on ${state.card}. 2.2 GB, one time`}</p>
        {state.last && !busy && <p className="text-[11px] text-subtle-foreground">Last time: {state.last}</p>}
        {state.error && !busy && <p className="text-[11px] text-danger">{state.error}</p>}
      </div>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => (!on ? void ask("install") : sure ? (setSure(false), void ask("remove")) : setSure(true))}>
        {on ? (sure ? "Remove it?" : "Remove") : busy ? "Installing" : state.status === "bad" || state.error ? "Try again" : "Install"}
      </Button>
    </div>
  );
}
