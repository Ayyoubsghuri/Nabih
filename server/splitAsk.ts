/** "Split the Excel by service": one Excel with a sheet per service, or one file per service, as the user says. */
import path from "path";
import { rel } from "./config.ts";
import { loadFrame, normValue } from "./files.ts";
import { namedFiles } from "./drive.ts";

const SPLIT = /\b(split|separate|divide|break|s[ée]pare[rz]?|divise[rz]?|[ée]clate[rz]?|d[ée]coupe[rz]?|r[ée]partis|r[ée]partir)\b|قسم|قسّم|تقسيم|فرق|فرّق|افصل|فصل|وزع|وزّع/i;
const SHEET = /\b((multi|multiple|several|many|different|separate|one|each|every|per|a)[ -]*)?(work ?)?(sheets?|tabs?|feuilles?|feuillets?|onglets?)\b|(ال)?(أوراق|اوراق|ورقة|ورقات|شيت|شيتات|صفحات)/i;
const FILES = /\b(files|fichiers|(each|every|one|single|un|chaque|separate|own) (excel |xlsx )?(file|fichier)|file (per|for each)|workbooks|classeurs)\b|ملفات|ملف (لكل|خاص|مستقل)/i;

/** What the user wants to get: sheets of one Excel, or files. "" = not said. */
export function splitInto(question: string): "sheets" | "files" | "" {
  const m = SPLIT.exec(question);
  if (!m) return "";
  const rest = question.slice(m.index + m[0].length);
  // "Split this sheet into files": what comes after "into" is the result.
  const into = /(?:\binto\b|\bin\b|\bto\b|\ben\b|\bdans\b|إلى|الى|على شكل|(?:^|\s)(?:في|ف|ل)(?=\s))([\s\S]*)/i.exec(rest)?.[1] ?? rest;
  const at = (re: RegExp, t: string) => {
    const i = t.search(re);
    return i < 0 ? Infinity : i;
  };
  for (const t of [into, rest]) {
    const [s, f] = [at(SHEET, t), at(FILES, t)];
    if (s !== Infinity || f !== Infinity) return s < f ? "sheets" : "files";
  }
  return "";
}

const MORE = /\b(chart|graph\w*|pdf|word|docx|power ?point|slides?|e?mail|sums?|totals?|sort\w*|filter\w*|only|except|without|then|after|also|maps?|cartes?|graphique|puis|ensuite|trie\w*|sauf|sans|rename|delete|remove|add|report|rapport)\b|مبيان|مجموع|رتب|فقط|ثم|خريطة|تقرير|احذف|أضف|اضف|زيد/i;

/** The request is only this split, of one file, by a column that is found for certain: nothing to think about. */
export function directSplit(question: string, attached: string[] = []): { name: string; args: Record<string, unknown>; only: true } | null {
  const into = splitInto(question);
  if (!into || question.length > 260 || MORE.test(question)) return null;
  const files = [...new Set([...attached, ...namedFiles(question)])].filter((p) => /\.(xlsx?|xlsm|csv)$/i.test(p));
  if (files.length !== 1) return null;
  const file = rel(files[0]);
  try {
    const f = loadFrame(file);
    // Several sheets with data: which one is a question for the model.
    if (f.sheets.length > 1 || !f.rows.length) return null;
    const q = ` ${normValue(question.replace(path.basename(file), " ").replace(/\S+\.x\w{1,4}\b/gi, " "))} `;
    const column: string | undefined = f.columns.filter((c) => normValue(c).length > 2 && q.includes(` ${normValue(c)} `)).sort((a, b) => b.length - a.length)[0];
    return column ? { name: "split_excel", args: { path: file, column, into }, only: true } : null;
  } catch {
    return null;
  }
}
