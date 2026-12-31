/** "Convert list.pdf tables into Word", "extract the tables of all the PDFs to Word": one format, nothing else asked. Done at once, nothing to think about. */
import path from "path";
import { CLI, UPLOADS, WORK, rel } from "./config.ts";
import { namedFiles } from "./drive.ts";
import { walkFolder } from "./folder.ts";

const VERB = /\b(convert\w*|turn|transform\w*|export\w*|change|conver[st]i\w*|transforme[rz]?|exporte[rz]?|passe[rz]?|met[sz]?|7awel|hawel|7wel)\b|حوّ?ل|حوّ?لي|حوّ?لها|حوّ?له|تحويل|صدّ?ر/i;
const EXTRACT = /\b(extra[ciy]\w*|get out|pull out|tire[rz]?|stakhrej|jbed)\b|استخرج\S*|استخراج|جبد\S*/i;
/** "Put all the tables in Excel", "بغيت الجداول في إكسل": the tables, without the word extract. */
const GIVE = /\b(put|get|give|want|need|save|make|all|every|donne\w*|veux|voudrais|mettre|sauve\w*|tous|toutes|dir|3tini)\b|ضع|حط|دير|أعطني|اعطني|عطيني|بغيت|أريد|اريد|كل|جميع|اجمع/i, THESE = /\b(tables|tableaux|the table|this table|le tableau|ce tableau)\b|الجدول|جداول/i, EXCEL = /\b(ms ?excel|excel|xlsx?)\b|إكسيل|اكسيل|إكسل|اكسل/i;
const TABLES = /\b(tables?|tableaux?)\b|جدول|جداول/i;
/** "all the PDFs", "every pdf", "tous les pdf", "كل الملفات" */
const ALL = /\b(all|every|each)( (of )?(the|my|these))?( pdfs?)?( (pdfs|files|pdf))\b|\b(tous|toutes|chaque)( (les|mes|ces))?( (pdfs?|fichiers?))( pdf)?\b|(كل|جميع) (ال)?(ملفات|pdf)|\ball pdfs?\b/i;
const FORMATS: Array<[string, RegExp]> = [
  ["docx", /\b(ms ?word|word|docx?)\b|وورد|الوورد|ورد|الورد/gi],
  ["xlsx", /\b(ms ?excel|excel|xlsx?)\b|إكسيل|اكسيل|إكسل|اكسل|الإكسل|الاكسل|الإكسيل|الاكسيل/gi],
  ["pdf", /\bpdf\b|بي دي إف|بي دي اف/gi],
  ["csv", /\bcsv\b/gi],
];
const CAN: Record<string, string[]> = { ".pdf": ["docx", "xlsx", "csv"], ".docx": ["pdf", "xlsx"], ".pptx": ["pdf"], ...Object.fromEntries([".png", ".jpg", ".jpeg", ".webp"].map((x) => [x, ["docx", "xlsx"]])) };
/** Words that add nothing to the request. Any other word: the model reads it. */
const PLAIN = new Set(("use take please pls can could you i want need to the this that my a an all its it of from in into as and with file files document documents table tables tableau tableaux data list format version now for me one new editable " +
  "le la les l ce cette mon ma en au dans un une du de des d et fichier s il te vous plait plaît svp moi je veux peux tu tous toutes contenu content pour prends utilise pages whole entire every each every_page complete complet entier and et do go on through sur toute chaque vers " +
  "هذا هاد هاذ الملف ملف الجدول جدول الجداول جداول إلى الى ل لي في ف من على شكل صيغة بصيغة عافاك المرجو من فضلك كل جميع وثيقة الوثيقة ديال بغيت الصفحات صفحات الملفات ملفات و").split(" "));

export function directConvert(question: string, attached: string[] = [], /** The scans given earlier in the conversation. */ earlier: string[] = []): { name: "convert_file" | "extract_tables"; args: { path: string | string[]; to: string } } | null {
  const take = TABLES.test(question) && (EXTRACT.test(question) || (EXCEL.test(question) && GIVE.test(question) && THESE.test(question)));
  if (question.length > 240 || !(take || VERB.test(question))) return null;
  const low = (s: string) => s.normalize("NFC").toLowerCase();
  let files = [...new Set([...attached, ...namedFiles(question)])];
  if (take && !files.length) files = [...new Set(earlier)];
  const written = files.some((f) => attached.includes(f) || low(question).includes(low(path.basename(f))));
  if (!written && ALL.test(question)) files = walkFolder(CLI ? WORK : UPLOADS, 500, false).filter((p) => /\.pdf$/i.test(p));
  const kinds = new Set(files.map((f) => path.extname(f).toLowerCase()));
  if (!files.length || files.length > 50 || kinds.size !== 1) return null;
  const kind = [...kinds][0], can = CAN[kind];
  if (!can || (take && kind === ".pptx")) return null;
  // Without the name of the file (also written with a mistake or without its end).
  let rest = low(question);
  for (const { name, base } of files.map((f) => path.parse(f)).sort((a, b) => b.base.length - a.base.length)) if (written || files.length === 1) rest = rest.split(low(base)).join(" ").split(low(name)).join(" ");
  rest = rest.replace(/\S+\.(pdf|docx|pptx)\b/g, " ");
  const said = FORMATS.filter(([, re]) => rest.search(re) >= 0).map(([f]) => f), own = kind.slice(1);
  // "Convert the pdf to word": the format of the file itself is not the wanted one.
  const wanted = said.filter((f) => f !== own);
  // The tables with no format said: Excel.
  if (take && !wanted.length) wanted.push("xlsx");
  if (take && wanted[0] !== "docx" && wanted[0] !== "xlsx") return null;
  if (wanted.length !== 1 || !can.includes(wanted[0])) return null;
  for (const [, re] of FORMATS) rest = rest.replace(re, " ");
  rest = rest.replace(/\bpdfs\b/g, " ").replace(new RegExp(EXTRACT.source, "gi"), " ");
  rest = rest.replace(new RegExp(VERB.source, "gi"), " ");
  if (take) rest = rest.replace(/\b(put|get|give|save|make|send|scan\w*|scann[ée]\w*|photos?|pictures?|images?|extract\w*|found|there|donne\w*|voudrais|mettre|sauve\w*|dir|3tini|have|them|these|those|so|ok|be|should|must|also|user|single)\b|(?<!\p{L})(ضع|حط|دير|أعطني|اعطني|عطيني|أريد|اريد|اجمع|لي|ليا|الصورة|صورة|الصور|المسح|الممسوح|واحد|كلها|ها)(?!\p{L})/giu, " ");
  const words = rest.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.every((w) => PLAIN.has(w)) ? { name: take ? "extract_tables" : "convert_file", args: { path: files.length > 1 ? files.map(rel) : rel(files[0]), to: wanted[0] } } : null;
}

/** What is said when it is done. */
export function convertSaid(text: string, made: string[], from: string | string[], lang: string): string {
  const n = (re: RegExp) => [...text.matchAll(re)].reduce((a, m) => a + Number(m[1]), 0), pages = n(/(\d+) page\(s\)/g), tables = n(/(\d+) table\(s\)/g), rows = n(/(\d+) rows in all/g);
  const list = made.map((f) => `**${f}**`).join("\n"), one = !Array.isArray(from);
  if (lang === "ar") return `تم:\n${list}${tables ? `\n\n${pages ? `الصفحات: ${pages}، ` : ""}الجداول: ${tables}${rows ? `، الأسطر: ${rows}` : ""}، من كل الصفحات. يمكنك تعديلها.` : ""}\n\n${one ? `الملف الأصلي ${from} لم يتغير.` : "الملفات الأصلية لم تتغير."}`;
  if (lang === "fr") return `C'est fait :\n${list}${tables ? `\n\n${pages ? `${pages} page(s), ` : ""}${tables} tableau(x)${rows ? `, ${rows} lignes` : ""}, de toutes les pages, modifiables.` : ""}\n\n${one ? `Le fichier d'origine ${from} n'a pas changé.` : "Les fichiers d'origine n'ont pas changé."}`;
  return `Done:\n${list}${tables ? `\n\n${pages ? `${pages} page(s), ` : ""}${tables} table(s)${rows ? `, ${rows} rows` : ""}, from all the pages. You can edit them.` : ""}\n\n${one ? `Your file ${from} is not changed.` : "Your PDF files are not changed."}`;
}
