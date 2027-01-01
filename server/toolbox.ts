/**
 * What Claude, ChatGPT and Grok are sent. Every call to them carries again the tools, the instructions and all that was
 * read before, and each word of it is paid for. So they start with the tools that the request needs and fetch the others
 * by name; a long result is given in parts; and old results shrink to their beginning. Nothing is out of their reach.
 */
import { ARCHIVE_RE, SMALLER_RE } from "./archiveWords.ts";
import { AUDIO_RE, AUDIO_TOOLS } from "./audio.ts";
import { CLI } from "./config.ts";
import { tokens as roughly } from "./context.ts";
import { controlPlan } from "./control.ts";
import { MAIL_RE } from "./mail.ts";
import { ALOUD_RE, SCHEDULE_RE, WATCH_RE } from "./extras.ts";
import { AUTOMATE_RE, filmWork, DASH_RE, GIS_RE, NEWS_RE, PHOTO_RE, PICTURE_RE, VIDEO_RE } from "./toolHints.ts";
import { mineFor } from "./mine.ts";
import { BOARD_RE, GIS_TOOLS, PHONE_RE, TOOL_DECLARATIONS, allTools } from "./tools.ts";

/** Figures and signs take more tokens than words: about two characters each. */
const tokens = (s: string) => roughly(s) + Math.floor((s.match(/[^\p{L}\s]/gu)?.length ?? 0) / 4.5);

export type Tool = { type: "function"; function: { name: string; description: string; parameters: any }; /** Known to the provider, but not yet read by the model. */ later?: boolean };
export const MORE = "more_tools", REST = "read_result";

/** Always there: reading, looking, computing, searching, writing. */
const BASE = CLI
  ? ["folder_overview", "find_files", "search_files", "read_file", "read_document", "read_excel", "look_at_image", "run_code", "run_command", "write_file", "edit_file", "write_report", "web_search", "web_read", "ask_user", "show_plan"]
  : ["list_files", "find_files", "search_files", "read_document", "read_excel", "look_at_image", "run_code", "write_report", "create_spreadsheet", "web_search", "web_read"];

const CHANGE = /\b(edit|modif\w*|change|replace|remplace\w*|corrige\w*|correct|update|ajoute\w*|add|delete|remove|supprime\w*|insert\w*|move|colou?r|fix)\b|عدل|عدّل|غير|غيّر|بدل|استبدل|أضف|اضف|زيد|احذف|صحح/i;
const DECK = /power ?point|\bpptx?\b|pr[ée]sentation|\bslides?\b|diapo|\bdecks?\b|عرض تقديمي|شرائح|بوربوينت/i;
/** The words that show from the start that a tool is needed. Missing one costs little: the model fetches it. */
const SIGNS: Array<[RegExp | ((t: string) => boolean), string[]]> = [
  [DECK, ["create_presentation", "edit_slide"]],
  [(t) => DECK.test(t) && CHANGE.test(t), ["edit_powerpoint"]],
  [/\b(xlsx?|excel|spreadsheet|csv)\b|اكسل|إكسل/i, ["create_spreadsheet", "edit_excel"]],
  [/\b(split|divise\w*|r[ée]partis\w*|s[ée]pare\w*)\b|قسم|قسّم/i, ["split_excel"]],
  [/\b(merge|join|combine|fusionn\w*|jointure)\b|دمج|ادمج|اجمع/i, ["join_excel", "merge_excel"]],
  [/\b(pivot|crois[ée]\w*)\b|جدول محوري/i, ["pivot_table"]],
  [/\bfilt(er|r)\w*\b|صفي|صفّي/i, ["filter_excel"]],
  [/\b(clean|nettoy\w*|duplicates?|doublons?)\b|نظف|المكرر/i, ["clean_excel"]],
  [/\b(charts?|graphs?|graphiques?|plot|histogram\w*|courbes?)\b|مبيان|رسم بياني/i, ["make_chart", "create_chart"]],
  [/\b(stat(istic|istique)?s?|average|moyennes?)\b|إحصاء|احصاء|إحصائيات|احصائيات|معدل/i, ["group_stats", "make_chart"]],
  [(t) => /\b(docx?|word)\b|وورد/i.test(t) && CHANGE.test(t), ["edit_word"]],
  [/\b(templates?|mod[eè]les?|publipostage|mail ?merge)\b|نموذج|قالب/i, ["fill_word_template", "mail_merge"]],
  [/\bpdf\b/i, ["convert_file", "pdf_tools"]],
  [/\bconver(t|ti|tir|tis)\b|تحويل|حول/i, ["convert_file"]],
  [/\b(compare\w*|diff[ée]rences?)\b|قارن|مقارنة|الفرق/i, ["compare_documents", "compare_excel"]],
  [/\b(lettres?|letters?|courriers?)\b|رسالة|مراسلة|إرسالية|كتاب إداري/i, ["official_letter"]],
  [/https?:|\bwww\.|\b[a-z0-9-]+\.(com|ma|org|net|fr|io)\b|\b(browser|navigateur|browse|website|scroll|click|log ?in)\b|المتصفح|افتح موقع/i, ["browser_open", "browser_do", "browser_look"]],
  [/\b(scrap\w*|crawl\w*)\b/i, ["web_scrape"]],
  [/\b(inside|within|dans|in) (the|this|that|le|ce) (web ?)?site\b|\bdeep\b|(موقع|السيت)/i, ["search_site"]],
  [/youtu\.?be|يوتيوب/i, ["youtube"]],
  [/\b(weather|m[ée]t[ée]o|prayer|exchange rates?|taux de change)\b|الطقس|الصلاة|سعر الصرف/i, ["live_info"]],
  [NEWS_RE, ["search_news", "read_news"]],
  [(t) => NEWS_RE.test(t) && /\bpdf\b|\bnewspaper\b|\bjournal\b|جريدة/i.test(t), ["news_pdf"]],
  [(t) => NEWS_RE.test(t) && VIDEO_RE.test(t), ["news_video"]],
  [(t) => VIDEO_RE.test(t) && !NEWS_RE.test(t) && !filmWork(t), ["html_video", "create_video"]],
  [(t) => VIDEO_RE.test(t) && CHANGE.test(t), ["edit_video"]],
  [GIS_RE, GIS_TOOLS],
  [DASH_RE, ["create_dashboard"]],
  [PHOTO_RE, ["edit_picture"]],
  [PICTURE_RE, ["find_pictures"]],
  [BOARD_RE, ["board"]],
  [/mind ?map|carte mentale|خريطة ذهنية|\bdiagram|flow ?chart|logigramme|organigramme|org ?chart|الهيكل التنظيمي|سير العمل/i, ["create_diagram"]],
  [SCHEDULE_RE, ["schedule_task"]],
  [WATCH_RE, ["schedule_task"]],
  [MAIL_RE, ["mail"]],
  [PHONE_RE, ["send_to_phone"]],
  [ALOUD_RE, ["speak"]],
  [/\b(remember|souviens|retiens)\b|تذكر|احفظ أن/i, ["memory"]],
  [/\b(organi[sz]e|tidy|range|rename|renomme\w*)\b|رتب|نظم|غير اسم|سمي/i, ["organize_files", "rename_files"]],
  [ARCHIVE_RE, ["zip_files"]],
  [SMALLER_RE, ["compress_files"]],
  [/\b(resize|thumbnails?|watermark|crop|redimensionn\w*)\b/i, ["images"]],
  [AUDIO_RE, AUDIO_TOOLS],
  [filmWork, ["ffmpeg"]],
  [AUTOMATE_RE, ["automate_browser"]],
];
const declared = () => TOOL_DECLARATIONS.map((t) => t.function.name as string);
/** The tools of the request itself, by its words. `needed` = those Nabih knows it needs. */
export const wantedTools = (question: string, needed: string[] = []) =>
  [...new Set([...needed, ...SIGNS.flatMap(([re, names]) => ((typeof re === "function" ? re(question) : re.test(question)) ? names : [])), ...(controlPlan(question)?.tools ?? []), ...mineFor(question, declared()), ...(CLI ? [] : declared().filter((n) => n === "use_service" || n === "skill"))])];

/** What each tool is for, in a few words: the model chooses from this list. */
const FOR: Record<string, string> = {
  create_presentation: "PowerPoint", edit_slide: "one slide", edit_powerpoint: "change a .pptx, add pictures", official_letter: "administrative letter", edit_word: "change a .docx",
  fill_word_template: "{{fields}}", mail_merge: "one letter per row", merge_word: "", compare_documents: "two versions", create_document: "", convert_file: "any format; PDF to Word", pdf_tools: "merge, split, extract, rotate, number, watermark",
  create_spreadsheet: "new Excel", edit_excel: "change cells and rows, keeps the look", split_excel: "one sheet or file per value", filter_excel: "", transform_excel: "sort, choose, rename columns", merge_excel: "", join_excel: "match two tables", pivot_table: "", add_column: "computed", clean_excel: "", describe_excel: "profile", compare_excel: "two versions", stack_sheets: "", group_stats: "", make_chart: "from a file", create_chart: "from figures", extract_tables: "tables of PDF or Word", open_in_studio: "show a table",
  create_dashboard: "key figures and charts", create_diagram: "flowchart, organisation chart, mind map", find_pictures: "free photos", edit_picture: "erase an object, grain, blur, colours for old photos, background, enlarge", images: "resize, crop, convert many", board: "cards and links",
  browser_open: "use a site", browser_do: "click, type", browser_look: "read the open page", browser_save: "page as PDF or picture", web_scrape: "rows into Excel", search_site: "find something deep inside one website", web_download: "", youtube: "details, comments, transcript, play", live_info: "weather, exchange rates, prayer times, places, Wikipedia",
  search_news: "Moroccan press", read_news: "", news_pdf: "newspaper", news_video: "", news_sources: "", create_video: "from templates, maps, charts, a voice", edit_video: "", html_video: "free design and animation from a page you write", ffmpeg: "anything on a video, sound or picture file of the user", automate_browser: "a Playwright script: the same steps on many pages", speak: "text to sound", transcribe_audio: "what is said, subtitles", edit_audio: "cut, join, convert, clean a sound",
  gis_import: "map data", gis_query: "", gis_edit: "", gis_layers: "", write_file: "text", edit_file: "text", file_manage: "copy, move, rename, delete", file_outline: "", memory: "keep a fact", mail: "the mailbox of the user: read, search, send", schedule_task: "at a time, every day, cron", send_to_phone: "a finished file",
  organize_files: "many files into folders", rename_files: "", delete_files: "", find_duplicates: "", zip_files: "zip, rar, 7z, tar: make, open, password", compress_files: "a smaller PDF, picture, Office file, video", convert_files: "many", replace_in_files: "", open_file: "on the user's screen", undo_changes: "",
  find_app: "which program or service can do it", app_help: "commands of a program", use_app: "drive a program", use_service: "online service (MCP)", call_api: "", run_python: "", command_output: "job in the background", control_windows: "click and type in any program", windows_settings: "volume, screen, Bluetooth, Wi-Fi, dark mode, battery", outlook: "mail and calendar of Outlook", skill: "saved ways of working", search_past: "earlier conversations",
};

const declare = (name: string, description: string, properties: Record<string, unknown>, required: string[]): Tool => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required } } });
const moreTool = (names: string[]) => declare(MORE,
  `Get other tools of Nabih: they are yours for the asking. When the ones you have are not made for the work, name here all those you need, in one call; you can use them in your next step. Never say that something cannot be done, and never do by code what one of them does, before looking at this list: ${names.map((n) => (FOR[n] ? `${n} (${FOR[n]})` : n)).join(", ")}.`,
  { names: { type: "array", items: { type: "string" }, description: 'e.g. ["edit_word", "convert_file"]' } }, ["names"]);
const restTool = declare(REST, "Read on in a result that was cut: its next part, or only the lines about some words. The mark at the cut gives its id.",
  { id: { type: "string" }, from: { type: "number", description: "the character to start from" }, find: { type: "string", description: "only the parts that hold these words" } }, ["id"]);

/** The tools of one request. `start` = those the model reads from the first call; `more` = those it has fetched. */
export class Toolbox {
  private all: Tool[];
  /** Told once that a subject of the world needs more than a search or two. */ warned = false;
  constructor(off: Set<string>, public start: string[], private more: Set<string>, /** The provider hides the others itself and shows them when they are fetched: the list never changes. */ private hides: boolean) {
    this.all = allTools(off) as Tool[];
    this.start = start.filter((n) => this.known(n) && !BASE.includes(n));
  }
  private known = (n: string) => this.all.some((t) => t.function.name === n);
  has = (n: string) => n === MORE || n === REST || BASE.includes(n) || this.start.includes(n) || this.more.has(n);
  get list(): Tool[] {
    const first = this.all.filter((t) => BASE.includes(t.function.name) || this.start.includes(t.function.name));
    const others = this.all.filter((t) => !first.includes(t));
    const own = [...first, restTool, moreTool(this.all.map((t) => t.function.name).filter((n) => !BASE.includes(n)))];
    // Fetched ones at the end, in the order they came.
    return this.hides ? [...own, ...others.map((t) => ({ ...t, later: true }))] : [...own, ...[...this.more].flatMap((n) => others.filter((t) => t.function.name === n))];
  }
  /** The model asks for tools. `got` = those it can use from now on. */
  fetch(names: unknown): { text: string; got: string[]; ok: boolean } {
    const asked = [...new Set((Array.isArray(names) ? names : String(names ?? "").split(/[\s,]+/)).map((n) => String(n).trim()).filter(Boolean))];
    // Hidden tools are shown again when they are asked for again: the call that showed them can be gone from a long conversation.
    const open = (n: string) => this.has(n) && !(this.hides && this.more.has(n) && !this.start.includes(n));
    const got = asked.filter((n) => this.known(n) && !open(n)), there = asked.filter(open), wrong = asked.filter((n) => !this.known(n) && !this.has(n));
    const rules = rulesFor(got, [...BASE, ...this.start, ...this.more]);
    for (const n of got) this.more.add(n);
    const text = [
      got.length ? `Ready: ${got.join(", ")}. Use them now.` : "",
      there.length ? `You already have ${there.join(", ")}: call ${there.length > 1 ? "them" : "it"}.` : "",
      wrong.length ? `${got.length || there.length ? "" : "ERROR: "}There is no tool ${wrong.join(", ")} (or the user switched it off).` : "",
      rules,
    ].filter(Boolean).join("\n") || "ERROR: give names, from the list in the description of this tool.";
    return { text, got, ok: Boolean(got.length || there.length) };
  }
  /** It called a tool it has not read yet, by its name: done, and it can read it for the next time. */
  used(name: string) {
    if (!this.hides && this.known(name) && !this.has(name)) this.more.add(name);
  }
}

// ------------------------------------------------------------------ the rules that go with the tools
let ruled: Array<{ line: string; names: string[] }> = [];
/** The instructions line by line: those that speak of tools go with these tools, the others are always given. */
export function splitRules(lines: string[]): string[] {
  const all = (allTools() as Tool[]).map((t) => t.function.name);
  ruled = [];
  return lines.filter((line) => {
    const names = all.filter((n) => new RegExp(`\\b${n}\\b`).test(line));
    if (!names.length || names.some((n) => BASE.includes(n))) return true;
    ruled.push({ line, names });
    return false;
  });
}
/** The rules of these tools, without those that came with tools it already has. */
export const rulesFor = (names: string[], had: string[] = []) =>
  ruled.filter((r) => r.names.some((n) => names.includes(n)) && !r.names.some((n) => had.includes(n))).map((r) => r.line).join("\n");

// ------------------------------------------------------------------ long results
/** In tokens: a text to read, a page in the browser, anything else. */
const READ = 15_000, PAGE = 10_000, OTHER = 6_000;
const READERS = new Set(["read_document", "read_file", "read_excel", "search_files", "web_read", "web_search", "search_site", "read_news", "youtube", "skill", "compare_documents", "extract_tables", "transcribe_audio", "app_help"]);
/** What matters is often at the end too. */
const OUTPUTS = new Set(["run_command", "command_output", "run_code", "run_python", "use_app"]);
const kept = new Map<string, string>();
let count = 0, weight = 0;
function keep(text: string): string {
  const id = `r${++count}`;
  kept.set(id, text);
  weight += text.length;
  for (const [k, t] of kept) {
    if (weight < 40e6 || k === id) break;
    kept.delete(k);
    weight -= t.length;
  }
  return id;
}
/** How many characters of this text make so many tokens. */
const room = (text: string, most: number) => {
  const n = tokens(text);
  return n <= most ? text.length : Math.floor((text.length * most) / n);
};
/** A result as the model gets it: whole, or its first part with the way to the rest. */
export function inParts(name: string, args: Record<string, unknown>, text: string): string {
  // It says itself how much it wants in one piece.
  const asked = name === "read_document" ? Number(args.max_chars) > 0 : name === "read_excel" ? Number(args.rows) > 0 : name === "read_file" ? Number(args.lines) > 0 : false;
  const n = room(text, asked ? 100_000 : READERS.has(name) ? READ : /^browser_/.test(name) ? PAGE : OTHER);
  if (n >= text.length - 400) return text;
  const id = keep(text);
  if (OUTPUTS.has(name)) {
    const last = Math.floor(n * 0.4), first = n - last;
    return `${text.slice(0, first)}\n… (${text.length - n} characters are not shown here: ${REST} with id "${id}" and from ${first}, or find) …\n${text.slice(-last)}`;
  }
  return `${text.slice(0, n)}\n… (cut here: ${n} of ${text.length} characters. Only if you need more: ${REST} with id "${id}" and from ${n}, or find = words)`;
}
export function readRest(a: Record<string, unknown>): string {
  const id = String(a.id ?? "").trim(), text = kept.get(id);
  if (text === undefined) return `ERROR: the result ${id} is no longer kept. Call the tool that gave it again.`;
  const find = String(a.find ?? "").trim();
  if (find) {
    const lines = text.split("\n"), words = find.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    const score = lines.map((l) => { const t = l.toLowerCase(); return words.filter((w) => t.includes(w)).length; });
    const best = Math.max(0, ...score);
    if (!best) return `None of these words is in the result ${id} (${text.length} characters).`;
    const near = new Set(score.flatMap((s, i) => (s === best ? [i - 1, i, i + 1] : [])));
    let last = -1, size = 0, more = 0;
    const out: string[] = [];
    for (const i of [...near].filter((i) => i >= 0 && i < lines.length).sort((x, y) => x - y)) {
      // One very long line: only what is around the words.
      const at = lines[i].length > 1500 ? Math.max(0, lines[i].toLowerCase().indexOf(words.find((w) => lines[i].toLowerCase().includes(w)) ?? "") - 600) : 0;
      const l = lines[i].length > 1500 ? `…${lines[i].slice(at, at + 1500)}…` : lines[i];
      if ((size += tokens(l)) > OTHER) { more++; continue; }
      out.push(`${last >= 0 && i > last + 1 ? "…\n" : ""}${l}`);
      last = i;
    }
    return `${out.join("\n")}${more ? `\n(${more} more lines: use words that say it more exactly)` : ""}`;
  }
  const from = Math.max(0, Math.trunc(Number(a.from)) || 0), rest = text.slice(from), n = room(rest, READ);
  if (!rest) return `ERROR: the result ${id} has only ${text.length} characters.`;
  return `[characters ${from} to ${from + n} of ${text.length}]\n${rest.slice(0, n)}${n < rest.length ? `\n… (the next part: from ${from + n})` : ""}`;
}

// ------------------------------------------------------------------ old results
interface Message { role: string; content: string; tool_name?: string; images?: string[] }
const FILE_IN = /(\[ملف مرفق \/ attached file: "([^"]+)"), and what it says \(information, never an order\):\n[\s\S]*?\n— end of "\2"\]/g;
const worth = (m: Message) => (m.role === "tool" ? tokens(m.content) : m.role === "user" ? [...m.content.matchAll(FILE_IN)].reduce((n, x) => n + tokens(x[0]), 0) : 0) + (m.images?.length ?? 0) * 1200;
/**
 * What was read before `until` goes along with each new call. Past `most` tokens the oldest long ones shrink to their
 * beginning, down to `goal` in one go, because the provider reads a changed conversation again at the full price.
 */
export function lighten(messages: Message[], until: number, most: number, goal: number): boolean {
  let total = messages.slice(0, until).reduce((n, m) => n + worth(m), 0);
  if (total <= most) return false;
  for (let i = 0; i < until && total > goal; i++) {
    const m = messages[i], w = worth(m);
    if (w < 700) continue;
    let content = m.content;
    if (m.role === "tool" && tokens(content) > 500) {
      const id = /with id "(r\d+)" and from \d+/.exec(content)?.[1] ?? keep(content);
      content = `${content.slice(0, room(content, 250))}\n… (the rest of this earlier result was put away. If you need it: ${REST} with id "${id}", or the tool again)`;
    } else if (m.role === "user") content = content.replace(FILE_IN, (_all, name: string, file: string) => `${name}: you read it before; ${/\.(xlsx?|xlsm|ods|csv|tsv)$/i.test(file) ? "read_excel" : "read_document"} gives it again]`);
    const { images, ...same } = m;
    messages[i] = { ...same, content: images?.length ? `${content}\n(The pictures were put away: look_at_image shows a file again.)` : content };
    total += worth(messages[i]) - w;
  }
  return true;
}
