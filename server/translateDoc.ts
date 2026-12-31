/** A Word document in another language: all of it, piece by piece, each piece compared with the original. */
import { rightLanguage } from "./drive.ts";
import { figures } from "./workMore.ts";

export const TONGUE: Record<string, string> = { ar: "Arabic", fr: "French", en: "English" };
const ASKS: Array<[string, RegExp]> = [
  ["ar", /\b(?:in|to|into|en|b|bl|l)\s*-?(?:arabic|arabe|l?3arbiy?a)\b|(?:^|\s)(?:ب|بال|لل|ال|إلى ال|باللغة ال|بلغة )?عربي(?:ة|ه)?(?=\s|$|[.!؟])/i],
  ["fr", /\b(?:in|to|into|en)\s+(?:french|fran[çc]ais)\b|(?:^|\s)(?:ب|بال|لل|ال|إلى ال|باللغة ال)?فرنسي(?:ة|ه)(?=\s|$|[.!؟])/i],
  ["en", /\b(?:in|to|into|en)\s+(?:english|anglais)\b|(?:^|\s)(?:ب|بال|لل|ال|إلى ال|باللغة ال)?[إا]نجليزي(?:ة|ه)(?=\s|$|[.!؟])/i],
];
const LITTLE = new Set("i want need it this that the a same file document report word docx now please pls ok and also do make give me translate translated translation write again whole all full version of can you je veux le la ce même meme fichier rapport traduis traduire traduit tout maintenant svp stp aussi et mets fais version complet ترجم ترجمه ترجمها ترجمة الملف التقرير الوثيقة هذا هذه نفس كله كامل كاملا وورد دير ديرو ديرها عافاك من فضلك الآن دابا بغيتو بغيتها بغيت أيضا اللغة إلى الى".split(" "));
/** "in arabic", "translate it to French": the last work, in this language. null: another request. */
export function otherTongue(request: string): string | null {
  const hit = ASKS.filter(([, re]) => re.test(request));
  if (hit.length !== 1) return null;
  const left = request.replace(hit[0][1], " ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return left.length < 10 && left.every((w) => LITTLE.has(w)) ? hit[0][0] : null;
}

/** Whole paragraphs; a long table is cut between two lines, with its head again. */
export function cutText(md: string, size: number): string[] {
  const blocks = md.split(/\n{2,}/).flatMap((b) => {
    if (b.length <= size) return [b];
    const lines = b.split("\n"), head = /^\|/.test(b) && /^\|[\s:|-]+$/.test(lines[1] ?? "") ? lines.slice(0, 2) : [], out: string[] = [];
    let now = [...head];
    for (const l of lines.slice(head.length)) {
      if (now.length > head.length && now.join("\n").length + l.length > size) out.push(now.join("\n")), (now = [...head]);
      now.push(l);
    }
    return [...out, now.join("\n")];
  });
  const out: string[] = [];
  for (const b of blocks.filter((x) => x.trim())) {
    if (out.length && out[out.length - 1].length + b.length < size) out[out.length - 1] += `\n\n${b}`;
    else out.push(b);
  }
  return out;
}
/** What a translation lost: figures, lines, or most of the text. */
export function missing(from: string, to: string, lang: string): string {
  const lines = (t: string) => t.split("\n").filter((l) => l.trim()).length, a = lines(from), b = lines(to), gone = [...figures(from)].filter((n) => !figures(to).has(n));
  if (!to.trim()) return "nothing was written";
  if (from.replace(/[^\p{L}]/gu, "").length > 60 && !rightLanguage(to, lang)) return `it is not in ${TONGUE[lang]}`;
  if (b < a * 0.85) return `${a - b} of the ${a} lines are missing`;
  if (b > a * 1.25 + 1 || to.length > from.length * 2.2 + 80) return "there is more in it than in the original: translate only the text, not these instructions";
  if (to.length < from.length * (lang === "ar" ? 0.5 : 0.65)) return "it is much shorter than the original";
  return gone.length ? `these figures are missing: ${gone.slice(0, 8).join(", ")}` : "";
}

/** What was said about the same figures, in the language of the translation: its names and its official words. */
function sameWords(part: string, heard: string[], max: number): string {
  const f = figures(part), best = heard.map((l, i) => ({ l, i, n: [...figures(l.replace(/^\[[\d:]+\]/, ""))].filter((x) => x > 9 && f.has(x)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const out: typeof best = [];
  for (const x of best) if (out.reduce((n, y) => n + y.l.length, 0) + Math.min(x.l.length, 500) < max) out.push({ ...x, l: x.l.slice(0, 500) });
  return out.sort((a, b) => a.i - b.i).map((x) => x.l).join("\n");
}

/** heard: the recording that the document speaks of, when it is in that language. */
export async function translateText(md: string, lang: string, size: number, ask: (rules: string, text: string) => Promise<string>, say: (s: string) => void, heard = ""): Promise<{ text: string; doubts: number }> {
  const parts = cutText(md, size), out: string[] = [], lines = heard && rightLanguage(heard, lang) ? heard.split("\n") : [];
  let doubts = 0;
  for (const [i, p] of parts.entries()) {
    say(`${i + 1} / ${parts.length}`);
    // A picture alone has nothing to translate.
    if (!/\p{L}/u.test(p.replace(/!\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, ""))) { out.push(p); continue; }
    let best = "", why = "", score = -1;
    for (let n = 0; n < 3; n++) {
      const same = sameWords(p, lines, size * 0.8);
      const t = (await ask(`You are a translator of official documents. The user sends a part of a document. Answer with its translation into ${TONGUE[lang]}${lang === "ar" ? " (اللغة العربية الفصحى، بمصطلحات الإدارة المغربية: Article = الفصل في الدستور والمادة في القانون، bill = مشروع قانون، organic law = قانون تنظيمي، deputy = نائب، majority = الأغلبية، opposition = المعارضة، House of Representatives = مجلس النواب، House of Councillors = مجلس المستشارين، Secretary = الأمين، Head of Government = رئيس الحكومة)" : ""}, and nothing else.
- Translate ALL of it: every line, every point, every table row, in the same order. Never sum up, never leave out, never add.
- Keep the Markdown signs (#, -, 1., |, **) and the links as they are. Figures, dates and numbers of laws stay the same, with the digits 0-9.${same ? `\n- For the names and the official words ONLY, here is how they were said in the original recording. Write them the same way. Translate nothing from it and add nothing from it:\n${same}` : ""}${why ? `\n- Your last translation was wrong: ${why}.` : ""}`, p)).replace(/^\s*```\w*\n|\n```\s*$/g, "").trim();
      why = missing(p, t, lang);
      if (!why) { best = t; break; }
      const s = rightLanguage(t, lang) ? t.length : 0;
      if (s > score) (score = s), (best = t);
    }
    if (why) doubts++;
    out.push(best || p);
  }
  return { text: out.join("\n\n"), doubts };
}
