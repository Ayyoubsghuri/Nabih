import { type Twice, Table, TableCard, tableCard } from "./Checked";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp, ArrowUpRight, Check, CircleHelp, Download, FileText, Frame, Globe, Lightbulb, LayoutGrid, Link2, Maximize, MessageSquareQuote, MoreHorizontal, Music, Paperclip, Plus, Quote,
  Redo2, Search, Sparkles, Square, StickyNote, Trash2, TriangleAlert, Undo2, Upload, X, Zap,
} from "lucide-react";
import { cn } from "@/src/lib/utils";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import { fileToPcm16k } from "@/src/lib/audio";
import { chooseBoard, chosenBoard } from "@/src/lib/boards";
import { requestOpenFile } from "@/src/lib/openFile";
import type { WorkspaceSettings } from "@/src/types/chat";

/** A name of any length and language, on one line. */
const line = (t: string) => <span dir="auto" className="block max-w-48 truncate text-[13px]">{t}</span>;

type Kind = "note" | "idea" | "question" | "claim" | "evidence" | "decision" | "answer" | "file" | "web" | "group";
interface Source { n: number; card: string; title: string; file?: string; url?: string; where: string; page?: number; text: string }
interface Card { id: string; kind: Kind; x: number; y: number; w: number; h: number; title?: string; text?: string; path?: string; url?: string; sources?: Source[]; keep?: string[]; twice?: Twice[] }
interface Link { id: string; from: string; to: string; label?: string }
interface Board { id: string; name: string; rev: number; cards: Card[]; links: Link[]; stale?: string[] }
interface Patch { name?: string; cards?: Record<string, Card | null>; links?: Record<string, Link | null> }
interface Preview { kind: "image" | "slide" | "table" | "text" | "video" | "none"; url?: string; html?: string; width?: number; height?: number; columns?: string[]; rows?: string[][]; text?: string; about?: string }

const KIND: Record<Kind, { name: string; icon: typeof StickyNote; ink: string }> = {
  note: { name: "Note", icon: StickyNote, ink: "text-subtle-foreground" },
  idea: { name: "Idea", icon: Lightbulb, ink: "text-warning" },
  question: { name: "Question", icon: CircleHelp, ink: "text-accent-text" },
  claim: { name: "Claim", icon: MessageSquareQuote, ink: "text-danger" },
  evidence: { name: "Evidence", icon: Quote, ink: "text-success" },
  decision: { name: "Decision", icon: Check, ink: "text-success" },
  answer: { name: "Answer", icon: Sparkles, ink: "text-accent-text" },
  file: { name: "File", icon: FileText, ink: "text-subtle-foreground" },
  web: { name: "Web page", icon: Globe, ink: "text-subtle-foreground" },
  group: { name: "Group", icon: Frame, ink: "text-subtle-foreground" },
};
const WRITTEN: Kind[] = ["note", "idea", "question", "claim", "evidence", "decision"];
const RELATIONS = ["supports", "contradicts", "answers", "depends on", "comes from", "leads to"];
/** What can be made of the cards, asked in the language they are written in. */
const MAKE = [
  { name: "Word report", en: "Make a Word report", fr: "Fais un rapport Word", ar: "أنجز تقريرا بصيغة Word" },
  { name: "PowerPoint", en: "Make a PowerPoint", fr: "Fais un PowerPoint", ar: "أنجز عرضا بصيغة PowerPoint" },
  { name: "PDF", en: "Make a PDF report", fr: "Fais un rapport PDF", ar: "أنجز تقريرا بصيغة PDF" },
  { name: "Excel table", en: "Make an Excel file", fr: "Fais un fichier Excel", ar: "أنجز ملف Excel" },
  { name: "Chart", en: "Make a chart", fr: "Fais un graphique", ar: "أنجز مبيانا" },
  { name: "Video", en: "Make a video", fr: "Fais une vidéo", ar: "أنجز فيديو" },
];
const WORDS = {
  en: { from: "from these", files: "Files", web: "Web pages", notes: "Notes" },
  fr: { from: "à partir de ces éléments, en français", files: "Fichiers", web: "Pages web", notes: "Notes" },
  ar: { from: "انطلاقا من العناصر التالية باللغة العربية", files: "الملفات", web: "صفحات الويب", notes: "ملاحظات" },
};
function languageOf(cards: Card[]): "ar" | "fr" | "en" {
  const t = cards.map((c) => { const p = c.path ? known.get(c.path) : undefined; return [c.title, c.text, p?.text, p?.columns?.join(" "), p?.rows?.flat().join(" "), p?.html?.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")].filter(Boolean).join(" "); }).join(" ").slice(0, 20_000);
  const ar = t.match(/[\u0600-\u06ff]/g)?.length ?? 0, la = t.match(/[a-zà-ÿ]/gi)?.length ?? 0;
  if (ar > la * 0.6 && ar > 8) return "ar";
  const fr = t.match(/\b(le|la|les|des|du|une?|est|et|dans|pour|sur|avec|aux?|rapport|commune|eau)\b|[éèêàçù]/gi)?.length ?? 0, en = t.match(/\b(the|of|and|is|are|in|for|with|on|to|report)\b/gi)?.length ?? 0;
  return fr > en ? "fr" : "en";
}

const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, "0")).join("");
const nameOf = (c: Card) => c.title || (c.path ? c.path.split("/").pop()! : c.text?.split("\n")[0].slice(0, 60)) || c.url || KIND[c.kind].name;
const urlOf = (path: string, page?: number) => `/files/${path.split("/").map(encodeURIComponent).join("/")}${page ? `#${/\.pptx$/i.test(path) ? "slide" : "page"}=${page}` : ""}`;
const within = (c: Card, g: Card) => c.id !== g.id && c.x + c.w / 2 > g.x && c.x + c.w / 2 < g.x + g.w && c.y + c.h / 2 > g.y && c.y + c.h / 2 < g.y + g.h;
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error ?? `Nabih did not answer (${r.status})`);
  return d as T;
}
const base64 = (f: Blob) => new Promise<string>((done, fail) => {
  const r = new FileReader();
  r.onload = () => done(String(r.result));
  r.onerror = () => fail(new Error("the file could not be read"));
  r.readAsDataURL(f);
});

/** From the side of one card to the side of the other. */
function wire(a: Card, b: Card): { d: string; x: number; y: number } {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const flat = Math.max(b.x - a.x - a.w, a.x - b.x - b.w) >= 30 || Math.abs(bc.x - ac.x) / (a.w + b.w) >= Math.abs(bc.y - ac.y) / (a.h + b.h);
  const s = flat ? { x: bc.x > ac.x ? a.x + a.w : a.x, y: ac.y } : { x: ac.x, y: bc.y > ac.y ? a.y + a.h : a.y };
  const e = flat ? { x: bc.x > ac.x ? b.x : b.x + b.w, y: bc.y } : { x: bc.x, y: bc.y > ac.y ? b.y : b.y + b.h };
  const m = flat ? [(s.x + e.x) / 2, s.y, (s.x + e.x) / 2, e.y] : [s.x, (s.y + e.y) / 2, e.x, (s.y + e.y) / 2];
  return { d: `M${s.x} ${s.y}C${m[0]} ${m[1]} ${m[2]} ${m[3]} ${e.x} ${e.y}`, x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
}

/** The board as it was left: opening one of its files and coming back loses nothing. */
const before = new Map<string, { board: Board; view: { x: number; y: number; k: number }; history: { back: Patch[]; next: Patch[] } }>();
const known = new Map<string, Preview>();
function FileFace({ card }: { card: Card }) {
  const [p, setP] = useState<Preview | null>(known.get(card.path!) ?? null);
  const [gone, setGone] = useState("");
  useEffect(() => {
    let on = true;
    api<Preview>(`/api/board-preview?path=${encodeURIComponent(card.path!)}`).then((r) => (known.set(card.path!, r), on && setP(r)), (e) => on && setGone(e.message));
    return () => { on = false; };
  }, [card.path]);
  const audio = /\.(mp3|wav|m4a|ogg|webm|flac)$/i.test(card.path!) && !/\.(mp4)$/i.test(card.path!);
  if (gone) return <p className="p-3 text-xs text-danger">{gone}</p>;
  if (card.text) return <div className="relay-prose-compact h-full overflow-hidden whitespace-pre-wrap px-3 pb-2 text-[12px] leading-snug text-muted-foreground" dir="auto">{card.text}</div>;
  if (!p) return <div className="mx-3 mb-3 h-full animate-pulse rounded-md bg-surface-muted/60" />;
  if (p.kind === "image") return <img src={p.url} alt="" draggable={false} className={cn("h-full w-full bg-white object-top", /\.pdf$/i.test(card.path!) ? "object-cover" : "object-contain")} />;
  if (p.kind === "video") return <video src={p.url} muted preload="metadata" className="h-full w-full bg-black object-contain" />;
  if (p.kind === "slide") {
    const k = card.w / p.width!;
    return <iframe title={nameOf(card)} tabIndex={-1} sandbox="" srcDoc={`<body style="margin:0;overflow:hidden;zoom:${k}">${p.html}`} className="pointer-events-none w-full border-0 bg-white" style={{ height: p.height! * k }} />;
  }
  if (p.kind === "table") return (
    <div className="h-full overflow-hidden px-2 pb-2">
      <Table small rows={[p.columns!, ...p.rows!].map((r) => r.map((v) => String(v ?? "")))} />
    </div>
  );
  if (p.kind === "text" && p.text) return <div className="h-full overflow-hidden whitespace-pre-wrap px-3 pb-2 text-[11px] leading-snug text-muted-foreground" dir="auto">{p.text}</div>;
  return <div className="grid h-full place-items-center pb-4 text-subtle-foreground">{audio ? <Music className="h-7 w-7" /> : <FileText className="h-7 w-7" />}</div>;
}

const LINKS: Components = { a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer" className="text-accent-text underline">{children}</a> };
const Prose = ({ text }: { text: string }) => <div dir="auto" className="relay-prose relay-prose-compact text-[13px] leading-relaxed"><ReactMarkdown remarkPlugins={[remarkGfm]} components={LINKS}>{text}</ReactMarkdown></div>;

/** The text of an answer: each number opens the place it comes from. */
function Cited({ text, sources, at, onPick }: { text: string; sources: Source[]; at: number; onPick: (n: number) => void }) {
  const comps: Components = {
    a: ({ href, children }) => {
      const n = /^#s(\d+)$/.exec(href ?? "")?.[1];
      if (!n) return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
      const s = sources.find((x) => x.n === Number(n));
      return <button type="button" onClick={() => onPick(Number(n))} title={s ? `${s.title} · ${s.where}` : undefined} className={cn("mx-0.5 inline-flex h-4 min-w-4 cursor-pointer items-center justify-center rounded px-1 align-[1px] text-[10px] font-semibold tabular-nums no-underline", at === Number(n) ? "bg-accent text-accent-foreground" : "bg-accent-soft text-accent-text hover:bg-accent hover:text-accent-foreground")}>{n}</button>;
    },
  };
  return <div dir="auto" className="relay-prose relay-prose-compact text-[13.5px] leading-relaxed"><ReactMarkdown remarkPlugins={[remarkGfm]} components={comps}>{text.replace(/\[(\d+)\](?!\()/g, "[$1](#s$1)")}</ReactMarkdown></div>;
}

interface Answer { q: string; text: string; sources: Source[]; status: string; error?: string; cards: string[] }

/**
 * The Board: the files, notes, web pages and ideas of a subject on one large surface, joined by links that say how they go together.
 * Questions are answered from the cards, with the page or the line each sentence comes from.
 */
export function BoardPane({ settings, conversation, onMake }: { settings: WorkspaceSettings; /** Each conversation has its board. */ conversation: { id: string; title: string }; onMake: (prompt: string, board: { id: string; cards: string[] }) => void }) {
  const conv = conversation.id, left = before.get(conv);
  const title = useRef(conversation.title);
  title.current = conversation.title;
  const [own, setOwn] = useState("");
  const [list, setList] = useState<Array<{ id: string; name: string; cards: number }>>([]);
  const [board, setBoard] = useState<Board | null>(left?.board ?? null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [view, setView] = useState(left?.view ?? { x: 40, y: 40, k: 1 });
  const [edit, setEdit] = useState<string | null>(null);
  const [menu, setMenu] = useState<"" | "add" | "make" | "more" | "files" | "link">("");
  const [wireTo, setWireTo] = useState<{ from: string; x: number; y: number } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [find, setFind] = useState<{ q: string; hits: Array<{ card: string; where: string; text: string; page?: number }> | null }>({ q: "", hits: null });
  const [files, setFiles] = useState<Array<{ path: string }>>([]);
  const [input, setInput] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [picked, setPicked] = useState(0);
  const [note, setNote] = useState("");
  const [over, setOver] = useState(false);
  const [name, setName] = useState<string | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const live = useRef({ board, view, sel });
  live.current = { board, view, sel };
  const history = useRef<{ back: Patch[]; next: Patch[] }>(left?.history ?? { back: [], next: [] });
  useEffect(() => () => { if (live.current.board) before.set(conv, { board: live.current.board, view: live.current.view, history: history.current }); }, [conv]);
  const [, redraw] = useState(0);
  const named = useRef(false);
  const pending = useRef<{ id: string; patch: Patch } | null>(null);
  const timer = useRef<number>(0);
  const asking = useRef<AbortController | null>(null);
  /** A table was corrected: the Excel files made from it follow. */
  const tables = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const canvasFile = useRef<HTMLInputElement>(null);

  // ---------------------------------------------------------------- saved as it changes
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (!p) return;
    await fetch(`/api/boards/${p.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p.patch), keepalive: JSON.stringify(p.patch).length < 60_000 })
      .then((r) => { if (!r.ok) throw new Error(); if (p.patch.name) void names().catch(() => {}); if (tables.current) (tables.current = false), window.dispatchEvent(new CustomEvent("nabih-board-tables", { detail: { board: p.id } })); }).catch(() => setNote("The last change could not be saved: is Nabih still running?"));
  }, []);
  const write = useCallback((id: string, p: Patch) => {
    const now = pending.current?.id === id ? pending.current.patch : {};
    if (pending.current && pending.current.id !== id) void flush();
    // The board of a new conversation is written with its first card, under the name of the conversation.
    const b = live.current.board, name = now.name ?? (b?.id === id && !b.rev && !named.current && title.current ? title.current : undefined);
    if (name) named.current = true;
    pending.current = { id, patch: { ...(name ? { name } : {}), cards: { ...now.cards, ...p.cards }, links: { ...now.links, ...p.links } } };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 350);
  }, [flush]);
  useEffect(() => {
    const leave = () => void flush();
    window.addEventListener("pagehide", leave);
    return () => (window.removeEventListener("pagehide", leave), leave());
  }, [flush]);

  const put = (b: Board, p: Patch): Board => {
    const cards = new Map(b.cards.map((c) => [c.id, c])), links = new Map(b.links.map((l) => [l.id, l]));
    for (const [k, c] of Object.entries(p.cards ?? {})) if (c) cards.set(k, c); else cards.delete(k);
    for (const [k, l] of Object.entries(p.links ?? {})) if (l) links.set(k, l); else links.delete(k);
    return { ...b, cards: [...cards.values()], links: [...links.values()].filter((l) => cards.has(l.from) && cards.has(l.to)) };
  };
  const reverse = (b: Board, p: Patch): Patch => ({
    cards: Object.fromEntries(Object.keys(p.cards ?? {}).map((k) => [k, b.cards.find((c) => c.id === k) ?? null])),
    links: Object.fromEntries([...Object.keys(p.links ?? {}), ...b.links.filter((l) => p.cards && (p.cards[l.from] === null || p.cards[l.to] === null)).map((l) => l.id)].map((k) => [k, b.links.find((l) => l.id === k) ?? null])),
  });
  /** One change: seen at once, saved, and undone with Ctrl+Z. */
  const change = useCallback((p: Patch, from?: Board) => {
    const b = live.current.board;
    if (!b) return;
    history.current.back.push(reverse(from ?? b, p));
    if (history.current.back.length > 100) history.current.back.shift();
    history.current.next = [];
    const next = put(b, p);
    live.current.board = next;
    setBoard(next);
    write(b.id, p);
    redraw((n) => n + 1);
  }, [write]);
  const step = (dir: "back" | "next") => {
    const b = live.current.board, p = history.current[dir].pop();
    if (!b || !p) return;
    history.current[dir === "back" ? "next" : "back"].push(reverse(b, p));
    const next = put(b, p);
    live.current.board = next;
    setBoard(next);
    write(b.id, p);
    redraw((n) => n + 1);
  };

  // ---------------------------------------------------------------- opening
  const fit = useCallback((cards?: Card[]) => {
    const list = cards ?? live.current.board?.cards ?? [], el = root.current;
    if (!el || !list.length) return setView({ x: 60, y: 60, k: 1 });
    const x = Math.min(...list.map((c) => c.x)), y = Math.min(...list.map((c) => c.y)), w = Math.max(...list.map((c) => c.x + c.w)) - x, h = Math.max(...list.map((c) => c.y + c.h)) - y;
    const W = el.clientWidth, H = el.clientHeight - 110, k = Math.min(1.1, Math.max(0.12, Math.min((W - 60) / w, (H - 40) / h)));
    setView({ k, x: (W - w * k) / 2 - x * k, y: 20 + Math.max(0, (H - h * k) / 2) - y * k });
  }, []);
  const open = useCallback(async (id: string, keep = false) => {
    await flush();
    const b = await api<Board & { own: string }>(`/api/board-of?${new URLSearchParams({ conv, chosen: id, name: title.current })}`);
    setOwn(b.own);
    const before = live.current.board;
    live.current.board = b;
    setBoard(b);
    if (id && id === b.id) chooseBoard(conv, id);
    if (!keep || before?.id !== b.id) {
      history.current = { back: [], next: [] };
      setSel(new Set()), setAnswer(null), setFind({ q: "", hits: null });
      requestAnimationFrame(() => fit(b.cards));
    } else if (b.cards.some((c) => !before.cards.some((x) => x.id === c.id))) {
      // The agent added cards: they are brought into view, and Undo takes them off.
      const fresh = b.cards.filter((c) => !before.cards.some((x) => x.id === c.id)), links = b.links.filter((l) => !before.links.some((x) => x.id === l.id));
      history.current.back.push({ cards: Object.fromEntries(fresh.map((c) => [c.id, null])), links: Object.fromEntries(links.map((l) => [l.id, null])) });
      setSel(new Set(fresh.map((c) => c.id)));
      requestAnimationFrame(() => fit(b.cards));
    }
  }, [conv, fit, flush]);
  const names = useCallback(async () => {
    const r = await api<{ items: Array<{ id: string; name: string; cards: number }> }>("/api/boards");
    setList(r.items);
    return r.items;
  }, []);
  useEffect(() => {
    void (async () => {
      await names();
      await open(chosenBoard(conv) ?? "", true);
    })().catch((e) => setNote(e.message));
    const saved = (e: Event) => { const b = live.current.board; if (b && b.id === (e as CustomEvent<{ board: string }>).detail.board) void open(b.id, true).catch(() => {}); };
    window.addEventListener("nabih-tables", saved);
    const changed = (e: Event) => {
      const { id, conv: of } = (e as CustomEvent<{ id: string; conv: string }>).detail;
      if (of !== conv) return;
      void names().then(() => open(id, true)).catch(() => {});
    };
    window.addEventListener("nabih:board", changed);
    return () => (window.removeEventListener("nabih:board", changed), window.removeEventListener("nabih-tables", saved));
  }, [conv, names, open]);

  // Begun before the first message: it takes the title of the conversation when there is one.
  useEffect(() => {
    if (!conversation.title || !board || board.id !== own || !/^Board( \d+)?$/.test(board.name)) return;
    const to = conversation.title;
    named.current = true;
    setBoard((b) => (b ? { ...b, name: to } : b));
    if (board.cards.length) void flush().then(() => api(`/api/boards/${own}`, { name: to })).then(() => names()).catch(() => {});
  }, [conversation.title, board, own, flush, names]);

  const newBoard = async () => {
    const b = await api<Board>("/api/boards", { name: "Board" });
    await names();
    await open(b.id);
    setName(b.name);
  };
  const rename = async (to: string) => {
    setName(null);
    if (!board || !to.trim() || to.trim() === board.name) return;
    named.current = true;
    await api(`/api/boards/${board.id}`, { name: to.trim() });
    setBoard({ ...board, name: to.trim() });
    void names();
  };

  // ---------------------------------------------------------------- cards
  const point = (x: number, y: number) => {
    const r = root.current!.getBoundingClientRect(), v = live.current.view;
    return { x: Math.round((x - r.left - v.x) / v.k), y: Math.round((y - r.top - v.y) / v.k) };
  };
  /** A free place near the middle of what is on screen. */
  const spot = (w: number, h: number) => {
    const r = root.current!.getBoundingClientRect(), c = point(r.left + r.width / 2, r.top + (r.height - 90) / 2), cards = live.current.board?.cards.filter((x) => x.kind !== "group") ?? [];
    let p = { x: c.x - w / 2, y: c.y - h / 2 };
    for (let i = 0; i < 40 && cards.some((x) => p.x < x.x + x.w + 12 && p.x + w + 12 > x.x && p.y < x.y + x.h + 12 && p.y + h + 12 > x.y); i++) p = { x: c.x - w / 2 + Math.cos(i * 0.9) * (120 + i * 26), y: c.y - h / 2 + Math.sin(i * 0.9) * (90 + i * 20) };
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };
  const add = (c: Partial<Card> & { kind: Kind }, at?: { x: number; y: number }, more: Link[] = []) => {
    const w = c.w ?? 240, h = c.h ?? 110, card = { ...c, id: uid(), w, h, ...(at ?? spot(w, h)) } as Card;
    change({ cards: { [card.id]: card }, links: Object.fromEntries(more.map((l) => [l.id, { ...l, from: l.from || card.id, to: l.to || card.id }])) });
    setSel(new Set([card.id]));
    return card;
  };
  const addNote = (kind: Kind, at?: { x: number; y: number }) => {
    setMenu("");
    const chosen = kind === "group" ? live.current.board!.cards.filter((c) => live.current.sel.has(c.id)) : [];
    if (chosen.length) {
      const x = Math.min(...chosen.map((c) => c.x)) - 24, y = Math.min(...chosen.map((c) => c.y)) - 58;
      return setEdit(add({ kind, title: "Group", w: Math.max(...chosen.map((c) => c.x + c.w)) - x + 24, h: Math.max(...chosen.map((c) => c.y + c.h)) - y + 24 }, { x, y }).id);
    }
    setEdit(add(kind === "group" ? { kind, title: "Group", w: 520, h: 340 } : { kind }, at).id);
  };
  /** Writing is over: the keys (undo, delete, fit) speak to the board again, unless another field was chosen. */
  const written = () => {
    setEdit(null);
    requestAnimationFrame(() => (!document.activeElement || document.activeElement === document.body) && root.current?.focus({ preventScroll: true }));
  };
  const addFiles = async (list: File[], at?: { x: number; y: number }) => {
    let p = at;
    for (const f of list.slice(0, 40)) {
      setNote(`Adding ${f.name}…`);
      try {
        const sound = /^(audio|video)\//.test(f.type);
        const pcm = sound ? await fileToPcm16k(f).catch(() => null) : null;
        if (sound && pcm) setNote(`Writing down what is said in ${f.name}…`);
        const r = await api<{ card: Partial<Card> & { kind: Kind }; note?: string }>("/api/board-file", { name: f.name, data: await base64(f), pcm, board: board?.id });
        const c = add(r.card, p);
        if (p) p = { x: c.x + 36, y: c.y + 36 };
        setNote(r.note ? `${f.name}: ${r.note}` : "");
      } catch (e) {
        return setNote(`${f.name}: ${e instanceof Error ? e.message : e}`);
      }
    }
  };
  const addLink = async (url: string, at?: { x: number; y: number }) => {
    const c = add({ kind: "web", title: url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 80), url, w: 260, h: 120 }, at);
    setNote("Reading the page…");
    try {
      const r = await api<{ card: Partial<Card> }>("/api/board-link", { url, web: settings.browserTools ?? true });
      const now = live.current.board?.cards.find((x) => x.id === c.id);
      if (now) change({ cards: { [c.id]: { ...now, ...r.card } } });
      setNote("");
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
  };
  const remove = () => {
    if (!sel.size || !board) return;
    const links = board.links.filter((l) => sel.has(l.id));
    change({ cards: Object.fromEntries(board.cards.filter((c) => sel.has(c.id)).map((c) => [c.id, null])), links: Object.fromEntries(links.map((l) => [l.id, null])) });
    setSel(new Set());
  };
  const show = (id: string) => {
    const c = live.current.board?.cards.find((x) => x.id === id), el = root.current;
    if (!c || !el) return;
    setSel(new Set([id]));
    const k = Math.max(0.8, live.current.view.k);
    setView({ k, x: el.clientWidth / 2 - (c.x + c.w / 2) * k, y: (el.clientHeight - 110) / 2 - (c.y + c.h / 2) * k });
  };

  // ---------------------------------------------------------------- mouse
  const drag = (e: React.PointerEvent, move: (dx: number, dy: number, ev: PointerEvent) => void, end?: (ev: PointerEvent, moved: boolean) => void) => {
    const x = e.clientX, y = e.clientY;
    let moved = false;
    const go = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 4) return;
      moved = true;
      move((ev.clientX - x) / live.current.view.k, (ev.clientY - y) / live.current.view.k, ev);
    };
    const stop = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", go);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      end?.(ev, moved);
    };
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  const onCard = (e: React.PointerEvent, c: Card) => {
    if (e.button || typing(e.target)) return;
    e.stopPropagation();
    root.current?.focus({ preventScroll: true });
    setMenu("");
    const many = e.shiftKey || e.ctrlKey || e.metaKey, start = live.current.board!;
    const now = many ? new Set(sel.has(c.id) ? [...sel].filter((x) => x !== c.id) : [...sel, c.id]) : sel.has(c.id) ? sel : new Set([c.id]);
    setSel(now);
    const moving = new Set(start.cards.filter((x) => now.has(x.id) || start.cards.some((g) => g.kind === "group" && now.has(g.id) && within(x, g))).map((x) => x.id));
    const at = (dx: number, dy: number) => start.cards.filter((x) => moving.has(x.id)).map((x) => ({ ...x, x: Math.round(x.x + dx), y: Math.round(x.y + dy) }));
    let last: Card[] = [];
    drag(e, (dx, dy) => {
      last = at(dx, dy);
      const m = new Map(last.map((x) => [x.id, x]));
      setBoard((b) => b && { ...b, cards: b.cards.map((x) => m.get(x.id) ?? x) });
    }, (_ev, moved) => {
      if (moved && last.length) change({ cards: Object.fromEntries(last.map((x) => [x.id, x])) }, start);
      else if (!many) setSel(new Set([c.id]));
    });
  };
  const onResize = (e: React.PointerEvent, c: Card) => {
    e.stopPropagation();
    e.preventDefault();
    const start = live.current.board!;
    let last = c;
    drag(e, (dx, dy) => {
      last = { ...c, w: Math.max(120, Math.round(c.w + dx)), h: Math.max(56, Math.round(c.h + dy)) };
      setBoard((b) => b && { ...b, cards: b.cards.map((x) => (x.id === c.id ? last : x)) });
    }, (_ev, moved) => moved && change({ cards: { [c.id]: last } }, start));
  };
  const onWire = (e: React.PointerEvent, c: Card) => {
    e.stopPropagation();
    e.preventDefault();
    drag(e, (_x, _y, ev) => setWireTo({ from: c.id, ...point(ev.clientX, ev.clientY) }), (ev, moved) => {
      setWireTo(null);
      if (!moved) return;
      const p = point(ev.clientX, ev.clientY), cards = live.current.board!.cards;
      const to = [...cards].reverse().find((x) => x.id !== c.id && x.kind !== "group" && p.x >= x.x && p.x <= x.x + x.w && p.y >= x.y && p.y <= x.y + x.h);
      const l: Link = { id: uid(), from: c.id, to: to?.id ?? "" };
      if (to) {
        if (live.current.board!.links.some((x) => x.from === c.id && x.to === to.id)) return;
        change({ links: { [l.id]: l } });
        setSel(new Set([l.id]));
      } else setEdit(add({ kind: "note" }, { x: p.x - 20, y: p.y - 20 }, [l]).id);
    });
  };
  const onGround = (e: React.PointerEvent) => {
    if (e.button > 1 || (e.target as HTMLElement).closest("[data-ui]")) return;
    root.current?.focus({ preventScroll: true });
    setMenu("");
    const v = live.current.view;
    if (e.shiftKey && !e.button) {
      const a = point(e.clientX, e.clientY);
      return drag(e, (_x, _y, ev) => {
        const b = point(ev.clientX, ev.clientY), m = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
        setMarquee(m);
        setSel(new Set(live.current.board!.cards.filter((c) => c.x < m.x + m.w && c.x + c.w > m.x && c.y < m.y + m.h && c.y + c.h > m.y).map((c) => c.id)));
      }, () => setMarquee(null));
    }
    drag(e, (dx, dy) => setView({ ...v, x: v.x + dx * v.k, y: v.y + dy * v.k }), (_ev, moved) => !moved && setSel(new Set()));
  };
  const zoom = (by: number, cx?: number, cy?: number) => setView((v) => {
    const el = root.current!, x = cx ?? el.clientWidth / 2, y = cy ?? el.clientHeight / 2, k = Math.min(2.5, Math.max(0.1, v.k * by));
    return { k, x: x - ((x - v.x) * k) / v.k, y: y - ((y - v.y) * k) / v.k };
  });
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      const box = (e.target as HTMLElement).closest<HTMLElement>("[data-scroll]");
      if (box && box.scrollHeight > box.clientHeight && !e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // The wheel of a mouse zooms; two fingers on a touchpad move the board.
      if (e.ctrlKey || e.metaKey || (!e.deltaX && Math.abs(e.deltaY) >= 80 && !e.shiftKey)) zoom(Math.exp(-Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) / 500)), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // ---------------------------------------------------------------- keyboard and paste
  const onKey = (e: React.KeyboardEvent) => {
    if (typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const act = k === "delete" || k === "backspace" ? remove : mod && k === "z" ? () => step(e.shiftKey ? "next" : "back") : mod && k === "y" ? () => step("next") : mod && k === "a" ? () => setSel(new Set(board?.cards.map((c) => c.id)))
      : mod && k === "d" ? () => {
        const copy = board!.cards.filter((c) => sel.has(c.id)).map((c) => ({ ...c, id: uid(), x: c.x + 28, y: c.y + 28 }));
        if (copy.length) (change({ cards: Object.fromEntries(copy.map((c) => [c.id, c])) }), setSel(new Set(copy.map((c) => c.id))));
      } : k === "escape" ? () => (setSel(new Set()), setMenu("")) : k === "enter" && sel.size === 1 ? () => setEdit([...sel][0]) : !mod && k === "f" ? () => fit() : null;
    if (act) (e.preventDefault(), act());
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (typing(e.target)) return;
    const got = [...e.clipboardData.files], text = e.clipboardData.getData("text/plain").trim();
    if (got.length) return void addFiles(got.map((f, i) => (f.name && f.name !== "image.png" ? f : new File([f], `pasted_${Date.now()}_${i}.png`, { type: f.type }))));
    if (/^https?:\/\/\S+$/i.test(text)) return void addLink(text);
    if (text) add({ kind: "note", text, w: text.length > 420 ? 340 : 240, h: Math.min(460, 60 + Math.ceil(text.length / (text.length > 420 ? 44 : 30)) * 20) });
  };

  // ---------------------------------------------------------------- questions
  const chosen = useMemo(() => board?.cards.filter((c) => sel.has(c.id)) ?? [], [board, sel]);
  const ask = async () => {
    const q = input.trim();
    if (!q || !board || asking.current) return;
    if (/^https?:\/\/\S+$/i.test(q)) return setInput(""), void addLink(q);
    const ctl = (asking.current = new AbortController()), cards = chosen.map((c) => c.id), before = answer?.text && !answer.error ? [{ q: answer.q, a: answer.text }] : [];
    let text = "";
    setInput(""), setPicked(0), setMenu("");
    setAnswer({ q, text: "", sources: [], status: "Reading the board…", cards });
    const now = (p: Partial<Answer>) => { if (asking.current === ctl) setAnswer((a) => a && { ...a, ...p }); };
    try {
      await flush();
      const res = await fetch("/api/board-ask", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({ board: board.id, cards, question: q, before, settings: { model: settings.model || "" } }),
      });
      if (!res.ok || !res.body) throw new Error(`Nabih did not answer (${res.status})`);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let rest = "", ended = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        rest += dec.decode(value, { stream: true });
        const parts = rest.split("\n\n");
        rest = parts.pop() ?? "";
        for (const p of parts) {
          if (!p.startsWith("data: ")) continue;
          const e = JSON.parse(p.slice(6));
          if (e.type === "status") now({ status: e.text });
          else if (e.type === "text") now({ text: (text += e.text).replace(/\s?\[[\d,; ]*\]?(?=\s|[.,;:]|\[|$)/g, ""), status: "" });
          else if (e.type === "done") (now({ text: e.text, sources: e.sources, status: "" }), (ended = true));
          else if (e.type === "error") throw new Error(e.error);
        }
      }
      if (!ended) throw new Error("Nabih stopped before the end: try again");
    } catch (e) {
      if (ctl.signal.aborted) setAnswer((a) => (a?.text ? { ...a, status: "" } : null));
      else now({ status: "", error: e instanceof Error ? e.message : String(e) });
      setInput((v) => v || q);
    } finally {
      if (asking.current === ctl) asking.current = null;
      redraw((n) => n + 1);
    }
  };
  const keepAnswer = () => {
    if (!answer || !board) return;
    const ids = [...new Set(answer.sources.map((s) => s.card))].filter((id) => board.cards.some((c) => c.id === id)), from = board.cards.filter((c) => ids.includes(c.id));
    const h = Math.min(420, 90 + Math.ceil(answer.text.length / 46) * 20);
    const at = from.length ? { x: Math.max(...from.map((c) => c.x + c.w)) + 110, y: Math.round(from.reduce((n, c) => n + c.y, 0) / from.length) } : undefined;
    // To the right, past the cards that are in the way.
    for (let i = 0, hit: Card | undefined; at && i < 200 && (hit = board.cards.find((x) => x.kind !== "group" && at.x < x.x + x.w + 20 && at.x + 360 > x.x && at.y < x.y + x.h + 20 && at.y + h + 20 > x.y)); i++) at.x = hit.x + hit.w + 60;
    const c = add({ kind: "answer", title: answer.q, text: answer.text, sources: answer.sources, w: 340, h }, at, ids.map((id) => ({ id: uid(), from: "", to: id, label: "comes from" })));
    setAnswer(null);
    requestAnimationFrame(() => fit([c, ...from]));
  };
  const openSource = (s: Source) => (s.file ? requestOpenFile(urlOf(s.file, s.page)) : s.url ? window.open(s.url, "_blank") : show(s.card));
  const make = (what: (typeof MAKE)[number]) => {
    if (!board) return;
    setMenu("");
    const all = chosen.length ? [...chosen, ...board.cards.filter((c) => chosen.some((g) => g.kind === "group" && within(c, g)))] : board.cards, cards = [...new Set(all)].filter((c) => c.kind !== "group");
    const files = cards.filter((c) => c.path).map((c) => c.path!), web = cards.filter((c) => c.url).map((c) => c.url!), notes = cards.filter((c) => !c.path && !c.url && (c.title || c.text));
    const lang = languageOf(cards), w = WORDS[lang];
    void flush().then(() => onMake(
      `${what[lang]} ${w.from}.${files.length ? `\n${w.files}: ${files.join(", ")}` : ""}${web.length ? `\n${w.web}: ${web.join(" ")}` : ""}${notes.length ? `\n${w.notes}:\n${notes.map((c) => `- ${lang === "en" ? `${KIND[c.kind].name}: ` : ""}${[c.title, c.text?.replace(/\[\d+\]/g, "")].filter(Boolean).join(" — ").slice(0, 1500)}`).join("\n")}` : ""}`.slice(0, 14_000),
      { id: board.id, cards: cards.map((c) => c.id) },
    ));
  };
  const search = async (q: string) => {
    setFind({ q, hits: null });
    if (!q.trim() || !board) return;
    const r = await api<{ items: Array<{ card: string; where: string; text: string; page?: number }> }>(`/api/boards/${board.id}/find?q=${encodeURIComponent(q)}`).catch(() => ({ items: [] }));
    setFind((f) => (f.q === q ? { q, hits: r.items } : f));
  };

  // What is still missing: a claim that nothing supports, or that something contradicts, a question without an answer.
  const doubts = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of board?.cards ?? []) {
      const by = (r: string) => board!.links.some((l) => (l.to === c.id || l.from === c.id) && l.label === r && (r === "answers" || l.to === c.id));
      if (c.kind === "claim" && by("contradicts")) m.set(c.id, "Contradicted by another card");
      else if (c.kind === "claim" && !by("supports")) m.set(c.id, "No evidence yet");
      else if (c.kind === "question" && !by("answers")) m.set(c.id, "No answer yet");
      if (board!.stale?.includes(c.id)) m.set(c.id, "One of its files changed since");
    }
    return m;
  }, [board]);

  const links = board?.links ?? [], byId = useMemo(() => new Map(board?.cards.map((c) => [c.id, c]) ?? []), [board]);
  const theLink = sel.size === 1 ? links.find((l) => sel.has(l.id)) : undefined;
  const ordered = useMemo(() => [...(board?.cards ?? [])].sort((a, b) => Number(b.kind === "group") - Number(a.kind === "group")), [board]);
  const tool = "grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent";
  const item = "flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-start text-[12.5px] text-foreground hover:bg-surface-hover";
  const pop = "absolute z-30 min-w-44 rounded-xl border border-border-strong bg-surface p-1 shadow-[0_12px_32px_rgba(46,35,18,.18)]";
  const Item = ({ icon: Icon, children, onClick }: { icon: typeof Plus; children: ReactNode; onClick: () => void }) => <button type="button" className={item} onClick={onClick}><Icon className="h-3.5 w-3.5 shrink-0 text-subtle-foreground" /><span className="truncate">{children}</span></button>;
  const src = answer?.sources.find((s) => s.n === picked);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* which board, search, history */}
      <div className="relative z-20 flex h-10 shrink-0 items-center gap-1 border-b border-border px-3" data-ui>
        {name !== null ? (
          <input autoFocus defaultValue={name} onFocus={(e) => e.target.select()} onBlur={(e) => void rename(e.target.value)} onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : e.key === "Escape" && setName(null))} className="h-7 w-44 rounded-md border border-ring bg-surface px-2 text-[13px] outline-none" aria-label="Name of the board" />
        ) : (
          <Select value={board?.id ?? "."} onValueChange={(v) => (v === "+" ? void newBoard() : v !== "." && void open(v).catch((x) => setNote(x.message)))}>
            <SelectTrigger aria-label="Board" className="h-8 max-w-52 rounded-full border-border bg-surface ps-3 pe-2.5 text-[13px] font-semibold text-foreground">
              <span className="min-w-0 truncate" dir="auto"><SelectValue /></span>
            </SelectTrigger>
            <SelectContent align="start" sideOffset={6} className="w-64">
              <SelectGroup>
              <SelectLabel>Boards</SelectLabel>
              {!board && <SelectItem value=".">{line(conversation.title || "Board")}</SelectItem>}
              {board && board.id !== own && !list.some((b) => b.id === board.id) && <SelectItem value={board.id}>{line(board.name)}</SelectItem>}
              {own && !list.some((b) => b.id === own) && <SelectItem value={own}>{line(conversation.title || "This conversation")}</SelectItem>}
              {list.map((b) => <SelectItem key={b.id} value={b.id}>{line(b.name)}</SelectItem>)}
              </SelectGroup>
              <SelectSeparator />
              <SelectItem value="+"><span className="flex items-center gap-1.5 font-semibold text-accent-text"><Plus className="h-3.5 w-3.5" />New board</span></SelectItem>
            </SelectContent>
          </Select>
        )}
        <div className="relative ms-1 min-w-0 flex-1">
          <Search className="pointer-events-none absolute start-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
          <input value={find.q} onChange={(e) => void search(e.target.value)} placeholder="Find in the cards and their files" dir="auto" className="h-7 w-full max-w-64 rounded-md bg-surface-muted/70 ps-7 pe-2 text-[12.5px] text-foreground outline-none placeholder:text-subtle-foreground focus:bg-surface focus:ring-1 focus:ring-ring" />
          {find.q.trim() && (
            <div className={cn(pop, "start-0 top-8 max-h-72 w-80 overflow-y-auto")} data-scroll>
              {!find.hits ? <p className="px-2.5 py-2 text-xs text-subtle-foreground">Searching…</p> : !find.hits.length ? <p className="px-2.5 py-2 text-xs text-subtle-foreground">Nothing found.</p> : find.hits.map((h, i) => {
                const c = byId.get(h.card);
                return c && <button key={i} type="button" className={cn(item, "flex-col items-start gap-0")} onClick={() => (show(h.card), setFind({ q: "", hits: null }))}><span className="max-w-full truncate font-medium">{nameOf(c)}{h.where && <span className="font-normal text-subtle-foreground"> · {h.where}</span>}</span>{h.where && <span className="max-w-full truncate text-[11.5px] text-muted-foreground" dir="auto">{h.text}</span>}</button>;
              })}
            </div>
          )}
        </div>
        <button type="button" className={tool} title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.current.back.length} onClick={() => step("back")}><Undo2 className="h-3.5 w-3.5" /></button>
        <button type="button" className={tool} title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!history.current.next.length} onClick={() => step("next")}><Redo2 className="h-3.5 w-3.5" /></button>
        <button type="button" className={tool} title="Put the cards in order" aria-label="Put the cards in order" disabled={!board?.cards.length} onClick={async () => {
          await flush();
          const before = live.current.board!, b = await api<Board>(`/api/boards/${before.id}/tidy`, { cards: chosen.length > 1 ? chosen.map((c) => c.id) : undefined }).catch(() => null);
          if (!b) return;
          history.current.back.push(reverse(before, { cards: Object.fromEntries(b.cards.map((c) => [c.id, c])) }));
          live.current.board = b;
          setBoard(b), requestAnimationFrame(() => fit(b.cards));
        }}><LayoutGrid className="h-3.5 w-3.5" /></button>
        <button type="button" className={tool} title="See everything (F)" aria-label="See everything" onClick={() => fit()}><Maximize className="h-3.5 w-3.5" /></button>
        <div className="relative">
          <button type="button" className={tool} title="More" aria-label="More" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? "" : "more")}><MoreHorizontal className="h-4 w-4" /></button>
          {menu === "more" && (
            <div className={cn(pop, "end-0 top-8 w-52")}>
              <Item icon={StickyNote} onClick={() => (setMenu(""), setName(board?.name ?? ""))}>Rename</Item>
              <Item icon={Plus} onClick={() => (setMenu(""), void newBoard())}>New board</Item>
              <Item icon={Upload} onClick={() => (setMenu(""), canvasFile.current?.click())}>Import a .canvas file</Item>
              <Item icon={Download} onClick={async () => { setMenu(""); await flush(); const r = await api<{ path: string; url: string }>(`/api/boards/${board!.id}/export`, {}).catch((e) => (setNote(e.message), null)); if (r) setNote(`Saved: ${r.path}`); }}>Export as .canvas</Item>
              <Item icon={Trash2} onClick={async () => {
                setMenu("");
                if (!board || !window.confirm(`Delete the board "${board.name}"? Your files are not deleted.`)) return;
                pending.current = null;
                await api(`/api/boards/${board.id}/delete`, {});
                await names();
                chooseBoard(conv, "");
                await open("");
              }}>Delete this board</Item>
            </div>
          )}
        </div>
      </div>

      <div
        ref={root} tabIndex={0} aria-label="Board" onKeyDown={onKey} onPaste={onPaste} onPointerDown={onGround}
        onDoubleClick={(e) => e.target === e.currentTarget && addNote("note", (({ x, y }) => ({ x: x - 30, y: y - 20 }))(point(e.clientX, e.clientY)))}
        onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={(e) => e.target === e.currentTarget && setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const at = point(e.clientX, e.clientY), url = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
          if (e.dataTransfer.files.length) void addFiles([...e.dataTransfer.files], at);
          else if (/^https?:\/\/\S+$/i.test(url.trim())) void addLink(url.trim(), at);
          else if (url.trim()) add({ kind: "note", text: url.trim() }, at);
        }}
        className={cn("relative min-h-0 flex-1 touch-none select-none overflow-hidden outline-none", over && "ring-2 ring-inset ring-ring")}
        style={{ backgroundImage: "radial-gradient(var(--border-strong) 1px, transparent 1px)", backgroundSize: `${24 * view.k}px ${24 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
      >
        <div className="pointer-events-none absolute start-0 top-0 h-0 w-0 origin-top-left [direction:ltr]" style={{ left: 0, transform: `translate(${view.x}px,${view.y}px) scale(${view.k})` }}>
          <svg className="absolute overflow-visible" width="1" height="1">
            <defs>{["border-strong", "success", "danger", "accent"].map((c) => <marker key={c} id={`end-${c}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 .6 7.4 4 0 7.4z" fill={`var(--${c})`} /></marker>)}</defs>
            {links.map((l) => {
              const a = byId.get(l.from), b = byId.get(l.to);
              if (!a || !b) return null;
              const p = wire(a, b), c = sel.has(l.id) ? "accent" : l.label === "supports" || l.label === "answers" ? "success" : l.label === "contradicts" ? "danger" : "border-strong";
              return (
                <g key={l.id} data-ui className="pointer-events-auto cursor-pointer" onPointerDown={(e) => (e.stopPropagation(), root.current?.focus({ preventScroll: true }), setSel(new Set([l.id])))}>
                  <path d={p.d} fill="none" stroke="transparent" strokeWidth={16} />
                  <path d={p.d} fill="none" stroke={`var(--${c})`} strokeWidth={sel.has(l.id) ? 2.5 : 1.75} markerEnd={`url(#end-${c})`} />
                </g>
              );
            })}
            {wireTo && byId.get(wireTo.from) && <path d={wire(byId.get(wireTo.from)!, { id: "", kind: "note", x: wireTo.x, y: wireTo.y, w: 1, h: 1 }).d} fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="5 5" />}
          </svg>

          {ordered.map((c) => {
            const K = KIND[c.kind], Icon = K.icon, on = sel.has(c.id), doubt = doubts.get(c.id), writes = edit === c.id;
            if (c.kind === "group") return (
              <div key={c.id} data-ui onPointerDown={(e) => onCard(e, c)} onDoubleClick={(e) => (e.stopPropagation(), setEdit(c.id))} className={cn("pointer-events-auto absolute rounded-2xl border bg-surface-muted/35", on ? "border-accent" : "border-border-strong")} style={{ left: c.x, top: c.y, width: c.w, height: c.h }}>
                {writes ? <input autoFocus defaultValue={c.title} onFocus={(e) => e.target.select()} onBlur={(e) => (written(), e.target.value !== c.title && change({ cards: { [c.id]: { ...c, title: e.target.value } } }))} onKeyDown={(e) => /^(Enter|Escape)$/.test(e.key) && e.currentTarget.blur()} dir="auto" className="m-3 w-[calc(100%-24px)] bg-transparent text-[14px] font-semibold text-foreground outline-none" /> : <p dir="auto" className="truncate px-4 py-3 text-[14px] font-semibold text-foreground">{c.title}</p>}
                <span onPointerDown={(e) => onResize(e, c)} className="absolute -bottom-1 -right-1 h-4 w-4 cursor-nwse-resize" />
              </div>
            );
            return (
              <div
                key={c.id} data-card={c.id} data-ui onPointerDown={(e) => onCard(e, c)}
                onDoubleClick={(e) => { e.stopPropagation(); if (c.path) requestOpenFile(urlOf(c.path)); else if (c.url) window.open(c.url, "_blank"); else setEdit(c.id); }}
                className={cn("group pointer-events-auto absolute flex cursor-default flex-col rounded-xl border bg-surface transition-shadow", on ? "border-accent shadow-[0_0_0_1px_var(--accent),0_8px_22px_rgba(46,35,18,.14)]" : "border-border-strong shadow-[0_1px_2px_rgba(46,35,18,.08)] hover:shadow-[0_6px_18px_rgba(46,35,18,.12)]")}
                style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
              >
                <div className="flex shrink-0 items-center gap-1.5 px-3 pb-1 pt-2 text-[11px] text-subtle-foreground">
                  <Icon className={cn("h-3.5 w-3.5 shrink-0", K.ink)} />
                  {c.kind === "file" || c.kind === "web" ? <span dir="auto" className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground" title={c.path ?? c.url}>{nameOf(c)}</span> : <span className="flex-1">{K.name}</span>}
                  {doubt && <span title={doubt} className="flex items-center gap-1 text-warning"><TriangleAlert className="h-3 w-3" /><span className="hidden group-hover:inline">{doubt}</span></span>}
                </div>
                {writes ? <Editor card={c} onDone={(p) => (written(), p && c.text?.includes("|") && (tables.current = true), p && change({ cards: { [c.id]: { ...c, ...p } } }))} /> : c.kind === "file" ? <div className="min-h-0 flex-1 overflow-hidden rounded-b-xl"><FileFace card={c} /></div> : (
                  <div data-scroll={on || undefined} className={cn("min-h-0 flex-1 px-3 pb-3 pt-0.5", on ? "overflow-y-auto" : "overflow-hidden")}>
                    {c.kind !== "web" && c.title && <p dir="auto" className="mb-1 text-[13.5px] font-semibold leading-snug text-foreground">{c.title}</p>}
                    {c.kind === "answer" && c.sources ? <Cited text={c.text ?? ""} sources={c.sources} at={0} onPick={(n) => { const s = c.sources!.find((x) => x.n === n); if (s) openSource(s); }} /> : c.text ? (tableCard(c.text) ? <TableCard text={c.text} keep={c.keep} twice={c.twice} prose={(t) => <Prose text={t} />} onChange={(p) => ((tables.current = true), change({ cards: { [c.id]: { ...c, ...p } } }))} /> : <Prose text={c.text} />) : !c.title && c.kind !== "web" && <p className="text-[13px] text-subtle-foreground">Double-click to write</p>}
                  </div>
                )}
                {/* a link begins here */}
                <button type="button" tabIndex={-1} aria-label="Join to another card" title="Drag to another card to join them" onPointerDown={(e) => onWire(e, c)} className={cn("absolute -right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 cursor-crosshair place-items-center rounded-full border border-border-strong bg-surface text-subtle-foreground transition-opacity hover:border-accent hover:bg-accent hover:text-accent-foreground", on ? "opacity-100" : "opacity-0 group-hover:opacity-100")}><Plus className="h-3 w-3" /></button>
                <span onPointerDown={(e) => onResize(e, c)} className="absolute -bottom-1 -right-1 h-4 w-4 cursor-nwse-resize" />
              </div>
            );
          })}
          {links.filter((l) => l.label || sel.has(l.id)).map((l) => {
            const a = byId.get(l.from), b = byId.get(l.to);
            if (!a || !b) return null;
            const p = wire(a, b);
            return <button key={l.id} type="button" data-ui onPointerDown={(e) => (e.stopPropagation(), setSel(new Set([l.id])))} className={cn("pointer-events-auto absolute max-w-40 -translate-x-1/2 -translate-y-1/2 cursor-pointer truncate rounded-full border bg-background px-2 py-0.5 text-[11px]", sel.has(l.id) ? "border-accent text-accent-text" : "border-border-strong text-muted-foreground")} style={{ left: p.x, top: p.y }}>{l.label || "say how"}</button>;
          })}
          {marquee && <div className="absolute rounded border border-accent bg-accent-soft" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        </div>

        {board && !board.cards.length && (
          <div className="pointer-events-none absolute inset-x-6 top-[26%] text-center">
            <p className="font-display text-[22px] font-semibold tracking-tight text-foreground">Drop your files here</p>
            <p className="mx-auto mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-muted-foreground">Excel, Word, PDF, pictures, recordings. Paste a link or a text. Double-click to write a note. Then ask a question below: the answer shows the page it comes from.</p>
          </div>
        )}

        {/* the link chosen: what does it say? */}
        {theLink && (
          <div data-ui className="absolute start-1/2 top-3 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-border-strong bg-surface p-1 shadow-[0_8px_24px_rgba(46,35,18,.14)]">
            {RELATIONS.map((r) => <button key={r} type="button" onClick={() => change({ links: { [theLink.id]: { ...theLink, label: theLink.label === r ? undefined : r } } })} className={cn("h-7 cursor-pointer rounded-md px-2 text-[12px]", theLink.label === r ? "bg-accent text-accent-foreground" : "text-foreground hover:bg-surface-hover")}>{r}</button>)}
            <input key={theLink.id} defaultValue={RELATIONS.includes(theLink.label ?? "") ? "" : theLink.label} placeholder="your words" dir="auto" onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== theLink.label && change({ links: { [theLink.id]: { ...theLink, label: e.target.value.trim() } } })} className="h-7 w-24 rounded-md bg-surface-muted/70 px-2 text-[12px] outline-none focus:ring-1 focus:ring-ring" />
            <button type="button" className={tool} aria-label="Turn the link round" title="Turn it round" onClick={() => change({ links: { [theLink.id]: { ...theLink, from: theLink.to, to: theLink.from } } })}><Link2 className="h-3.5 w-3.5" /></button>
            <button type="button" className={tool} aria-label="Delete the link" title="Delete" onClick={remove}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {/* the answer, and the question */}
        <div data-ui className="absolute inset-x-3 bottom-3 z-20 mx-auto max-w-2xl" onPointerDown={(e) => e.stopPropagation()}>
          {note && <p role="status" className="mb-2 flex w-fit max-w-full items-center gap-2 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-[12.5px] text-foreground"><span className="min-w-0 truncate">{note}</span><button type="button" aria-label="Close" className="cursor-pointer text-subtle-foreground" onClick={() => setNote("")}><X className="h-3 w-3" /></button></p>}
          {answer && (
            <div className="mb-2 flex max-h-[46vh] select-text flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-[0_14px_36px_rgba(46,35,18,.18)]">
              <div className="flex items-start gap-2 px-4 pt-3">
                <p dir="auto" className="min-w-0 flex-1 text-[13px] font-semibold text-foreground">{answer.q}</p>
                <button type="button" aria-label="Close the answer" className={cn(tool, "-me-1.5 -mt-1")} onClick={() => (asking.current?.abort(), (asking.current = null), setAnswer(null))}><X className="h-3.5 w-3.5" /></button>
              </div>
              <div data-scroll className="relay-scroll min-h-0 overflow-y-auto px-4 pb-3 pt-1">
                {answer.status && <p className="animate-pulse py-1 text-[13px] text-subtle-foreground" role="status">{answer.status}</p>}
                {answer.error && <p className="py-1 text-[13px] text-danger">{answer.error}</p>}
                {answer.text && <Cited text={answer.text} sources={answer.sources} at={picked} onPick={(n) => { setPicked(n === picked ? 0 : n); const s = answer.sources.find((x) => x.n === n); if (s) setSel(new Set([s.card])); }} />}
              </div>
              {src && (
                <div className="shrink-0 border-t border-border bg-surface-elevated px-4 py-2.5">
                  <div className="flex items-center gap-2 text-[12px]">
                    <span className="min-w-0 flex-1 truncate font-semibold text-foreground">{src.title}<span className="font-normal text-subtle-foreground"> · {src.where}</span></span>
                    <button type="button" onClick={() => openSource(src)} className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border-strong px-2 text-[11.5px] text-foreground hover:bg-surface-hover">{src.page && src.file ? `Open ${src.where.match(/^\w+ \d+/)?.[0]}` : src.file || src.url ? "Open" : "Show"}<ArrowUpRight className="h-3 w-3" /></button>
                  </div>
                  <p data-scroll dir="auto" className="relay-scroll mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap text-[12.5px] leading-relaxed text-muted-foreground">{src.text}</p>
                </div>
              )}
              {answer.text && !answer.status && !asking.current && (
                <div className="flex shrink-0 items-center gap-2 border-t border-border px-3 py-2">
                  <button type="button" onClick={keepAnswer} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-foreground px-2.5 text-[12px] font-medium text-background"><Plus className="h-3 w-3" />Put on the board</button>
                  <span className="text-[12px] text-subtle-foreground">{answer.sources.length ? "Click a number to see where it comes from" : "No source was cited for this answer"}</span>
                </div>
              )}
            </div>
          )}
          <div className="flex items-center gap-1 rounded-2xl border border-border-strong bg-surface p-1.5 shadow-[0_8px_24px_rgba(46,35,18,.14)] focus-within:border-ring">
            <div className="relative">
              <button type="button" aria-label="Add a card" title="Add a card" aria-expanded={menu === "add"} onClick={() => setMenu(menu === "add" || menu === "files" ? "" : "add")} className={cn(tool, "h-8 w-8")}><Plus className="h-4 w-4" /></button>
              {menu === "add" && (
                <div className={cn(pop, "bottom-10 start-0 w-52")}>
                  {WRITTEN.map((k) => <Item key={k} icon={KIND[k].icon} onClick={() => addNote(k)}>{KIND[k].name}</Item>)}
                  <Item icon={Frame} onClick={() => addNote("group")}>{chosen.length ? "Group these cards" : "Group"}</Item>
                  <div className="my-1 h-px bg-border" />
                  <Item icon={Upload} onClick={() => (setMenu(""), picker.current?.click())}>From the computer</Item>
                  <Item icon={Paperclip} onClick={async () => (setMenu("files"), setFiles((await api<{ items: Array<{ path: string }> }>("/api/board-files").catch(() => ({ items: [] }))).items))}>A file of Nabih</Item>
                </div>
              )}
              {menu === "files" && (
                <div data-scroll className={cn(pop, "bottom-10 start-0 max-h-72 w-72 overflow-y-auto")}>
                  {files.length ? files.map((f) => <Item key={f.path} icon={FileText} onClick={() => (setMenu(""), add({ kind: "file", path: f.path, title: f.path.split("/").pop(), w: 240, h: 190 }))}>{f.path.split("/").pop()}</Item>) : <p className="px-2.5 py-2 text-xs text-subtle-foreground">No file yet.</p>}
                </div>
              )}
            </div>
            <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void ask()} dir="auto" aria-label="Question about the board" placeholder={chosen.length ? `Ask about ${chosen.length === 1 ? `"${nameOf(chosen[0]).slice(0, 34)}"` : `these ${chosen.length} cards`}` : "Ask about everything on the board"} className="h-8 min-w-0 flex-1 bg-transparent px-1 text-[13.5px] text-foreground outline-none placeholder:text-subtle-foreground" />
            <div className="relative">
              <button type="button" disabled={!board?.cards.length} aria-expanded={menu === "make"} onClick={() => setMenu(menu === "make" ? "" : "make")} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-foreground hover:bg-surface-hover disabled:cursor-default disabled:opacity-40"><Zap className="h-3.5 w-3.5" />Make</button>
              {menu === "make" && (
                <div className={cn(pop, "bottom-10 end-0")}>
                  <p className="px-2.5 pb-1 pt-1.5 text-[11.5px] text-subtle-foreground">From {chosen.length ? `${chosen.length} card${chosen.length > 1 ? "s" : ""}` : "the whole board"}</p>
                  {MAKE.map((m) => <Item key={m.name} icon={FileText} onClick={() => make(m)}>{m.name}</Item>)}
                </div>
              )}
            </div>
            {asking.current ? <button type="button" aria-label="Stop" title="Stop" onClick={() => asking.current?.abort()} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg bg-foreground text-background"><Square className="h-3 w-3 fill-current" /></button>
              : <button type="button" aria-label="Ask" title="Ask" disabled={!input.trim() || !board?.cards.length && !/^https?:/i.test(input)} onClick={() => void ask()} className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg bg-accent text-accent-foreground disabled:cursor-default disabled:bg-surface-muted disabled:text-subtle-foreground"><ArrowUp className="h-4 w-4" /></button>}
          </div>
        </div>
        <input ref={picker} type="file" multiple hidden onChange={(e) => (void addFiles([...(e.target.files ?? [])]), (e.target.value = ""))} />
        <input ref={canvasFile} type="file" accept=".canvas,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) await f.text().then((canvas) => api<Board>("/api/boards", { name: f.name, canvas })).then(async (b) => (await names(), open(b.id))).catch(() => setNote("This file is not a .canvas board"));
        }} />
      </div>
    </div>
  );
}

/** Title and text of a card, written in place. */
function Editor({ card, onDone }: { card: Card; onDone: (p: Partial<Card> | null) => void }) {
  const box = useRef<HTMLDivElement>(null), title = useRef<HTMLInputElement>(null), text = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const end = (keep = true) => {
    if (done.current) return;
    done.current = true;
    const t = title.current!.value.trim(), x = text.current!.value.trim();
    onDone(keep && (t !== (card.title ?? "") || x !== (card.text ?? "")) ? { title: t || undefined, text: x || undefined, h: Math.max(card.h, Math.min(420, 62 + (t ? 22 : 0) + x.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 7.2) / (card.w - 26))), 0) * 21)) } : null);
  };
  return (
    <div ref={box} className="flex min-h-0 flex-1 select-text flex-col px-3 pb-2" onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && end()} onKeyDown={(e) => (e.key === "Escape" ? end() : e.key === "Enter" && (e.ctrlKey || e.metaKey) && end())}>
      <input ref={title} defaultValue={card.title} placeholder="Title" dir="auto" onKeyDown={(e) => e.key === "Enter" && !e.ctrlKey && (e.preventDefault(), text.current?.focus())} className="w-full bg-transparent text-[13.5px] font-semibold text-foreground outline-none placeholder:text-subtle-foreground" />
      <textarea ref={text} autoFocus defaultValue={card.text} placeholder="Write…" dir="auto" className="mt-0.5 min-h-12 w-full flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-foreground outline-none placeholder:text-subtle-foreground" />
    </div>
  );
}
