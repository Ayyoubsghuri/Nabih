/** "Fix the Arabic in it": the whole of a Word file, corrected by the model a few lines at a time, its layout kept. */
import { alike, asElsewhere, changed, plainPoint, righted, sameLine, sameSpeech, type Fix } from "./talk.ts";
import { figures } from "./workMore.ts";
import type { WordLine } from "./docTools.ts";

/** Asked of the language of a document, not of one thing in it. */
const LANGUAGE = /\b(?:spell\w*|grammar|typos?|proof-?read\w*|orthograph\w*|grammaire|fautes?)\b|(?:ال)?(?:إ|ا)ملائي|(?:ال)?نحوي|لغوي|\b(?:fix|correct|clean|improve|check|corrige\w*|am[ée]liore\w*)\b[^.?!\n]{0,40}\b(?:arabic|arabe|french|fran[çc]ais|english|anglais|language|langue|words?|mots|wording)\b|(?:صحح|صحّح|أصلح|اصلح|صلح|دقق|راجع|حسن)\S*\s+(?:\S+\s+){0,3}(?:ال)?(?:لغة|عربية|أخطاء|اخطاء|كلمات)/iu;
const NEW = /\b(?:write|make|create|generate|translate|transcribe|add|[ée]cris|cr[ée]e|traduis|ajoute)\b|(?:اكتب|أنشئ|ترجم|أضف)/iu;
export const asksLanguage = (q: string) => { const head = q.slice(0, 220); return LANGUAGE.test(head) && !NEW.test(head.split(/\bfor example\b|\bexample\b|\bpar exemple\b|مثلا|[:«"“]/i)[0]); };

const FORMAT = { type: "object", properties: { lines: { type: "array", items: { type: "object", properties: { number: { type: "integer" }, text: { type: "string", description: "the whole line, corrected; empty for a scrap" } }, required: ["number", "text"] } } }, required: ["lines"] };
/** Words of the speech itself, or a sentence that stops in the middle: perhaps a scrap. The model decides only about these. */
const CUT = /(?:\.{2,}|…|[،,]|(?<!\p{L})(?:و|في|من|على|إلى|عن|هاد|هذا|هذه|التي|الذي|أن|وفي نفس|et|de|du|la|le|les|and|of|the|to))\s*$|(?<!\p{L})[وف]?(?:واش|شتو|هاد|ديال|حنا|نتا|نتوما|كاع|هكا|كلشي|غادي|باش|فاش|دبا|راه|ما\p{L}{2,}ش|(?:تا?ن|ك[نيت]|تي)\p{L}{4,})(?!\p{L})/iu;
export interface Proof { /** New text of a paragraph, or null: taken out. */ lines: Record<number, string | null>; fixed: number; out: string[]; left: number; /** The words that were replaced, for the user to look at. */ words: Fix[] }

export async function proofread(doc: WordLine[], wish: string, heard: Fix[], size: number, ask: (prompt: string, format: object, predict?: number) => Promise<any>, say: (s: string) => void): Promise<Proof> {
  const r: Proof = { lines: {}, fixed: 0, out: [], left: 0, words: [] }, seen = new Set<string>();
  const drop = (l: WordLine) => { r.lines[l.at] = null; r.out.push(l.text.trim()); };
  // Words of the notes that are no sentence, and the same point twice, need no model.
  const rows: Array<{ l: WordLine; text: string }> = [];
  for (const l of doc) {
    let text = l.text.trim();
    if (l.bullet) {
      text = plainPoint(text);
      const key = text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      if (!key || (seen.has(key) && key.length > 12)) { drop(l); continue; }
      seen.add(key);
    }
    if (/\p{L}{2}/u.test(text)) rows.push({ l, text });
  }
  // A long paragraph goes sentence after sentence, a few at a time.
  const units: Array<{ row: number; from: number; text: string }> = [];
  rows.forEach((x, row) => {
    let from = 0;
    for (const m of x.text.length > 1500 ? x.text.matchAll(/[^]{500,1200}?[.!?؟](?=\s)|[^]+$/gu) : [[x.text]]) { units.push({ row, from, text: m[0] }); from += m[0].length; }
  });
  const parts: (typeof units)[] = [];
  let used = Infinity;
  for (const u of units) { if (used + u.text.length > size) { parts.push([]); used = 0; } parts[parts.length - 1].push(u); used += u.text.length; }
  const arabic = (rows.map((x) => x.text).join("").match(/[\u0600-\u06ff]/g) ?? []).length > 200 || /[\u0600-\u06ff]/.test(rows[0]?.text ?? "");
  const scrap = (u: (typeof units)[number]) => rows[u.row].l.bullet && u.text.trim().split(/\s+/).length <= 25 && CUT.test(u.text);
  const right = new Map<(typeof units)[number], string>();
  const words = rows.map((x) => x.text).join("\n").match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const where = new Map<number, number>();
  for (const x of rows) for (const f of figures(x.text)) where.set(f, (where.get(f) ?? 0) + 1);
  for (const [n, part] of parts.entries()) {
    say(`${n + 1}/${parts.length}`);
    const known = heard.filter((f) => part.some((u) => u.text.includes(f.heard))).slice(0, 20);
    const a = await ask(`${part.map((u, i) => `${i + 1}. ${scrap(u) ? "• " : ""}${u.text.trim()}`).join("\n")}

${arabic ? `صحّح لغة هذه السطور من وثيقة رسمية: الأخطاء الإملائية والنحوية، والكلمات التي لا معنى لها في الجملة (كُتبت من تسجيل صوتي فسُمعت خطأ: اكتب الكلمة الصحيحة التي تشبهها في النطق)، والجمل الناقصة أو المكررة الكلمات. اكتب الدارجة بالعربية الفصحى بنفس المعنى. لا تغيّر أي رقم أو اسم أو تاريخ، ولا تلخص، ولا تضف معلومة. غيّر أقل ما يمكن من الكلمات، واحترم مصطلحات الإدارة المغربية (دفتر التحملات، الجماعات الترابية، الحكامة).
أعد فقط السطور التي فيها خطأ، كل سطر كاملا مع رقمه. ${part.some(scrap) ? `السطر الذي يبدأ بـ • قد يكون مقطعا مبتورا من الكلام: إن كان لا يفيد شيئا وحده فأعده بنص فارغ ""، وإلا فاكتبه جملة صحيحة.` : ""}` : `Correct the language of these lines of an official document, each in its own language: spelling, grammar, words that mean nothing in the sentence (they come from a recording and were misheard: write the right word, that sounds like it), broken sentences and repeated words. Do not change a figure, a name or a date; do not shorten, add no information, change as few words as you can.
Give back only the lines that have a mistake, each one whole, with its number.${part.some(scrap) ? ` A line that begins with • may be a scrap cut out of speech: if it says nothing by itself, give it back with an empty text "", otherwise write it as a right sentence.` : ""}`}${known.length ? `\n(${known.map((f) => `${f.heard} = ${f.meant}`).join("; ")})` : ""}
(${arabic ? "طلب المستخدم" : "The user asked"}: ${wish.replace(/\s+/g, " ").slice(0, 300)})
JSON only.`, FORMAT, Math.max(3000, Math.ceil(size * 0.9)));
    for (const x of Array.isArray(a?.lines) ? a.lines : []) {
      const u = part[Number(x?.number) - 1];
      if (!u || right.has(u)) continue;
      const was = u.text.trim(), text = String(x?.text ?? "").replace(/\s+/g, " ").replace(/^\s*(?:\d+\.\s+(?!\d))?•?\s*/, "").trim();
      if (!text) {
        // A scrap goes only when no figure is lost with it.
        if (scrap(u) && [...figures(was)].every((f) => (where.get(f) ?? 0) > 1)) { for (const f of figures(was)) where.set(f, where.get(f)! - 1); right.set(u, ""); }
        continue;
      }
      if (text === was) continue;
      if (sameLine(was, text)) right.set(u, asElsewhere(was, text, words));
      else {
        // A figure changed, or a part was left out: only the words that were put right are taken.
        const some = righted(was, changed(was, text).filter((f) => sameSpeech(f.heard, f.meant)));
        if (some !== was) right.set(u, asElsewhere(was, some, words)); else r.left++;
      }
    }
  }
  rows.forEach((x, row) => {
    const mine = units.filter((u) => u.row === row), text = mine.map((u) => right.get(u) ?? u.text.trim()).join(" ");
    if (!text) return drop(x.l);
    if (text === x.l.text.trim() || (mine.every((u) => !right.has(u)) && text.replace(/\s+/g, "") === x.l.text.replace(/\s+/g, ""))) return;
    for (const f of changed(x.text, text)) if (alike(f.heard, f.meant) < 0.95 && !r.words.some((w) => w.heard === f.heard)) r.words.push(f);
    r.lines[x.l.at] = text;
    r.fixed++;
  });
  return r;
}
