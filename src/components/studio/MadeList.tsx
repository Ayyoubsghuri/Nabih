import { useState } from "react";
import { ChevronRight, Trash2 } from "lucide-react";
import type { MadeFile } from "@/src/lib/madeFiles";
import { MadeRow } from "./HomePane";

const small = "h-8 shrink-0 rounded-full px-3 text-[12px] font-semibold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/** The files made in the conversations: open, or delete (to the recycle bin, asked once). */
export function MadeList({ made, title, closed, onDelete }: { made: MadeFile[]; title: string; /** Only its name is shown until it is clicked. */ closed?: boolean; onDelete: (paths: string[]) => Promise<string> }) {
  /** What is asked about: a file, or "*" for all. */
  const [open, setOpen] = useState(!closed);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  if (!made.length && !said) return null;
  const go = async (paths: string[]) => {
    setBusy(true);
    setSaid(await onDelete(paths));
    setBusy(false);
    setAsk("");
  };
  const answer = (paths: string[]) => (
    <>
      <button type="button" autoFocus disabled={busy} onClick={() => setAsk("")} className={`${small} bg-background text-foreground hover:bg-surface-hover`}>Keep</button>
      <button type="button" disabled={busy} onClick={() => void go(paths)} className={`${small} bg-danger text-white`}>Delete</button>
    </>
  );
  return (
    <div>
      <div className="flex min-h-8 items-center gap-2">
        <h2 className="min-w-0 flex-1 font-display text-sm font-semibold text-foreground">
          {closed ? (
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-1.5 rounded-md text-muted-foreground hover:text-foreground cursor-pointer">
              <ChevronRight className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`} />{title} ({made.length})
            </button>
          ) : title}
        </h2>
        {!open ? null : ask === "*" ? (
          <><span className="text-[12px] text-muted-foreground">All {made.length} to the recycle bin?</span>{answer(made.map((f) => f.path))}</>
        ) : made.length > 1 && (
          <button type="button" onClick={() => setAsk("*")} className={`${small} text-muted-foreground hover:bg-surface-hover hover:text-danger`}>Delete all</button>
        )}
      </div>
      {said && <p role="alert" className="mt-1 text-[12px] text-danger">{said}</p>}
      <div className="mt-1 grid grid-cols-1 gap-x-2.5 sm:grid-cols-2">
        {(open ? made : []).slice(0, 200).map((f) => ask === f.path ? (
          <div key={f.path} className="mt-2 flex min-w-0 items-center gap-2 rounded-[15px] bg-surface-elevated p-2.5 ps-3.5">
            <span className="min-w-0 flex-1 text-[12px] leading-snug"><bdi className="block truncate font-semibold">{f.name}</bdi><span className="text-muted-foreground">To the recycle bin?</span></span>
            {answer([f.path])}
          </div>
        ) : (
          <div key={f.path} className="mt-2 flex min-w-0 items-center rounded-[15px] bg-surface-elevated">
            <MadeRow file={f} className="mt-0 min-w-0" />
            <button type="button" onClick={() => setAsk(f.path)} aria-label={`Delete ${f.name}`} title="Delete" className="me-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-subtle-foreground hover:bg-surface-hover hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
