/** Numbers and dates of an Arabic text in words: the Arabic voice reads digits wrong (3500 as 500). */
const ONES = ["صفر", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة", "عشرة", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
const TENS = ["", "", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const HUNDREDS = ["", "مئة", "مئتان", "ثلاثمئة", "أربعمئة", "خمسمئة", "ستمئة", "سبعمئة", "ثمانمئة", "تسعمئة"];
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "ماي", "يونيو", "يوليوز", "غشت", "شتنبر", "أكتوبر", "نونبر", "دجنبر"];
/** One, two, three to ten, more. */
const BIG: Array<[number, string, string, string, string]> = [[1e9, "مليار", "ملياران", "ملايير", "مليار"], [1e6, "مليون", "مليونان", "ملايين", "مليون"], [1e3, "ألف", "ألفان", "آلاف", "ألف"]];

function under1000(n: number): string {
  const out: string[] = [], rest = n % 100;
  if (n >= 100) out.push(HUNDREDS[Math.floor(n / 100)]);
  if (rest && rest < 20) out.push(ONES[rest]);
  else if (rest) out.push(...(rest % 10 ? [ONES[rest % 10]] : []), TENS[Math.floor(rest / 10)]);
  return out.join(" و");
}
export function arabicWords(n: number): string {
  if (n === 0) return ONES[0];
  const out: string[] = [];
  for (const [size, one, two, few, many] of BIG) {
    const k = Math.floor(n / size);
    n %= size;
    if (k) out.push(k === 1 ? one : k === 2 ? two : `${under1000(k)} ${k % 100 >= 3 && k % 100 <= 10 ? few : many}`);
  }
  if (n) out.push(under1000(n));
  return out.join(" و");
}
const digits = (s: string) => [...s].map((c) => ONES[+c]).join(" ");

export function numbersInArabic(text: string): string {
  const date = (all: string, d: string, m: string, y: string) => (+d >= 1 && +d <= 31 && +m >= 1 && +m <= 12 ? ` ${arabicWords(+d)} ${MONTHS[+m - 1]} ${arabicWords(+y)} ` : all);
  return text
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/٫/g, ",").replace(/٬/g, " ")
    .replace(/(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/g, date)
    .replace(/(?<!\d)(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?!\d)/g, (all, y, m, d) => date(all, d, m, y))
    .replace(/(?<!\d)([01]?\d|2[0-3])[:hH]([0-5]\d)(?!\d)/g, (_, h, m) => ` ${arabicWords(+h)}${+m ? ` و${arabicWords(+m)} دقيقة` : ""} `)
    // 12 500 / 12.500 / 12,500: thousands; 12,5 / 12.50: a part of one.
    .replace(/(?<![\d.,])\d{1,3}(?:([ \u00a0\u202f.,])\d{3})(?:\1\d{3})*(?!\d)/g, (s) => s.replace(/\D/g, ""))
    .replace(/(?<!\d)(\d+)(?:[.,](\d{1,3}))?(?!\d)(\s*%|\s*٪)?/g, (_, whole: string, part: string | undefined, percent: string | undefined) => {
      // A telephone, an account, a file number: figure by figure.
      const said = (/^0\d/.test(whole) && !part) || whole.length > 12 ? digits(whole) : arabicWords(+whole);
      const after = part && +part ? ` فاصلة ${/^0/.test(part) ? digits(part) : arabicWords(+part)}` : "";
      return ` ${said}${after}${percent ? " في المئة" : ""} `;
    })
    .replace(/([\u0600-\u06ff]) ?\/ (?=[\u0600-\u06ff])/g, "$1 على ")
    .replace(/[ \t]+/g, " ").replace(/ ([.,،؛:!؟)])/g, "$1").trim();
}
