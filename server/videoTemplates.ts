/** The designs of the videos, and how Nabih chooses one from what the user asks. The drawing is in viewer/video.ts. */
export interface VideoTemplate {
  /** When to use it: read by the model. */
  use: string;
  /** Scenes that suit it, in order. */
  scenes: string;
  /** Words of a request that call for it. */
  re: RegExp;
  /** Its own name in a request ("news template", "قالب رسمي"). */
  name: RegExp;
  background: string;
  text_color: string;
  accent: string;
  second: string;
  font: string;
  format?: string;
}

/** Latin words, and Arabic ones at the beginning of a word (with ال, و, ب, ل): "عيد" is not in "سعيد". */
const words = (latin: RegExp, arabic: string) => new RegExp(`${latin.source}|(?<![\\u0621-\\u064a])(?:[وفبلك]|[وفبك]?ال|لل)?(?:${arabic})`, "i");

export const VIDEO_TEMPLATES: Record<string, VideoTemplate> = {
  event: {
    use: "invitation, ceremony, inauguration, feast, congratulations",
    scenes: "title (the occasion), text (the invitation), number (the date), text (place and time), title (closing words)",
    re: words(/\b(invit\w*|ceremon\w*|c[ée]r[ée]monie|celebrat\w*|inaugurat\w*|wedding|mariage|congratulat\w*|f[ée]licitations?|f[êe]te|anniversa\w*|birthday|gala|eid|ramadan)\b/i, "دعوة|حفل|احتفال|تدشين|افتتاح|تهنئة|تهاني|زفاف|عرس(?![\\u0621-\\u064a])|عيد(?![\\u0621-\\u064a])|رمضان|تكريم"),
    name: /event|invitation|gold|دعوة|مناسبات?|ذهبي/i,
    background: "#3d0f1c", text_color: "#f8ecd2", accent: "#dcb25f", second: "#f3dca6", font: "Amiri",
  },
  news: {
    use: "news, press, announcements, urgent information",
    scenes: "title (the headline), image (the PHOTO of the news: never a map) or text (the facts), number, bullets (what to know), text (source and date)",
    re: words(/\b(news|breaking|headlines?|press|actualit[ée]s?|infos|flash|communiqu[ée]|journal)\b/i, "خبر(?![\\u0621-\\u064a])|[اأ]خبار|عاجل|بلاغ|نشرة|مستجدات|صحاف"),
    name: /news|journal|tv|[اأ]خبار|نشرة/i,
    background: "#e3e2df", text_color: "#15160f", accent: "#f0592a", second: "#1c1d0c", font: "IBM Plex Sans Arabic",
  },
  social: {
    use: "short and lively, for Instagram, TikTok, Facebook, WhatsApp status; adverts",
    scenes: "title (a few strong words), text (one short sentence), number, image, title (what to do now); 5 scenes at most",
    re: words(/\b(reels?|tik ?tok|insta(gram)?|story|stories|shorts?|facebook|whats ?app|snap(chat)?|promo\w*|advert\w*|ads?|pub(licit[ée])?|teaser|viral)\b/i, "ريل|ريلز|ستوري|تيك ?توك|انستغرام|انستا|فيسبوك|واتساب|إعلان|اشهار|إشهار|ترويج"),
    name: /social|reel|story|سوشيال|ريلز/i,
    background: "#5a1fd1", text_color: "#ffffff", accent: "#ffd23f", second: "#ff4f8b", font: "Alexandria", format: "9:16",
  },
  explain: {
    use: "how to do something, a procedure, steps, awareness, teaching",
    scenes: "title (the question), text (why), bullets (the steps, numbered by themselves), text (advice), title (summary)",
    re: words(/\b(how (to|do|does)|explain\w*|tutorial|steps?|guide|teach\w*|lesson|course|awareness|procedure|comment (faire|obtenir)|expliqu\w*|[ée]tapes?|sensibilis\w*|cours|le[çc]on)\b/i, "اشرح|شرح|كيفية|كيفاش|خطوات|مسطرة|مساطر|توعية|تحسيس|درس(?![\\u0621-\\u064a])|تعليم|وثائق المطلوبة"),
    name: /explain|tutorial|school|شرح|تعليمي/i,
    background: "#fffdf5", text_color: "#1d2733", accent: "#2563eb", second: "#ffc94d", font: "Tajawal",
  },
  heritage: {
    use: "places, tourism, culture, history, nature, photos",
    scenes: "title (the place), image (photo) with a line of text, text (its story), image, number, title",
    re: words(/\b(touris\w*|heritage|histor\w*|cultur\w*|patrimoine|nature|landscapes?|paysages?|travel|voyage|moussem|festival|photos?|kasbah|zaou?ia)\b/i, "سياح|تراث|(?<!ب)تاريخ(?! *(?:اليوم|\\d))|ثقاف|موسم|طبيعة|مناظر|زاوية|قصبة|صور"),
    name: /heritage|tourism|culture|تراث|سياح/i,
    background: "#24130c", text_color: "#fbeedb", accent: "#e39a45", second: "#b4532a", font: "Amiri",
  },
  data: {
    use: "figures, statistics, elections, budget, comparisons, charts",
    scenes: "title, number (the main figure; the numbers are also announced on the title), chart (bar, with text = its message), chart (pie or line), bullets (what it means, each \"Title: text\")",
    re: words(/\b(stat\w*|figures?|numbers?|chiffres?|gdp|pib|econom\w*|[ée]conom\w*|inflation|unemployment|ch[ôo]mage|data|donn[ée]es|elections?|[ée]lections?|votes?|budget|population|compar\w*|kpis?|charts?|graph\w*|excel|xlsx|results?|r[ée]sultats?)\b/i, "الناتج|اقتصاد|التضخم|البطالة|إحصا|احصا|أرقام|ارقام|معطيات|انتخابات|أصوات|ميزانية|سكان|مقارنة|(?<!بال)نسبة|نسب(?![\\u0621-\\u064a])|نتائج|مبيان"),
    name: /data|stats?|dashboard|إحصائي|بيانات|[اأ]رقام/i,
    background: "#fbf8f4", text_color: "#333333", accent: "#5c8276", second: "#dfe8e3", font: "Alexandria",
  },
  official: {
    use: "administration, reports, projects, meetings, presentation of an organisation or a service",
    scenes: "title (subject and service), text (context), bullets (main points), number or chart, image (map), title (closing)",
    re: words(/\b(official|report|project\w*|meeting|administrat\w*|presentation|officiel\w*|rapport|projets?|r[ée]union|bilan)\b/i, "رسمي|تقرير|مشروع|مشاريع|اجتماع|حصيلة|عرض|مبادرة"),
    name: /official|formal|officiel|رسمي|إداري/i,
    background: "#fbf9f3", text_color: "#14302a", accent: "#0b6b4f", second: "#b98f3a", font: "Cairo",
  },
  nabih: {
    use: "anything else (Nabih's own look: sand and orange)",
    scenes: "title, text, bullets, number, chart, image, title",
    re: /$^/,
    name: /\bnabih\b|sand|default/i,
    background: "#e4d7ca", text_color: "#2e2312", accent: "#f2551f", second: "#00929a", font: "",
  },
};
/** Those the model chooses from. */
export const TEMPLATE_NAMES = Object.keys(VIDEO_TEMPLATES);

const ASKED = /(?:\b(?:templates?|styles?|design|look|theme|mod[èe]le)\b|قالب|ستايل|تصميم|شكل)/i;
/** The template named by the user: "with the news template", "بقالب رسمي". */
export function namedTemplate(question: string): string | null {
  const m = ASKED.exec(question);
  if (!m) return null;
  const near = question.slice(Math.max(0, m.index - 24), m.index + m[0].length + 24);
  return TEMPLATE_NAMES.find((n) => VIDEO_TEMPLATES[n].name.test(near)) ?? null;
}

/** The template the words of a request call for, or null. */
export function askedTemplate(question: string): string | null {
  const q = question.replace(/\b(make|create|give|a|an|the|me|of|video|vid[ée]o|mp4|clip)\b|فيديو/gi, " ");
  return namedTemplate(question) ?? TEMPLATE_NAMES.find((n) => VIDEO_TEMPLATES[n].re.test(q)) ?? null;
}

/** The template for a request; without a word that says it, from what the scenes are. */
export function chooseTemplate(question: string, scenes: Array<Record<string, any>> = [], format = ""): string {
  const asked = askedTemplate(question);
  if (asked) return asked;
  if (format === "9:16") return "social";
  const n = scenes.length || 1;
  const of = (...t: string[]) => scenes.filter((s) => t.includes(String(s?.type))).length / n;
  if (of("chart", "number") >= 0.4) return "data";
  if (of("image") >= 0.5) return "heritage";
  return "nabih";
}

/** A video for the phone. */
export const TALL_RE = /\b(reels?|tik ?tok|story|stories|shorts?|status|vertical\w*|portrait|phone|mobile|9:16)\b|ريل|ستوري|تيك ?توك|عمودي|للهاتف|حالة واتساب/i;

/** "without music", « sans musique », "بلا موسيقى": the video stays silent. */
export const SILENT_RE = /\b(no|without|remove|mute|delete|w\/o)( the| any)? ?(music|sounds?|audio)\b|\b(silent|muted)\b|\b(sans|enl[eè]ve[rz]?|supprime[rz]?|coupe[rz]?)( la| le| l['’]| de)? ?(musique|sons?|audio)\b|(بدون|بلا|دون|من غير|حيد|شيل|احذف|أزل|حذف|إزالة)( ما)? ?(ال)?(موسيقى|موسيقا|صوت)|صامت/i;
/** The music of the video just made: "add the music", « ajoute la musique », "زيد الموسيقى". */
export const MUSIC_RE = /\b(music|musique|soundtrack)\b|موسيقى|موسيقا/i;
