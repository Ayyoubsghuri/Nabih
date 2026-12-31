/**
 * Every thing that is asked for in one request. A small model does the first one and forgets the others: the list, in the
 * user's own words, is put under the request, and the reviewer goes through it. Nothing is decided here: the model still
 * understands the request as a whole.
 */
const DO = "add|make|create|write|put|remove|delete|change|replace|rename|sort|filter|color|colour|bold|highlight|format|split|merge|join|convert|translate|summari[sz]e|calculate|compute|count|draw|insert|save|export|send|search|find|look|open|play|read|list|show|give|tell|explain|compare|check|fix|correct|use|keep|set|move|copy|turn|build|do|download|extract|include|group|round|start|end|finish|don't|dont|do not|never"
  + "|ajoute[rz]?|fai(?:s|tes|re)|cr[ée]{1,2}[erz]*|[ée]cri(?:s|vez|re)|mets?|mettez|mettre|supprime[rz]?|enl[eè]ve[rz]?|change[rz]?|remplace[rz]?|trie[rz]?|filtre[rz]?|colorie[rz]?|convertis?(?:sez)?|tradui(?:s|sez|re)|r[ée]sume[rz]?|calcule[rz]?|compte[rz]?|ins[eè]re[rz]?|enregistre[rz]?|envoie|cherche[rz]?|trouve[rz]?|ouvre[rz]?|lis(?:ez)?|donne[rz]?|explique[rz]?|compare[rz]?|v[ée]rifie[rz]?|corrige[rz]?|utilise[rz]?|garde[rz]?|ne";
const AR = "أضف|اضف|زيد|زد|دير|ديري|قاد|صاوب|اصنع|أنشئ|انشئ|اكتب|كتب|ضع|حط|احذف|حذف|حيد|مسح|امسح|غير|غيّر|بدل|استبدل|رتب|لون|لوّن|قسم|اجمع|جمع|ادمج|حول|حوّل|ترجم|لخص|احسب|حسب|عد|ارسم|رسم|احفظ|أرسل|ارسل|ابحث|قلب|افتح|حل|اقرأ|قرا|أعط|اعط|عطيني|اعطيني|اشرح|شرح|قارن|تحقق|صحح|استعمل|استخدم|خلي|لا ت|ما دير";
const CUT = new RegExp(String.raw`\s*[;؛]\s*|(?<=\p{L}{2})[.!?؟]\s+(?=\S)|\s*,?\s+(?:and then|then|and also|and|also|after that|plus|et puis|et|puis|ensuite|aussi)[,:]?\s+(?=(?:also |then |please |after that |aussi |ensuite )?(?:${DO})(?!\p{L}))|\s*,\s*(?=(?:${DO})(?!\p{L}))|\s*[،,]?\s+(?:ثم|ومن بعد|وبعدها|بعد ذلك|من بعد)\s+|\s*[،,]?\s+و\s?(?=(?:${AR}))|\s*،\s*(?=(?:${AR}))`, "giu");
const ITEM = /^\s*(?:\d{1,2}\s*[.)\-:]|[-*•–])\s+/;

/** The things asked for, in the words of the user. One thing, or a text that is too long to be a list of orders: nothing. */
export function partsOf(said: string): string[] {
  const text = said.replace(/<text>[\s\S]*?<\/text>|```[\s\S]*?```/g, " ").trim();
  if (text.length > 1500) return [];
  // What is between quotes is a text to use, not an order.
  const kept: string[] = [], safe = text.replace(/"[^"\n]{3,}"|«[^»]{3,}»|“[^”]{3,}”/g, (q) => `\u0001${kept.push(q) - 1}\u0002`);
  const parts = safe.split(/\n+|(?<=\s)(?=\d{1,2}[.)]\s+\p{L})/u).flatMap((l) => l.replace(ITEM, "").split(CUT))
    .map((p) => p.replace(/\u0001(\d+)\u0002/g, (_, n) => kept[Number(n)]).replace(/^[\s,،.]+|[\s,،.]+$/g, "")).filter((p) => p.split(/\s+/).length > 1 && !/^(?:hi|hello|hey|salam|bonjour|salut|thank|merci|please|شكرا|السلام|سلام)(?!\p{L})(?:\s+\S+){0,3}$/iu.test(p));
  return parts.length > 1 && parts.length <= 12 ? parts : [];
}

const COUNT = "lines?|words?|slides?|pages?|rows?|columns?|points?|paragraphs?|sentences?|sheets?|examples?|ideas?|questions?|items?|lignes?|mots?|diapos?(?:itives?)?|colonnes?|paragraphes?|phrases?|feuilles?|exemples?|id[ée]es?|أسطر|سطر|سطور|كلمة|كلمات|شرائح|شريحة|صفحات|صفحة|أعمدة|عمود|نقاط|نقط|فقرات|فقرة|جمل|جملة|أمثلة|أفكار|أسئلة";
/** A limit or a rule that a quick result can break: "without", "at most", "in 5 lines", "only the names". */
const RULE = new RegExp(String.raw`(?<!\p{L})(?:without|don'?t|do not|never|exactly|at most|at least|no more than|maximum|max|only|except|sans|exactement|au (?:plus|moins)|seulement|uniquement|sauf|بدون|بلا|فقط|غير|ماعدا|باستثناء|على الأكثر|على الأقل)(?!\p{L})|(?<![\p{L}\d])(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|deux|trois|quatre|cinq|dix|ثلاث(?:ة)?|أربع(?:ة)?|خمس(?:ة)?|عشر(?:ة)?)\s+(?:\p{L}+\s+)?(?:${COUNT})(?!\p{L})`, "iu");
export const hasRules = (said: string) => said.length <= 1500 && RULE.test(said.replace(/"[^"\n]{3,}"|«[^»]{3,}»|“[^”]{3,}”|<text>[\s\S]*?<\/text>/g, " "));
/** "In 5 lines", "3 examples", "200 words": a text without any tool can break it too. */
export const hasLength = (said: string) => new RegExp(String.raw`(?<![\p{L}\d])(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|deux|trois|quatre|cinq|dix|ثلاث(?:ة)?|أربع(?:ة)?|خمس(?:ة)?|عشر(?:ة)?)\s+(?:\p{L}+\s+)?(?:${COUNT})(?!\p{L})`, "iu").test(said) && /(?<!\p{L})(?:write|make|give|list|tell|explain|summar\w*|[ée]cri\w*|donne\w*|fais|r[ée]sume\w*|explique\w*|اكتب|كتب|أعط\S*|عطيني|لخص|اشرح)(?!\p{L})/iu.test(said);
/** The user wants it short: a short document is what they asked for. */
export const wantsShort = (said: string) => /(?<!\p{L})(?:short|brief|small|quick|court[es]*|bref|br[eè]ve|petite?|قصير(?:ة)?|مختصر(?:ة)?|صغير(?:ة)?)(?!\p{L})/iu.test(said) || new RegExp(String.raw`(?<![\p{L}\d])(?:\d{1,2}|one|two|three|four|five|une?|deux|trois)\s+(?:short\s+)?(?:lines?|sentences?|words?|paragraphs?|lignes?|phrases?|paragraphes?|أسطر|جمل|فقرة|فقرات)(?!\p{L})`, "iu").test(said);

/** Under the request, for the model. */
export const partsNote = (parts: string[]) => `\n\n(${parts.length} things are asked for, in the user's words:\n${parts.map((p, i) => `${i + 1}. ${p}`).join("\n")}\nDo ALL of them, not only the first, with every detail given. Read the list again before you answer. If one cannot be done, say which one and why.)`;
