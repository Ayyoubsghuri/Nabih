import { ArrowLeft, ArrowUpRight, Globe, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { OrbSpinner } from "@/src/components/brand/Brand";
import type { BrowserState } from "@/src/desktop";

const BTN = "grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-hover hover:text-foreground disabled:opacity-35";

/**
 * The page the agent is using, live. The page itself is a native view that the desktop app lays exactly over the
 * box below; it is moved away while something of Nabih (a dialog, the transition) is over the box.
 */
export function LiveBrowser({ picture }: { picture: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<BrowserState | null>(null);

  useEffect(() => {
    const api = window.nabihDesktop!.browser!;
    let last = "";
    let frame = 0;
    let n = 0;
    let covered = true;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const el = box.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (n++ % 6 === 0) {
        covered = [0.02, 0.5, 0.98].some((fx) =>
          [0.02, 0.5, 0.98].some((fy) => !el.contains(document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy)))
        );
      }
      const place = covered ? null : { x: r.left, y: r.top, width: r.width, height: r.height };
      const key = JSON.stringify(place);
      if (key !== last) {
        last = key;
        api.place(place);
      }
    };
    const off = api.onState((s) => {
      setState(s);
      last = ""; // a new page view: give it its place again
    });
    api.nav("state");
    tick();
    return () => {
      cancelAnimationFrame(frame);
      off();
      api.place(null);
    };
  }, []);

  const nav = (what: string) => () => window.nabihDesktop?.browser?.nav(what);
  const open = Boolean(state?.open);
  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2">
      {open && (state?.tabs?.length ?? 0) > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
          {state!.tabs!.map((t, i) => (
            <div key={i} className={`flex h-7 min-w-0 max-w-[170px] items-center rounded-md text-[11.5px] ${t.active ? "bg-surface text-foreground" : "text-muted-foreground hover:bg-surface-hover"}`}>
              <button type="button" role="tab" aria-selected={t.active} className="min-w-0 truncate py-1 ps-2.5 pe-1" dir="auto" title={t.title} onClick={nav(`tab:${i}`)}>
                {t.title}
              </button>
              <button type="button" className="grid h-6 w-6 shrink-0 place-items-center rounded hover:text-foreground" onClick={nav(`close:${i}`)} title="Close this tab" aria-label={`Close the tab ${t.title}`}>
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1">
        <button type="button" className={BTN} onClick={nav("back")} disabled={!open || !state?.canGoBack} title="Back" aria-label="Back">
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={BTN} onClick={nav("reload")} disabled={!open} title="Reload" aria-label="Reload">
          <RotateCw className="h-3.5 w-3.5" />
        </button>
        <div className="mx-1 flex h-7 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface px-3 text-[11.5px] text-muted-foreground" title={state?.url}>
          {state?.loading ? <OrbSpinner className="h-3.5 w-3.5 shrink-0" /> : <Globe className="h-3.5 w-3.5 shrink-0 text-accent-text" />}
          <span className="truncate" dir="ltr">
            {open ? state?.url : "Page closed · الصفحة مغلقة"}
          </span>
        </div>
        <button type="button" className={BTN} onClick={nav("outside")} disabled={!open} title="Open in your own browser" aria-label="Open in your own browser">
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
        <button type="button" className={BTN} onClick={nav("close")} disabled={!open} title="Close the page" aria-label="Close the page">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div ref={box} className="relative flex-1 overflow-hidden rounded-xl bg-surface">
        <img src={picture} alt="" className={`block w-full ${open ? "" : "opacity-50"}`} onError={(e) => (e.currentTarget.style.display = "none")} />
      </div>
    </div>
  );
}
