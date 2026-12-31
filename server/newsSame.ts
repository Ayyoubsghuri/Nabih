/** The same story in several papers, or twice in one: found from the link, the title and the whole text. */
export interface Story {
  title: string;
  link: string;
  date: string;
  source: string;
  text: string;
}

const norm = (s: string) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0655\u0670\u0640\u200b-\u200f]/g, "")
    .replace(/[إأآٱا]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const STOP = new Set("في من على الى عن مع هذا هذه ذلك التي الذي ان او كما قد تم بعد قبل خلال حول بين كل غير لدى عبر اليوم امس كان كانت هو هي ما لا لم the of and in to for le la les de des du et en un une au aux sur par".split(" "));
/** A word without its article and its joined particles: والمشاريع, للمشاريع → مشاريع. */
const stem = (w: string) => (/^[\u0621-\u064a]+$/.test(w) && w.length > 4 ? w.replace(/^(?:[وف]?[بك]?ال|[وف]?لل|[وف](?=.{4}))/, "").replace(/(?:هم|ها|ات|ين|ون|يه)$/, (e, i) => (i > 2 ? "" : e)) : w);
const tokens = (s: string) => norm(s).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((x) => x.length > 1);
/** "Title - Hespress" and "Title" are one title. */
const bare = (t: string) => norm(t).replace(/\s+[-–—|]\s+[^-–—|]{2,30}$/, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const address = (u: string) => u.replace(/^https?:\/\/(www\.|m\.|amp\.)?/i, "").replace(/[?#].*$/, "").replace(/\/(amp|feed)?\/?$/i, "").toLowerCase();

/** Towns named in a title: two of them are two stories. */
const PLACES = ["مراكش", "الرباط", "سلا", "الدار البيضاء", "المحمديه", "طنجه", "تطوان", "الحسيمه", "الناظور", "وجده", "بركان", "تازه", "فاس", "مكناس", "افران", "خنيفره", "القنيطره", "سيدي قاسم", "اكادير", "تارودانت", "تيزنيت", "كلميم", "العيون", "الداخله", "ورزازات", "زاكوره", "الرشيديه", "ميدلت", "اسفي", "الصويره", "الجديده", "سطات", "خريبكه", "بني ملال", "ازيلال", "قلعه السراغنه", "شيشاوه", "اليوسفيه"].map((p) => ({ p, re: new RegExp(`(?<![\\u0621-\\u064a])(?:[وف]?[بكل]?ال|[وف]?لل|[وفبكل]{0,2})${norm(p).replace(/^ال/, "")}(?![\\u0621-\\u064a])`) }));
const apart = (a: Set<string>, b: Set<string>) => a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

type Vec = Map<string, number>;
function vectors(docs: string[][]): Vec[] {
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  return docs.map((d) => {
    const v: Vec = new Map();
    for (const w of d) v.set(w, (v.get(w) ?? 0) + Math.log((1 + docs.length) / (1 + df.get(w)!)) + 1);
    const n = Math.hypot(...v.values()) || 1;
    for (const [w, x] of v) v.set(w, x / n);
    return v;
  });
}
const cosine = (a: Vec, b: Vec) => {
  let n = 0;
  for (const [w, x] of a) n += x * (b.get(w) ?? 0);
  return n;
};

/** Groups of articles that tell one story, in the order given. */
export function sameStories<T extends Story>(list: T[]): T[][] {
  const plainTitle = list.map((a) => bare(a.title));
  const words = plainTitle.map((t) => tokens(t));
  const asWritten = vectors(words.map((w) => [...w, ...w.slice(1).map((x, i) => `${w[i]} ${x}`)]));
  const roots = vectors(words.map((w) => w.filter((x) => !STOP.has(x)).map(stem)));
  const texts = list.map((a) => tokens(a.text.slice(0, 5000)));
  const about = vectors(texts.map((t) => t.filter((x) => !STOP.has(x)).map(stem)));
  /** Runs of 5 words: shared only when a text was copied. */
  const runs = texts.map((t) => new Set(t.length < 30 ? [] : t.slice(4).map((_, i) => t.slice(i, i + 5).join(" "))));
  const places = plainTitle.map((t) => new Set(PLACES.filter((x) => x.re.test(t)).map((x) => x.p)));
  const numbers = plainTitle.map((t) => new Set((t.match(/\d+/g) ?? []).filter((x) => !/^20\d\d$/.test(x))));
  const links = list.map((a) => address(a.link));

  const same = (i: number, j: number) => {
    if (links[i] && links[i] === links[j] && !links[i].startsWith("news.google.")) return true;
    const days = Math.abs(Date.parse(list[i].date) - Date.parse(list[j].date)) / 86400_000;
    if (days > 4) return false;
    if (plainTitle[i] === plainTitle[j] && words[i].length > 3) return true;
    const title = cosine(asWritten[i], asWritten[j]);
    if (title > 0.8) return !apart(numbers[i], numbers[j]) && !apart(places[i], places[j]);
    const root = cosine(roots[i], roots[j]);
    // Copied: most of the shorter text is in the other. (Two pages of one site can share its fixed sentences.)
    const [small, big] = runs[i].size < runs[j].size ? [runs[i], runs[j]] : [runs[j], runs[i]];
    if (small.size > 25 && (list[i].source !== list[j].source || root > 0.2)) {
      let n = 0;
      for (const r of small) if (big.has(r)) n++;
      if (n / small.size > 0.55) return true;
    }
    if (apart(numbers[i], numbers[j]) || apart(places[i], places[j])) return false;
    if (title > 0.5) return true;
    // Told again in other words: titles and texts speak of the same things, within two days.
    return days <= 2 && texts[i].length > 40 && texts[j].length > 40 && root > 0.3 && cosine(about[i], about[j]) > 0.5;
  };

  const groups: number[][] = [];
  list.forEach((_, i) => {
    const g = groups.find((g) => g.some((j) => same(j, i)));
    if (g) g.push(i);
    else groups.push([i]);
  });
  return groups.map((g) => g.map((i) => list[i]));
}
