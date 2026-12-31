/** What was heard, and requests for a file as clear as "in Word instead": nobody has to repeat the rest. */
import { wantedFile } from "./drive.ts";

const THING = "(?:ال)?(?:ملف|فيديو|ڤيديو|خريطة|خريطه|جدول|تقرير|رسالة|مراسلة|عرض|وثيقة|مبيان|صورة|بطاقة|لائحة|جريدة|وورد|اكسل|إكسل|pdf|word|excel|power ?point)";
const HEARD = new RegExp(`^((?:\\s*(?:سلام|السلام عليكم|عافاك|من فضلك|المرجو|اه|آه|صافي|دابا)[،,.\\s]*)*)[اأو]?قال (لي|ليا|لينا|لنا)(?=\\s+(?:شي |واحد )?${THING}(?![\\p{L}]))`, "iu");
/** « قاد ليا ملف » (make me a file) is often heard « قال لي ملف » ("he told me a file"), which nobody says. */
export const heard = (text: string) => text.replace(HEARD, "$1قاد $2");

const KIND: Record<string, RegExp> = {
  docx: /(?<![.\p{L}])(?:ms )?(?:word|docx)(?![\p{L}])|(?<!\p{L})(?:ال|ل)?وورد(?!\p{L})/giu,
  xlsx: /(?<![.\p{L}])(?:ms )?(?:excel|xlsx)(?![\p{L}])|(?<!\p{L})(?:ال|ل)?(?:اكسل|إكسل|اكسيل|إكسيل)(?!\p{L})/giu,
  pdf: /(?<![.\p{L}])pdf(?![\p{L}])|بي ?دي ?[إا]ف/giu,
  pptx: /(?<![.\p{L}])(?:power ?point|pptx)(?![\p{L}])|بوربوينت/giu,
};
const WRITTEN: Record<string, string> = { docx: "Word", xlsx: "Excel", pdf: "PDF", pptx: "PowerPoint" };
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const kindsIn = (s: string) => Object.keys(KIND).filter((k) => s.search(KIND[k]) >= 0);
const LITTLE = new Set("use in as with a an it make do file the instead please now no not rather i want prefer to ok utilise en un le fichier plutot plutôt non fais sous forme de استعمل خدم ب في ف دير ديرها ديرو قادها بغيتها بغيتو ملف لا عوض بدل عافاك من فضلك".split(" "));
/** "use excel", "in Word instead": the request before, in this format. null: another request. */
export function sameIn(question: string, before: string): string | null {
  const kinds = kindsIn(question);
  if (kinds.length !== 1 || words(question).length > 7) return null;
  if (!words(question.replace(KIND[kinds[0]], " ")).every((w) => LITTLE.has(w))) return null;
  const ask = heard(before), old = wantedFile(ask);
  if (!old || old.ext === kinds[0]) return null;
  return ask.replace(KIND[old.ext], WRITTEN[kinds[0]]);
}

/** The planner asks for a file, but the user asks to MAKE one: nothing is missing. */
export const makesNew = (question: string) => {
  const q = heard(question);
  return Boolean(wantedFile(q)) && !/\b(from|of|in|inside|dans|depuis|du) (the|this|my|that|le|ce|mon) ?\w* ?(file|pdf|document|word|excel|fichier)\b|\b(attached|ci-joint|this file|ce fichier)\b|(من|هاد|هذا|داك|ديك|فهاد) (ال)?(ملف|وثيقة|pdf|جدول)|المرفق|الملف|\.(pdf|docx?|xlsx?|csv|pptx)\b/iu.test(q);
};
