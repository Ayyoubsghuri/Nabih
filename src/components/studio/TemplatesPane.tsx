import { useEffect, useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import type { StudioFile } from "@/src/types/chat";
import { cn } from "@/src/lib/utils";

/** A presentation is being made: its design is asked. `choice` is what was clicked, or what the conversation had before. */
export interface DesignPick { id: string; conv: string; choice?: string }
interface Template { id: string; name: string; for: string; dark: boolean }

/** The designs of presentations: one click before the slides are made, or after to draw them again. */
export function TemplatesPane({ pick, deck, conv, onPicked, onDeck }: {
  pick: DesignPick | null;
  /** The presentation that is shown, when there is one. */
  deck: StudioFile | null;
  conv: string;
  onPicked: (choice: string) => void;
  onDeck: (file: StudioFile) => void;
}) {
  const [list, setList] = useState<Template[]>([]), [now, setNow] = useState<{ ours: boolean; theme?: string } | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [shade, setShade] = useState<"all" | "light" | "dark">("all");
  const path = pick ? "" : deck?.web?.path ?? "";
  useEffect(() => {
    let gone = false;
    setNow(null);
    setError("");
    void fetch(`/api/deck-templates${path ? `?path=${encodeURIComponent(path)}` : ""}`)
      .then((r) => r.json())
      .then((r: { templates: Template[]; deck: typeof now }) => { if (!gone) (setList(r.templates), setNow(r.deck)); })
      .catch(() => !gone && setError("The designs could not be loaded."));
    return () => { gone = true; };
  }, [path, deck?.updatedAt]);

  const foreign = !pick && now?.ours === false, selected = pick ? pick.choice : now?.theme, locked = Boolean(busy) || foreign || (!pick && !path);
  const choose = async (id: string) => {
    if (locked || (!pick && id === selected)) return;
    setBusy(id);
    setError("");
    try {
      const res = await fetch("/api/deck-template", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ template: id, pick: pick?.id, path: pick ? undefined : path, conv }) });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error);
      if (r.waiting) onPicked(id);
      else onDeck(r.studio as StudioFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  };
  const nameOf = (id?: string) => (id === "auto" ? "the design Nabih finds best" : list.find((t) => t.id === id)?.name ?? "");

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-foreground">{pick ? "Choose a design for your presentation" : "Design of the presentation"}</h2>
          <p className="mt-0.5 text-xs text-subtle-foreground" role="status">
            {pick
              ? pick.choice ? `The slides will use: ${nameOf(pick.choice)}. You can still click another one.` : "Nabih prepares the content meanwhile, and uses the one you click."
              : foreign ? "This presentation was not made by Nabih: its own design stays."
              : path ? <>Click a design: the slides of <bdi>{deck?.name}</bdi> are drawn again in it, with the same content.</>
              : "Ask for a PowerPoint in the chat, then choose its design here."}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {(["all", "light", "dark"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={shade === s} onClick={() => setShade(s)} className={cn("h-7 cursor-pointer rounded-full border px-3 text-xs font-medium capitalize transition-colors", shade === s ? "border-accent bg-accent-soft text-accent-text" : "border-border bg-surface text-muted-foreground hover:bg-surface-hover")}>
              {s}
            </button>
          ))}
          {pick && (
            <button type="button" disabled={Boolean(busy)} onClick={() => void choose("auto")} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover">
              <Sparkles className="h-3.5 w-3.5 text-accent-text" />
              Let Nabih choose
            </button>
          )}
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3">
        {list.filter((t) => shade === "all" || t.dark === (shade === "dark")).map((t) => {
          const on = selected === t.id;
          return (
            <button key={t.id} type="button" disabled={locked} aria-pressed={on} onClick={() => void choose(t.id)} className={cn("group relative overflow-hidden rounded-xl border bg-surface text-start transition-[border-color,box-shadow]", on ? "border-accent ring-2 ring-accent" : "border-border", locked ? "cursor-default" : "cursor-pointer hover:border-accent hover:shadow-md", (foreign || (busy && busy !== t.id)) && "opacity-60")}>
              <img src={`/api/deck-templates/${t.id}.webp`} alt="" width={960} height={272} loading="lazy" className="block aspect-[960/272] w-full border-b border-border object-cover" />
              <span className="block px-3 py-2">
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
                  {t.name}
                  {busy === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-text" /> : on ? <Check className="h-3.5 w-3.5 text-accent-text" /> : null}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-subtle-foreground">{t.for}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
