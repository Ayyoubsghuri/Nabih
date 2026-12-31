/** The words of a request about archives, and about files that are too big. */
export const ARCHIVE_RE = /\b(zip(?:p\w+)?|unzip|(?:un|win)?rar|7z|7-?zip|untar|unpack|archives?|archiver|d[ée]zipp\w*|d[ée]compress\w*|decompress\w*)\b|\.(?:zip|rar|7z|tar|tgz|gz|xz|iso|cab)\b|أرشيف|ارشيف|فك\s?(?:ال)?ضغط|وينرار|زيب/i;
export const SMALLER_RE = /\b(compress\w*|shrink\w*|smaller|lighter|too (?:big|large|heavy)|(?:reduce|lower|cut)\b.{0,30}\bsize|r[ée]dui\w*\b.{0,30}\b(?:taille|poids)|all[ée]ge\w*|trop (?:gros|lourd)\w*)\b|(?:ا|إ)?ضغط|صغر|صغّر|قل[ّ]?ل.{0,20}حجم|نقص.{0,20}حجم/i;
/** Pages that lie on their side. */
export const TURN_RE = /\b(rotat\w*|sideways|upright|upside down|pivoter|tourner|redress\w*)\b|تدوير|دوّر|اقلب|مقلوب/i;
const CONTENT = /\b(summar\w*|translat\w*|reports?|read|explain|analy\w*|r[ée]sum\w*|tradui\w*|rapport|lis|(?:to|in|into|as|en|vers) (?:an? )?(?:excel|word|xlsx|docx|text|pdf|powerpoint|pptx)|extract\w* .{0,20}(?:text|tables?|data)|what|who|how many)\b|لخص|تلخيص|ترجم|تقرير|جدول|جداول|اكسل|إكسل|وورد|استخر[اج]|قرا|اقرأ|شنو|ماذا/i;
/** The request is about the file itself (its size, an archive, the way its pages lie): what is written in it need not be read. */
export const onlyFile = (question: string) => (SMALLER_RE.test(question) || ARCHIVE_RE.test(question) || TURN_RE.test(question)) && !CONTENT.test(question);
