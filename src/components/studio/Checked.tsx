/** Tables with the words that look wrong in yellow: a click says what each could be. Nothing changes until the user chooses. */
import type React from "react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, SpellCheck, SquareCheck } from "lucide-react";
import { cn } from "@/src/lib/utils";

export interface Suspect { word: string; to: string[]; cells: Array<[number, number]>; /** How many cells have the word, when only some of them are meant. */ of?: number; /** The whole cell does not fit its column: in English, in Arabic. There may be no suggestion. */ why?: [string, string] }
export interface Twice { row: string; now: string; other: string }
export const sayOf = (s: Suspect) => [s.why?.[0], s.to.length ? `${s.word} → ${s.to.join(" / ")}` : ""].filter(Boolean).join(": ");
const AR = /[\u0600-\u06ff]/, LETTER = "[\\u0621-\\u063a\\u0640-\\u0652\\u0670]";
/** The word (or the few words) of a suspect, whole: only Arabic letters and spaces. */
const whole = (words: string[]) => new RegExp(`(?<!${LETTER})(?:${[...words].sort((a, b) => b.length - a.length).join("|")})(?!${LETTER})`, "g");
/** Is the table read from the right? By most of its words, not by its first letter. */
export const fromRight = (rows: unknown[][]) => {
  const w = rows.slice(0, 40).flat().map(String).filter((x) => /\p{L}/u.test(x));
  return w.filter((x) => AR.test(x)).length * 2 > w.length;
};
const swap = (s: string, word: string, to: string) => s.replace(whole([word]), () => to);

/** The words to check of a table (its first row = the names of the columns). */
export function useSuspects(rows: unknown[][], keep: string[] = [], twice?: Twice[]): Suspect[] {
  const [items, setItems] = useState<Suspect[]>([]), body = twice || AR.test(rows.slice(0, 200).flat().join(" ")) ? JSON.stringify({ rows, keep, twice }) : "";
  useEffect(() => {
    if (!body) return setItems([]);
    const stop = new AbortController(), t = setTimeout(() => {
      fetch("/api/spelling", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: stop.signal }).then((r) => r.json()).then((r) => setItems(r.items ?? []), () => {});
    }, 250);
    return () => (clearTimeout(t), stop.abort());
  }, [body]);
  return items;
}
export interface Fix { rows: string[][]; keep: string[] }
/** What the user chose, on the rows as they are. */
export function fixes(rows: string[][], keep: string[], change: (f: Fix) => void) {
  const at = (cells: Array<[number, number]>, s: Suspect, to: string) => { const on = new Set(cells.map(([r, c]) => `${r}:${c}`)); return rows.map((r, i) => r.map((x, c) => (on.has(`${i}:${c}`) ? (s.why ? to : swap(x, s.word, to)) : x))); };
  return {
    correct: (s: Suspect, to: string, cell?: [number, number]) => change({ rows: at(cell ? [cell] : s.cells, s, to), keep }),
    leave: (s: Suspect, cell?: [number, number]) => change({ rows, keep: [...keep, s.why || (cell && s.cells.length > 1) ? `${s.word}@${(cell ?? s.cells[0]).join(":")}` : s.word] }),
    all: (list: Suspect[]) => change({ rows: rows.map((r, i) => r.map((x, c) => list.filter((s) => s.cells.some(([a, b]) => a === i && b === c)).reduce((v, s) => (!s.to.length ? v : s.why ? s.to[0] : swap(v, s.word, s.to[0])), x))), keep }),
    none: (list: Suspect[]) => change({ rows, keep: [...keep, ...list.flatMap((s) => { const all = s.of ?? s.cells.length; return s.why || s.cells.length < all ? s.cells.map(([r, c]) => `${s.word}@${r}:${c}`) : [s.word]; })] }),
  };
}
type Fixes = ReturnType<typeof fixes>;

/** The yellow cells the user selects, to keep or correct them together. */
export function usePicked(list: Suspect[]) {
  const [on, setOn] = useState(false), [cells, setCells] = useState<Set<string>>(new Set());
  const all = [...new Set(list.flatMap((s) => s.cells.map(([r, c]) => `${r}:${c}`)))], mine = all.filter((k) => cells.has(k));
  const has = (r: number, c: number) => on && cells.has(`${r}:${c}`) && all.includes(`${r}:${c}`);
  return {
    on, has, count: mine.length, total: all.length,
    start: () => (setCells(new Set()), setOn(true)),
    stop: () => (setCells(new Set()), setOn(false)),
    toggle: (r: number, c: number) => setCells((was) => { const k = `${r}:${c}`, next = new Set(was); if (!next.delete(k)) next.add(k); return next; }),
    every: () => setCells(new Set(mine.length === all.length ? [] : all)),
    /** The suspects, with only the selected cells of each. */
    list: list.map((s) => ({ ...s, of: s.cells.length, cells: s.cells.filter(([r, c]) => has(r, c)) })).filter((s) => s.cells.length),
  };
}
type Picked = ReturnType<typeof usePicked>;

export function CheckBar({ list, fix, picked, className }: { list: Suspect[]; fix: Fixes; picked: Picked; className?: string }) {
  const next = useRef(0), sure = list.filter((s) => s.to.length).length;
  if (!list.length) return null;
  /** The yellow word may be far to the side or below: it is brought into view, with its choices. */
  const show = (e: React.MouseEvent<HTMLButtonElement>) => {
    const all = [...(e.currentTarget.closest("[data-checked]")?.querySelectorAll<HTMLElement>("[data-doubt]") ?? [])], el = all[next.current++ % (all.length || 1)];
    el?.scrollIntoView({ block: "center", inline: "center" });
    if (el) window.setTimeout(() => el.click(), 60);
  };
  const plain = "cursor-pointer rounded-md border border-border px-2 py-0.5 hover:bg-surface-hover disabled:cursor-default disabled:opacity-40", dark = "cursor-pointer rounded-md bg-foreground px-2 py-0.5 font-medium text-background hover:opacity-90 disabled:cursor-default disabled:opacity-40";
  if (picked.on) return (
    <div dir="ltr" className={cn("flex flex-wrap items-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft/40 px-2 py-1 text-[11.5px] text-foreground", className)} onPointerDown={(e) => e.stopPropagation()}>
      <SquareCheck className="h-3.5 w-3.5 text-accent" />
      <span role="status" className="flex-1">{picked.count ? `${picked.count} of ${picked.total} selected` : "Click the yellow cells to select them"}</span>
      <button type="button" onClick={picked.every} className={plain}>{picked.count === picked.total ? "Select none" : "Select all"}</button>
      <button type="button" disabled={!picked.count} onClick={() => (fix.none(picked.list), picked.stop())} className={dark}>Keep selected as is</button>
      <button type="button" disabled={!picked.list.some((s) => s.to.length)} onClick={() => (fix.all(picked.list), picked.stop())} className={plain}>Correct selected</button>
      <button type="button" onClick={picked.stop} className={plain}>Cancel</button>
    </div>
  );
  return (
    <div dir="ltr" className={cn("flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/40 bg-warning/10 px-2 py-1 text-[11.5px] text-foreground", className)} onPointerDown={(e) => e.stopPropagation()}>
      <SpellCheck className="h-3.5 w-3.5 text-warning" />
      <span className="flex-1">{list.length} {list.some((s) => s.why) ? "cell" : "word"}{list.length > 1 ? "s" : ""} to check: click the yellow ones</span>
      <button type="button" onClick={show} className={plain}>Show {list.length > 1 ? "next" : "it"}</button>
      {picked.total > 1 && <button type="button" onClick={picked.start} className={plain}>Select</button>}
      {list.some((s) => s.to.length) && <button type="button" title={sure < list.length ? "Those without a suggestion stay yellow" : undefined} onClick={() => fix.all(list)} className={dark}>Correct {sure < list.length ? `the ${sure} with a suggestion` : list.length > 1 ? "all" : "it"}</button>}
      <button type="button" onClick={() => fix.none(list)} className={plain}>Keep {list.length > 1 ? "all " : ""}as is</button>
    </div>
  );
}

/** The choices for one yellow word, over everything else (the board is zoomed). */
export function Choices({ s, cell, box, fix, onDone }: { s: Suspect; cell: [number, number]; box: DOMRect; fix: Fixes; onDone: () => void }) {
  const [every, setEvery] = useState(true), [typed, setTyped] = useState(""), ref = useRef<HTMLDivElement>(null), one = every ? undefined : cell;
  useEffect(() => {
    const away = (e: Event) => { if (!(e instanceof KeyboardEvent ? e.key !== "Escape" : ref.current?.contains(e.target as Node))) onDone(); };
    document.addEventListener("pointerdown", away, true), document.addEventListener("keydown", away, true), document.addEventListener("wheel", away, true);
    return () => { document.removeEventListener("pointerdown", away, true), document.removeEventListener("keydown", away, true), document.removeEventListener("wheel", away, true); };
  }, [onDone]);
  const item = "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start text-[13px] hover:bg-surface-hover";
  return createPortal(
    <div ref={ref} role="dialog" aria-label={`Check ${s.word}`} className="fixed z-[200] w-60 rounded-xl border border-border-strong bg-surface p-1.5 text-foreground shadow-xl" style={{ left: Math.max(8, Math.min(window.innerWidth - 250, box.left)), top: box.bottom + 230 > window.innerHeight ? Math.max(8, box.top - 230) : box.bottom + 5 }}>
      <p className="px-2 pb-1 text-[11px] text-subtle-foreground">Written: <bdi className="font-semibold text-foreground">{s.word}</bdi></p>
      {s.why && <p className="px-2 pb-1 text-[12px] text-warning">{s.why[0]}</p>}
      {s.to.map((t) => <button key={t} type="button" className={item} onClick={() => (fix.correct(s, t, one), onDone())}><Check className="h-3.5 w-3.5 text-success" /><bdi className="font-semibold">{t}</bdi></button>)}
      {s.why && <form className="flex items-center gap-1 px-1 py-1" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) fix.correct(s, typed.trim(), one), onDone(); }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} dir="auto" aria-label="What the paper says" placeholder="What the paper says" className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-[12.5px] outline-none focus:border-accent" />
        <button type="submit" disabled={!typed.trim()} className="cursor-pointer rounded-md bg-foreground px-2 py-1 text-[12px] text-background disabled:cursor-default disabled:opacity-40">OK</button>
      </form>}
      <button type="button" className={cn(item, "text-muted-foreground")} onClick={() => (fix.leave(s, one), onDone())}><span className="w-3.5" />Keep it as it is</button>
      {s.cells.length > 1 && <label className="mt-1 flex cursor-pointer items-center gap-2 border-t border-border px-2 pb-0.5 pt-1.5 text-[11.5px] text-muted-foreground"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} />in all its {s.cells.length} cells</label>}
    </div>, document.body);
}

/** The text of a cell, its doubtful words in yellow. */
export function CellText({ text, row, col, list, picked, onPick }: { text: string; row: number; col: number; list: Suspect[]; picked?: Picked; onPick: (s: Suspect, cell: [number, number], box: DOMRect) => void }) {
  const mine = list.filter((s) => s.cells.some(([r, c]) => r === row && c === col));
  if (!mine.length) return <>{text}</>;
  const all = mine.find((x) => x.why);
  if (all) return <button type="button" data-doubt="" aria-pressed={picked?.on ? picked.has(row, col) : undefined} title={sayOf(all)} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), picked?.on ? picked.toggle(row, col) : onPick(all, [row, col], e.currentTarget.getBoundingClientRect()))} className={cn("cursor-pointer rounded-sm px-0.5", picked?.has(row, col) ? "bg-accent text-white" : "bg-yellow-300/60 underline decoration-warning decoration-wavy underline-offset-2 hover:bg-yellow-300")}>{text}</button>;
  const out: ReactNode[] = [];
  let end = 0;
  for (const m of text.matchAll(whole(mine.map((x) => x.word)))) {
    const s = mine.find((x) => x.word === m[0]);
    if (!s) continue;
    out.push(text.slice(end, m.index), <button key={m.index} type="button" data-doubt="" aria-pressed={picked?.on ? picked.has(row, col) : undefined} title={`${s.word} → ${s.to.join(" / ")}`} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), picked?.on ? picked.toggle(row, col) : onPick(s, [row, col], e.currentTarget.getBoundingClientRect()))} className={cn("cursor-pointer rounded-sm px-0.5", picked?.has(row, col) ? "bg-accent text-white" : "bg-yellow-300/60 underline decoration-warning decoration-wavy underline-offset-2 hover:bg-yellow-300")}>{m[0]}</button>);
    end = m.index! + m[0].length;
  }
  return <>{out}{text.slice(end)}</>;
}

const NUMBER = /^[\d\s.,/%:+-]+$/;
export function Table({ rows, list = [], picked, onPick, small }: { rows: string[][]; list?: Suspect[]; picked?: Picked; onPick?: (s: Suspect, cell: [number, number], box: DOMRect) => void; small?: boolean }) {
  const pick = onPick ?? (() => {}), pad = small ? "px-1 py-0.5" : "px-2 py-1.5";
  return (
    <table dir={fromRight(rows) ? "rtl" : "ltr"} className={cn("w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-border-strong leading-snug", small ? "table-fixed text-[10.5px]" : "text-[12px]")}>
      <thead><tr>{rows[0].map((x, c) => <th key={c} dir="auto" className={cn(pad, "sticky top-0 border-b border-e border-border-strong bg-surface-muted text-center align-middle font-semibold text-foreground last:border-e-0", small && "truncate")}><CellText text={x} row={0} col={c} list={list} picked={picked} onPick={pick} /></th>)}</tr></thead>
      <tbody>{rows.slice(1).map((r, i) => <tr key={i} className="odd:bg-surface even:bg-surface-muted/40">{rows[0].map((_, c) => { const x = r[c] ?? ""; return <td key={c} dir="auto" className={cn(pad, "border-b border-e border-border align-middle text-foreground last:border-e-0", small && "truncate", NUMBER.test(x) ? "text-center tabular-nums" : "text-start")}><CellText text={x} row={i + 1} col={c} list={list} picked={picked} onPick={pick} /></td>; })}</tr>)}</tbody>
    </table>
  );
}

const cells = (l: string) => l.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const isRule = (r: string[]) => r.every((c) => /^:?-{2,}:?$/.test(c));
/** A card that holds one table: what is above it, its rows, what is below. */
export function tableCard(text: string): { above: string; rows: string[][]; below: string } | null {
  const l = text.split("\n"), a = l.findIndex((x) => x.trim().startsWith("|"));
  if (a < 0 || !l[a + 1]?.trim().startsWith("|") || !isRule(cells(l[a + 1]))) return null;
  let z = a;
  while (z < l.length && l[z].trim().startsWith("|")) z++;
  if (l.slice(z).some((x) => x.trim().startsWith("|"))) return null;
  return { above: l.slice(0, a).join("\n").trim(), rows: l.slice(a, z).filter((_, i) => i !== 1).map(cells), below: l.slice(z).join("\n").trim() };
}
const written = (t: { above: string; rows: string[][]; below: string }) => {
  const line = (r: string[]) => `| ${r.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
  return [t.above, [line(t.rows[0]), `|${" --- |".repeat(t.rows[0].length)}`, ...t.rows.slice(1).map(line)].join("\n"), t.below].filter(Boolean).join("\n\n");
};
export function TableCard({ text, keep = [], twice, prose, onChange }: { text: string; keep?: string[]; twice?: Twice[]; prose: (t: string) => ReactNode; onChange: (p: { text: string; keep: string[] }) => void }) {
  const t = tableCard(text)!, list = useSuspects(t.rows, keep, twice), picked = usePicked(list), [at, setAt] = useState<{ s: Suspect; cell: [number, number]; box: DOMRect } | null>(null);
  const fix = fixes(t.rows, keep, (f) => onChange({ text: written({ ...t, rows: f.rows }), keep: f.keep }));
  return (
    <div className="space-y-1.5" data-checked="">
      {t.above && prose(t.above)}
      <CheckBar list={list} fix={fix} picked={picked} />
      <Table rows={t.rows} list={list} picked={picked} onPick={(s, cell, box) => setAt({ s, cell, box })} />
      {t.below && prose(t.below)}
      {at && <Choices {...at} fix={fix} onDone={() => setAt(null)} />}
    </div>
  );
}
