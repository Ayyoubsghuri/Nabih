/**
 * The model uses its tools well when told which one to use, but often forgets on its own.
 * toolPlan() reads the request and names the tools it needs; the hint is added to the question,
 * and the agent loop reminds the model once if it answers without using any of them.
 */
import { ADDRESS, budgetOf, isShopping, manySites, shopWords, sitesAsked } from "./shopAsk.ts";
import { ARCHIVE_RE, SMALLER_RE, TURN_RE } from "./archiveWords.ts";
import { AUDIO_RE } from "./audio.ts";
import { CLI } from "./config.ts";
import { acronymHints } from "./acronyms.ts";
import { splitInto } from "./splitAsk.ts";
import { MUSIC_RE, SILENT_RE, VIDEO_TEMPLATES, chooseTemplate, namedTemplate } from "./videoTemplates.ts";
import { MAIL_RE, hasMail } from "./mail.ts";
import { ALOUD_RE, SCHEDULE_RE, WATCH_RE } from "./extras.ts";
import { layerNames } from "./gis.ts";
import { normValue } from "./files.ts";

export interface ToolPlan {
  /** Tools the request needs (any of them counts as "used a tool"). */
  tools: string[];
  /** Instruction added to the user's message. */
  hint: string;
}

const has = (re: RegExp, t: string) => re.test(t);

export const WEB_RE = /\b(browser|scrap(e|es|ing|er|per|e?r)|crawl|navigateur|website|web ?site|web ?page|internet|online|en ligne|google|sur le web|on the web|search the web|url|browse|surf)\b|https?:\/\/|\bwww\.|(^|\s)[\w-]+\.(ma|com|org|net|gov|fr)\b|متصفح|الانترنت|الإنترنت|انترنت|إنترنت|موقع إلكتروني|موقع الكتروني|الموقع|كوكل|جوجل|غوغل|الويب|\b(exchange rate|taux de change|prayer times?|youtube|facebook|instagram|linkedin|wikipedia|avito|jumia|amazon|scroll|web|pages? web|link|lien|download|t[ée]l[ée]charge\w*|weather|m[ée]t[ée]o)\b|يوتيوب|أوقات الصلاة|مواقيت الصلاة|سعر الصرف|تعليقات|فيسبوك|فايسبوك|انستغرام|ويكيبيديا|أفيتو|افيتو|جوميا|حمّل|تحميل|الطقس|أحوال الطقس|صفحة ويب|رابط/i;
export const NEWS_RE = /\b(news(paper)?s?|press|headlines?|actualit[ée]s?|presse|journal|journaux|hespress|delon|akhbar|ak5bar|jarida)\b|(^|[\s«"'وبلفك])(ال)?[اأ]?خبار|مستجدات|(^|[\s«"'وبلفك])(ال)?(جريدة|جرائد|صحافة|صحف)|هسبريس|ديلون/i;
/** Asked without a verb: "a 3 minute video about…", « vidéo de 3 minutes sur… ». */
const VIDEO_OF = /^\s*(?:(?:an?|une?)\s+)?(?:(?:\d+[\w-]*|short|long|detailed|minutes?|seconds?|min|sec|grande|courte|longue|petite)\s+){0,3}(?:video|vid[ée]o|فيديو)\s.{0,30}?(?<!\p{L})(?<!say )(?:about|sur|على|عن|حول)\s/iu;
export const VIDEO_RE = /\b(video|vid[ée]o|clip|mp4|reel|motion)s?\b|فيديو|ڤيديو|فيديوهات|شريط مصور/i;
/** A video of the user to work on: ffmpeg does it. */
const FILM_DO = /\b(cut|trim|crop|split|join|merge|concat\w*|combine|compress\w*|smaller|shrink|convert\w*|rotate|flip|speed|slow\w*|faster|reverse|resize|extract|frames?|gif|subtitles?|captions?|burn|watermark|logo|mute|blur|loop|coup\w*|d[ée]coup\w*|fusionn\w*|r[ée]dui\w*|all[ée]g\w*|tourne\w*|pivote\w*|acc[ée]l[èée]r\w*|ralenti\w*|incrust\w*|sous[- ]titres?|filigrane)\b|قص|قطع|قسم|دمج|جمع|ضغط|صغر|صغّر|حول|حوّل|دور|سرع|سرّع|بطئ|ترجمة|شعار|لوغو/i;
const FILM_FILE = /\.(mp4|m4v|mov|mkv|webm|avi|3gp|wmv|mpg)\b/i;
export const FFMPEG_RE = /\bff(mpeg|probe)\b/i;
/** `text` with the notes of the attachments, or not. */
export const filmWork = (text: string) => FFMPEG_RE.test(text) || (FILM_DO.test(text.replace(/\[[^\]]*\]/g, " ")) && (FILM_FILE.test(text) || /\b(this|these|my|the|two|both|ce|cette|ces|ma|mes|la|les|deux) (vid[ée]os?|films?|clips?)\b|(هاد|هذا|هذه|هاذ) ?(ال)?(فيديو|فيديوهات)/i.test(text)));
/** What is said in it is needed too. */
export const SAID_RE = /transcri|subtitle|caption|sous[- ]titre|\b(said|says|speech|summar\w*|r[ée]sum\w*|translat\w*|tradui\w*|report|rapport|who|what)\b|فرغ|فرّغ|تفريغ|كتب|لخص|ترجم|تقرير|شنو|ماذا/i;
/** The same steps many times on a website. */
export const AUTOMATE_RE = /\b(automat\w*|playwright|selenium)\b|أتمت|اتمت|\b(each|every|all( the)?|chaque|toutes les|\d{2,}) (pages?|rows?|lines?|products?|links?|results?|lignes?|produits?|liens?)\b.{0,80}\b(site|website|web|form|formulaire|https?|www)|\b(site|website|web|form|formulaire|https?|www)\b.{0,120}\b(for each|each row|every row|pour chaque|all (the )?pages|toutes les pages)\b|(كل|جميع) (ال)?(صفحات|صفحة|سطر|الصفوف).{0,60}(موقع|سيت|استمارة)/i;
/** Map data of the user: layers, coordinates, GIS files. */
/** A video of this is a map. */
export const MAP_RE = /\b(maps?|cartes?( g[ée]ographique)?|itin[ée]raires?|routes?|trip|journey|flights?|trajet|parcours|voyage de|travel(s|ing|ling)? from)\b|خريطة|خرائط|الخريطة|مسار|رحلة/i;
export const GIS_RE = /\b(gis|sig|geo ?json|topojson|kml|kmz|gpx|shape ?files?|shp|gpkg|geo ?packages?|qgis|arcgis|layers?|couches?|gps|coordinates?|coordonn[ée]es|lat(itude)?s?|lon(gitude)?s?|lambert|utm|geo ?data|map data|donn[ée]es g[ée]ographiques|points? (on|in|sur)( the| la)? (map|carte))\b|\.(geojson|kml|kmz|gpx|shp|gpkg)\b|طبقة|طبقات|الطبقات|إحداثيات|احداثيات|الإحداثيات|الاحداثيات|خط (ال)?(طول|عرض)|نظم المعلومات الجغرافية|معطيات جغرافية|بيانات جغرافية|(نقط|مواقع) (على|ف|في) ?ال?خريطة/i;
export const DASH_RE = /\b(dash ?boards?|tableau de bord|kpis?|overview)\b|لوحة (ال)?(قيادة|تحكم|معلومات|مؤشرات)|مؤشرات/i;
const WORD = /\b(word|docx|letter|lettre|report|rapport|memo|note de service|courrier|document)\b|وورد|رسالة|مراسلة|تقرير|مذكرة|وثيقة|طلب خطي/i;
/** Lines around the cells of a table. */
const BORDERS = /\bborders?\b|\bbordures?\b|\bgrid ?lines?\b|\bquadrillage\b|(ال)?حدود.{0,20}جدول|إطار|اطار/i;
const EXCEL = /\b(excel|xlsx|spreadsheet|sheet|tableau|classeur|csv)\b|اكسل|إكسل|اكسيل|جدول/i;
const CHART = /\b(chart|graph|graphique|diagramme|histogramme|plot|camembert|pie)\b|مبيان|رسم بياني|مخطط|منحنى/i;
const OTHERFILE = /\b(word|docx|power ?point|pptx|slides?|pdf|excel|xlsx|report|rapport)\b|وورد|بوربوينت|عرض تقديمي|تقرير|اكسل|إكسل/i;
const MAKE = /(?:^|[\s،.])قاد[يو]?(?=\s)|\b[g9]ad+i? l[iy]+a?\b|اصنع|صنع|سوي|جهز|جهّز|\b(make|create|generate|write|draft|prepare|build|give|export|save|fais|faire|cr[ée]e|g[ée]n[èe]re|r[ée]dige|pr[ée]pare|donne|exporte|enregistre|dir l[iy]a|dirl[iy]a?|sawe?b|sayb|bghit|3tini)\b|اكتب|أكتب|انشئ|أنشئ|حضر|حضّر|اعمل|دير|ديري|صاوب|اعطني|أعطني|عطيني|بغيت|اريد|أريد|خرج/i;
const CALC = /\d\s*[-+*/x×÷^%]\s*\d|\b(calculate|compute|calcule|calculer|combien font|sum of|average of|percentage|pourcentage|moyenne)\b|احسب|حساب|نسبة مئوية|المعدل|المتوسط/i;
const FILE_OPS = /\b(split|filter|merge|sort|group|sum|total|compare|clean|pivot|count|duplicates?|doublons?|join)\b|قسم|قسّم|صفي|فرز|ادمج|دمج|رتب|مجموع|احسب|قارن|نظف|عدد|تكرار/i;
const LETTER = /\b(letter|lettre|courrier|correspondance|correspondence|envoi|bordereau)\b|رسالة|مراسلة|ارسالية|إرسالية|كتاب موجه/i;
const ORGCHART = /\b(organigramme|org ?chart|organisation chart|organization chart|diagram)\b|الهيكل التنظيمي|هيكل تنظيمي|شجرة|ارسم .*تسلسل|رسم .*تسلسل/i;
const ACRONYM = /\b(acronym|sigle|abr[ée]viation|stands for|signifie|veut dire|meaning of)\b|اختصار|مختصر|ماذا يعني|ما معنى|شنو كتعني|اش كتعني/i;
const JOIN = /\b(join|jointure|vlookup|recherchev|lookup|match|associer|rapprocher|merge .* by|fusionner .* par)\b|حسب العمود|عن طريق العمود|بنفس العمود|ربط|اربط|وصل بين|دمج .* حسب/i;
const PIVOT = /\b(pivot|crois[ée]|tcd)\b|جدول محوري|جدول مقاطع/i;
const PDFOPS = /\b(merge|fusionner|combine|split|s[ée]parer|d[ée]couper|extract|extraire|rotat\w*|sideways|upright|upside down|straighten|redress\w*|pivoter|tourner|watermark|filigrane|page numbers?|num[ée]ro(s|ter)? de page)\b|دمج|قسم|استخرج|تدوير|دوّر|اقلب|مقلوب|علامة مائية|ترقيم/i;
const CONVERT = /\b(convert|conversion|convertir|transformer en|to pdf|en pdf|to word|en word|to excel|en excel|export (as|to))\b|حول|حوّل|تحويل|صيغة/i;
const TEMPLATE = /\b(template|mod[èe]le|publipostage|mail ?merge|placeholders?)\b|نموذج|قالب|دمج المراسلات/i;
/** Pictures wanted. */
export const PICTURE_RE = /\.(png|jpe?g|webp|svg|gif)\b|\b(images?|photos?|pictures?|pics?|illustrat\w*|tsa?w[ie]ra?|tsawer)\b|صور(?!\p{L})|صورة|الصور/iu;
/** Work on a photo itself. */
export const PHOTO_RE = /(remove|delete|take off|cut ?out|change|replace|erase|enl[eè]ve\w*|supprime\w*|retire\w*|d[ée]tour\w*|chang\w*).{0,40}(background|arri[èe]re[- ]plan|fond)\b.{0,60}(photos?|pictures?|images?|\.(png|jpe?g|webp))|(photos?|pictures?|images?|\.(png|jpe?g|webp)).{0,60}(remove|delete|cut ?out|without|sans|enl[eè]ve\w*|supprime\w*|white|blanc).{0,30}(background|arri[èe]re[- ]plan|fond)\b|\b(upscale|enlarge|agrandi\w*|crop|recadre\w*|resize|redimension\w*|rotate|tourne\w*|sharpen|unblur|deblur|black and white|noir et blanc)\b.{0,60}(photos?|pictures?|images?|\.(png|jpe?g|webp))|\b(photo d'identit[ée]|id photo|passport photo)\b|خلفية (ال)?(صورة|صور)|(صورة|الصورة|الصور).{0,40}(خلفية|الخلفية|شفاف)|(كبر|كبّر|قص|دوّر|صغر).{0,20}(ال)?صور|صورة (ال)?(هوية|بطاقة)|\b(erase|remove|delete|take out|efface\w*|enl[eè]ve\w*|supprime\w*|retire\w*)\b.{1,60}\b(from|in|on|of|de|dans|sur)\b.{0,14}\b(photos?|pictures?|image)\b|\b(colou?ri[sz]e\w*|denoise|restore|restaure\w*|grain\w*|noisy|blurr\w*|flou\w*)\b.{0,50}\b(photos?|pictures?|images?)\b|\b(photos?|pictures?|images?)\b.{0,40}\b(colou?ri[sz]e\w*|grain\w*|noisy|blurr\w*|flou\w*|less noise|in colou?rs?|en couleurs?)\b|(امسح|احذف|حيد|حيّد|شيل|زول).{1,40}(من|ف|في) ?(ال)?(صورة|تصويرة)|(لون|لوّن).{0,15}(ال)?(صورة|تصويرة)|(ال)?(صورة|تصويرة).{0,20}(ضبابية|مضببة|قديمة|بالألوان)/iu;
export const EDITWORD = /\b(edit|modify|modifier|change|replace|remplace[rz]?|corrige[rz]?|update|mettre? à jour|ajoute[rz]?|add|delete|supprime[rz]?|colou?r|couleur|highlight)\b|عدل|عدّل|غير|غيّر|استبدل|بدل|بدّل|صحح|حدث|زيد|أضف|اضف|احذف|حيد|لون|ابرز|أبرز/i;
const PPT = /\b(power ?point|pptx|slides?|diapo\w*|pr[ée]sentation)\b|عرض تقديمي|شرائح|بوربوينت/i;
/** A new presentation is asked. */
export const wantsDeck = (t: string) => PPT.test(t) && MAKE.test(t);
const BOARD = /\b(boards?|canvas|whiteboard|mind[- ]?maps?|brain ?storm\w*|carte mentale|tableau blanc)\b|سبورة|خريطة ذهنية|خرائط ذهنية|لوحة الأفكار/i;
const DIAGRAM = /\b(flow ?chart|logigramme|diagramme de flux|proc[ée]dure|workflow|process diagram)\b|مسطرة|سير العمل|خطوات .*رسم|رسم .*خطوات|مخطط انسيابي/i;
const SEARCH = /\b(search|find|cherche[rz]?|trouve[rz]?|where is|o[uù] est)\b.*\b(files?|fichiers?|documents?)\b|ابحث|بحث في الملفات|فين كاين|أين يوجد/i;
const REMEMBER = /\b(remember|retiens|souviens|m[ée]morise|forget|oublie)\b|تذكر|احفظ هذا|انس|انسى/i;
const URL_RE = /https?:\/\/[^\s«»"'<>]+|\b(?:www\.)?[a-z0-9][\w-]*(?:\.[a-z0-9][\w-]*)*\.(?:ma|com|org|net|gov|fr|io|info|tv|edu|eu|int|co|dev|app|ai)\b(?:\/[^\s«»"'<>]*)?/i;
const SCRAPE = /\b(scrap\w*|crawl\w*|extract|extraire|data|donn[ée]es|list of|liste|all the|tous les|toutes les|prices?|prix|contacts?|emails?|excel|xlsx|csv|table(au)?)\b|استخرج|جمع|اجمع|لائحة|قائمة|أسعار|اسعار|الأثمنة|أثمنة|معطيات|بيانات|اكسل|إكسل|جدول/i;
const DOWNLOAD = /\b(download\w*|t[ée]l[ée]charge\w*|save the (pdf|file|image)s?)\b|حمّل|حمل|تحميل|نزّل|نزل/i;
const USE = /\b(open|click|scroll|type|fill|log ?in|sign in|play|watch|go to|navigate|book|register|browser|ouvre|clique\w*|remplis?|joue|lance|va sur|connecte\w*)\b|افتح|حل |دخل|ادخل|اضغط|كليكي|عمر|املأ|شغل|خدم|لعب|سجل|هبط|سير ل/i;
/** "search inside this website for…", "cherche dans le site…", "قلب داخل الموقع". */
const IN_SITE = /\b(search\w*|look\w*|find|dig|explore|go|cherche\w*|recherche\w*|trouve\w*|fouille\w*)\b.{0,40}\b(deep\w*|inside|within|whole|entire|all over|en profondeur|[àa] l'int[ée]rieur|tout le|dans le|dans ce|in (this|the|that))\b.{0,30}\b(web ?)?(site|page|pages)\b|\bdeep (search|dive)\b|(ابحث|بحث|قلب|قلّب|فتش|لقى|لقا).{0,30}(داخل|وسط|فداخل|في|ف)\s?(هاد |هذا |ال)*(موقع|سيت|الموقع|السيت)/i;
const CLI_FILES = /\b(files?|folder|fichiers?|dossier|pdf|xlsx?|csv|docx?)\b|ملف|مجلد/i;
/** Which of the web tools fits the request. */
function webPlan(t: string): [string[], string] {
  if (isShopping(t) && !ADDRESS.test(t) && !YOUTUBE.test(t)) {
    const b = budgetOf(t), n = sitesAsked(t);
    return [["web_scrape", "web_read"], `ONE call of web_scrape with search = "${shopWords(t)}" (the thing alone, as the shops write it), what = products${b.max ? `, max_price = ${b.max}` : ""}${b.min ? `, min_price = ${b.min}` : ""}${n ? `, sites = ${n}` : ""}: it finds the shops, opens each one and the pages of the products. Do not ask which websites. Then answer with a table: product, price, site, link`];
  }
  if (manySites(t) && !YOUTUBE.test(t) && !has(DOWNLOAD, t)) return [["web_search", "web_read"], `ONE call of web_search with sites = ${sitesAsked(t) || 8}: it opens that many different websites and goes inside them. Do not ask which websites. Answer from what their pages say, with the address of each; read more of one with web_read`];
  if (YOUTUBE.test(t)) return [["youtube", "browser_do"], "use the tool youtube, ONE call: action play (query or url), search, details (url or query, comments = how many, to_excel = true for an Excel file) or transcript"];
  if (/\b(weather|m[ée]t[ée]o|exchange rate|taux de change|prayer times?)\b|الطقس|سعر الصرف|أوقات الصلاة|مواقيت الصلاة/i.test(t)) return [["live_info", "web_search"], "get it with live_info (weather, exchange, prayer_times)"];
  if (/\b(comments?|commentaires?|reviews?|avis)\b|تعليقات|التعليقات/i.test(t)) return [["web_scrape", "browser_open", "browser_do"], "take the comments with web_scrape (urls, what = comments): it makes the Excel file"];
  const url = has(URL_RE, t);
  if (IN_SITE.test(t) && !has(DOWNLOAD, t) && !has(EXCEL, t)) return [["search_site", "web_read", "web_search"], "ONE call of search_site (site = its address, empty = the page now open; query = the words that matter, in the language of the site; also = other words for it): it goes through the site by itself, several levels down. Then answer from what it gives, with the address of the page"];
  if (has(DOWNLOAD, t)) return [["web_download", "web_search", "browser_open"], url ? "save the files with web_download (page = the address and match = pdf / xlsx…, or url = the file itself)" : "find the page with web_search, then save the files with web_download (page + match, or url)"];
  if (has(SCRAPE, t) && !/\b(fill|remplis?|click|clique)\b|املأ|اضغط/i.test(t)) return [["web_scrape", "web_search", "browser_open"], url ? "take the data with web_scrape (urls = the address; pages = how many pages; details = true for what each row's page says)" : "ONE call of web_scrape with search = the words to look for (for prices also what = products): it finds the websites, opens each one and its next pages, and makes the Excel file. Do not type the data yourself, and do not ask which fields"];
  if (has(USE, t)) return [["browser_open", "browser_do", "web_search"], "open the page with browser_open, then do the whole task with browser_do: several steps in one call, target = the words on the button or field"];
  if (url) return [["web_read", "browser_open"], "read the page with web_read (several addresses in one call); browser_open only if the user must see or use it"];
  return [["web_search", "web_read"], "search with web_search: it already reads the first pages; answer from them, or read others with web_read"];
}

/** A song or a video to play, said without the name of the site; not a file, a game or a program. */
const PLAY = /^(?:(?:please|pls|hey|ok|nabih|can you|could you|s'il te pla[iî]t|stp|peux[- ]tu|عافاك|من فضلك|بغيت)[\s,،]+)*(?:play|listen to|put on|joue[rz]?|[ée]coute[rz]?|mets?(?= (?:moi |la |une |de la )*(?:chanson|musique))|شغ[ّ]?ل|سم[ّ]?عني|خد[ّ]?م)(?:\s+(?:me|moi|ليا|لي))?\s+(\S.*)$/iu;
/** "Write a comment nice video": words for the page on the screen, not a video to make. */
export const REMARK_ASK = /\b(?:write|post|leave|add|put|type|drop|[ée]cri[st]|[ée]crire|ajoute[rz]?|laisse[rz]?|mets)\b.{0,25}\b(?:comments?|commentaires?)\b|^\W*(?:please\W+)?comment\b(?!aire)(?! (?:faire|est|on|je|tu|ça|ca|puis|peut)\b)|(?:ا?كتب|حط|دير|خلي|ضع|[أا]ضف|زيد).{0,20}(?:تعليق|كومنط|كومنت)|^\W*علّ?ق(?!\p{L})/iu;
/** "دير weekend starboy": "do" and a name in Latin letters, nothing of the screen or of a file. One word alone can be anything. */
const DO_PLAY = /^(?:(?:عافاك|من فضلك)[\s,،]+)*دير(?:\s+(?:ليا|لي))?\s+([a-zà-ÿ0-9][a-zà-ÿ0-9'’&.,-]*(?:\s+[a-zà-ÿ0-9'’&.,()-]+)+)[.!?]*$/iu;
const NO_SONG = /\b(full|screen\w*|zoom|search|recherche|refresh|scroll|excel|word|pdf|power ?point|pptx?|docx?|xlsx?|csv|copy|paste|copi\w*|coll\w*|mail|e-?mail|message|table\w*|total\w*|sum|somme|download|upload|update|install\w*|tab|page|pause|stop|next|previous|log ?(in|out)|sign|click|open|close|save|print|imprim\w*|folder|dossier|document|report|rapport|sheet|graph\w*|chart|color|colou?r|bold|border\w*|font|size|test|backup|wifi|bluetooth|volume|mute|dark|mode|window\w*|google|chrome|analy\w*|summary|r[ée]sum\w*|translat\w*|traduc\w*)\b/i;
export const playsSong = (t: string) => {
  const named = DO_PLAY.exec(t.trim())?.[1];
  if (named && named.length < 80 && !NO_SONG.test(named) && /[a-z]{3}/i.test(named)) return true;
  const what = PLAY.exec(t.trim())?.[1] ?? "";
  return what.length > 1 && what.length < 120 && !/\.\w{2,4}\b|\b(games?|jeux?|chess|cards?|roles?|r[ôo]le|with (me|it)|app|program(me)?|file|fichier|slides?|recording)\b|لعب|برنامج|تطبيق|ملف|تسجيل|الحاسوب|البيسي/iu.test(what) && !/^(it|this|that|the (first|second|next|last|other) (one)?|ça|le|la|هاد|هذا|هادي)[.!?]*$/i.test(what);
};
const YOUTUBE = /\byou ?tube\b|youtu\.be|يوتيوب/i;
/** "Open Chrome and play …": what to play. */
const IN_BROWSER = /^(?:(?:please|can you|could you|nabih|svp|عافاك|من فضلك)[\s,،]+)*(?:open|launch|start|ouvre[zr]?|lance[zr]?|افتح|حل|فتح)\s+(?:up |my |the |mon |le |ليا |لي )*(?:(?:google )?chrome|(?:microsoft |ms )?edge|firefox|brave|opera|browser|navigateur|كروم|(?:ال)?متصفح)\s*(?:,|،|and then|and|then|et puis|et|puis|و)?\s*((?:play|listen to|put on|joue[rz]?|[ée]coute[rz]?|mets?|شغ[ّ]?ل|سم[ّ]?عني|خد[ّ]?م)(?!\p{L}).*)$/iu;
export const playsInBrowser = (t: string) => {
  const what = IN_BROWSER.exec(t.trim())?.[1];
  return what && playsSong(what.replace(/\s+(?:in|on|from|sur|dans|في|ف|من)\s*(?:you ?tube|اليوتيوب|يوتيوب)[.!]*$/i, "")) ? (PLAY.exec(what.replace(/\s+(?:in|on|from|sur|dans|في|ف|من)\s*(?:you ?tube|اليوتيوب|يوتيوب)[.!]*$/i, "")) ?? DO_PLAY.exec(what.replace(/\s+(?:in|on|from|sur|dans|في|ف|من)\s*(?:you ?tube|اليوتيوب|يوتيوب)[.!]*$/i, "")))?.[1] ?? null : null;
};
/** A request about YouTube that says all that is needed: one call of the youtube tool. */
function directYoutube(t: string, page: string): Direct | null {
  const link = /https?:\/\/\S*youtu\S+/i.exec(t)?.[0];
  const video = /[?&]v=|youtu\.be\/|\/shorts\//;
  const onVideo = /youtu/.test(page) && video.test(page);
  const comments = /\b(comments?|commentaires?)\b|تعليق/i.test(t);
  const facts = /\b(details?|d[ée]tails?|infos?|information|informations|data|description)\b|تفاصيل|معلومات|معطيات/i.test(t);
  if ((link && video.test(link)) || (onVideo && !link && /\b(this|the|that|cette|la|ce) (video|vid[ée]o|song|clip)\b|\b(comments?|commentaires?)\b|هاد الفيديو|هذا الفيديو|الفيديو|تعليق/i.test(t))) {
    const url = link && video.test(link) ? link.replace(/[)\].,،]+$/, "") : page;
    if (/\b(transcript|transcription|subtitles?|sous-titres|what (is|does) (he|she|it|they) sa\w+|summar\w+|r[ée]sum\w+)\b|لخص|ملخص|تلخيص|فرّغ|تفريغ/i.test(t)) return { name: "youtube", args: { action: "transcript", url }, only: false };
    if (comments || facts) {
      const n = Number(/(\d{1,3})\s*(?:\S+\s+){0,2}?(?:comments?|commentaires?|تعليق\S*)/i.exec(t)?.[1]) || (comments ? 10 : 0);
      return { name: "youtube", args: { action: "details", url, comments: n, ...(has(EXCEL, t) ? { to_excel: true } : {}) }, only: false };
    }
    if (link && /\b(play|watch|open|joue|lance|regarde|ouvre)\b|شغل|شغّل|خدم|افتح/i.test(t)) return { name: "youtube", args: { action: "play", url }, only: true };
    return null;
  }
  const song = playsInBrowser(t);
  if (song && !/\b(and|then|et|puis)\s+(get|make|save|give|tell|extract|download|open|pause|write|search|go)\b/i.test(song)) return { name: "youtube", args: { action: "play", query: song.replace(/^["«']|["»'.!]+$/g, "").trim() }, only: true };
  if (!YOUTUBE.test(t) || has(EXCEL, t) || comments || facts) return null;
  const strip = (q: string) => q.replace(/^["«']|["»']$/g, "").trim();
  const THEN = /\s*(?:,|\band\b|\bet\b|\bthen\b|\bpuis\b|و)\s*(?:play|watch|listen|start|open|joue|lance|[ée]coute|mets|(?:شغل|شغّل|خدم|افتح)(?:ه|ها|و|ليا|لي)?)(?:\s+(?:it|the|a|one|any|first|1st|top|video|song|result|la|le|premi[eè]re?|vid[ée]o|un|une|chanson|وحدة|الأول|الأولى|واحد|اول|أول|فيديو|أغنية|شي))*$/i;
  const search = /^(?:search|look|find|cherche[zr]?|recherche[zr]?|ابحث|بحث|قلب|قلّب)(?: ليا| لي)?\s+(?:inside|in|on|dans|sur|في|ف|على)?\s*(?:the\s+)?(?:you ?tube|اليوتيوب|يوتيوب)\s*(?:for|about|pour|عن|على)?\s+(.+)$/i.exec(t) ?? /^(?:search|look|find|cherche[zr]?|ابحث|قلب)(?: for| ليا| لي| عن| على)?\s+(.+?)\s+(?:in|on|inside|sur|dans|في|ف)\s*(?:you ?tube|اليوتيوب|يوتيوب)(.*)$/i.exec(t);
  if (search) {
    const all = `${search[1]}${search[2] ?? ""}`;
    const q = strip(all.replace(THEN, ""));
    // Something else follows ("and get its comments"): the model does it.
    if (!q || /\b(and|then|et|puis)\s+(get|make|save|give|tell|extract|download|fais|donne|t[ée]l[ée]charge)\b/i.test(q)) return null;
    return { name: "youtube", args: { action: THEN.test(all) ? "play" : "search", query: q }, only: true };
  }
  // "Open YouTube and play …": all of it is known, nothing to plan.
  const both = /^(?:open|go to|launch|ouvre[zr]?|va sur|lance|افتح|حل|دخل ل?)\s*(?:ليا |لي )?(?:you ?tube|اليوتيوب|يوتيوب)\s*(?:,|and|et|then|puis|و)\s*(?:play|put on|watch|listen to|joue[zr]?|mets|lance|[ée]coute|شغل|شغّل|خدم|سمعني)(?: ليا| لي| me)?\s+(.+)$/i.exec(t);
  if (both && !/\b(and|then|et|puis)\s+(get|make|save|give|tell|extract|download|open|pause|fais|donne|t[ée]l[ée]charge)\b/i.test(both[1]) && !/^(it|something|a song|any\w*|une chanson|quelque chose|شي حاجة)$/i.test(both[1].trim())) return { name: "youtube", args: { action: "play", query: strip(both[1]) }, only: true };
  const play = /^(?:play|watch|listen to|joue|lance|mets|[ée]coute|شغل|شغّل|خدم|سمعني)(?: ليا| لي| me)?\s+(.+?)\s+(?:in|on|from|sur|dans|في|ف|من)\s*(?:you ?tube|اليوتيوب|يوتيوب)$/i.exec(t);
  return play ? { name: "youtube", args: { action: "play", query: strip(play[1]) }, only: true } : null;
}

/** Sites people name without their address. */
const NAMED: Array<[RegExp, string]> = [
  [/^(youtube|يوتيوب|اليوتيوب)$/i, "youtube.com"], [/^(facebook|فيسبوك|فايسبوك|الفيسبوك)$/i, "facebook.com"], [/^(google|جوجل|كوكل|غوغل)$/i, "google.com"], [/^(wikipedia|wikip[ée]dia|ويكيبيديا)$/i, "wikipedia.org"],
  [/^(hespress|هسبريس)$/i, "hespress.com"], [/^(instagram|انستغرام|انستكرام)$/i, "instagram.com"], [/^linkedin$/i, "linkedin.com"], [/^(whatsapp|واتساب)( web)?$/i, "web.whatsapp.com"], [/^(gmail|جيميل)$/i, "mail.google.com"], [/^(avito|أفيتو|افيتو)$/i, "avito.ma"], [/^(jumia|جوميا)$/i, "jumia.ma"], [/^github$/i, "github.com"],
];
export interface Direct { name: string; args: Record<string, unknown>; /** The whole request is this one action. */ only: boolean }

/**
 * Requests that say exactly what to do in the browser ("open hespress.com", "scroll down", "search the web for…"):
 * done at once, without a planning round. The model then continues, or answers.
 */
export function directWeb(question: string, page: string): Direct | null {
  const pageOpen = Boolean(page);
  const t = question.trim().replace(/[.!?؟]+$/, "").replace(/^(please|pls|svp|s'il te pla[iî]t|عافاك|عفاك|من فضلك)[ ,،]+|[ ,،]+(please|pls|svp|عافاك|عفاك|من فضلك)$/gi, "").trim();
  if (!t || t.length > 300 || t.includes("\n")) return null;
  const tube = directYoutube(t, page);
  if (tube) return tube;
  if (isShopping(t) || manySites(t)) return null; // Several sites to open, not one search.
  const OPEN = /^(?:open|go to|visit|show me|ouvre[zr]?|va sur|visite|افتح|افتحي|فتح|حل|حلّ|دخل|ادخل|سير)\s+(?:me\s+|up\s+|ليا\s+|لي\s+|ل|إلى\s+|الى\s+)?(?:(?:the|le|la|ال)?\s*(?:web ?site|web ?page|site|page|url|موقع|الموقع|صفحة|رابط)\s+(?:of\s+|de\s+|du\s+|ديال\s+)?)?/i;
  const m = OPEN.exec(t);
  if (m) {
    const rest = t.slice(m[0].length);
    const url = URL_RE.exec(rest);
    if (url && url.index <= 1 && !/\.(pdf|xlsx?|docx?|csv|zip)$/i.test(url[0])) return { name: "browser_open", args: { url: url[0].replace(/[.,،)]+$/, "") }, only: !rest.slice(url.index + url[0].length).trim() };
    const w = rest.split(/\s+(?:and|et|then|puis|و|ومن بعد)(?=\s|[\u0600-\u06FF])/)[0].trim();
    const known = NAMED.find(([re]) => re.test(w));
    // "open YouTube and play…": the youtube tool does the whole of it, better than its home page.
    if (known && known[1] === "youtube.com" && w !== rest.trim()) return null;
    if (known) return { name: "browser_open", args: { url: known[1] }, only: w === rest.trim() };
  }
  const ask = /^(?:search(?: on| in)?(?: the)? (?:web|internet|google|net|online)(?: for)?|google|search online for|(?:re)?cherche[zr]? (?:sur|dans) (?:le web|internet|google|le net)|(?:ابحث|بحث|قلب|قلّب)(?: ليا| لي)? (?:في|ف|على|فال|عبر)\s?(?:الانترنت|الإنترنت|انترنت|إنترنت|أنترنت|الأنترنت|نترنت|جوجل|كوكل|غوغل|الويب)(?: عن| على)?)[ :]+(.{3,})$/i.exec(t);
  if (ask && !has(MAKE, ask[1]) && !has(EXCEL, ask[1]) && !has(DOWNLOAD, ask[1]) && !has(NEWS_RE, ask[1])) return { name: "web_search", args: { query: ask[1].trim() }, only: false };
  if (!pageOpen) return null;
  const step = (s: Record<string, unknown>): Direct => ({ name: "browser_do", args: { steps: [s] }, only: true });
  if (/^(scroll( down)?|(go )?down|page down|d[ée]file[rz]?( vers le bas)?|descends?|هبط|هبّط|نزل|انزل|سكرول)( more| شوية| للتحت| لتحت| encore)?$/i.test(t)) return step({ do: "scroll", value: "down" });
  if (/^(scroll up|go up|page up|remonte[rz]?|طلع|اطلع)( شوية| للفوق| لفوق)?$/i.test(t)) return step({ do: "scroll", value: "up" });
  if (/^(scroll to|go to) (the )?(bottom|end)$/i.test(t)) return step({ do: "scroll", value: "bottom" });
  if (/^(scroll to|go to) (the )?top$/i.test(t)) return step({ do: "scroll", value: "top" });
  if (/^(go )?back$|^retour$|^reviens( en arri[eè]re)?$|^(رجع|ارجع)( للور| اللور| للخلف)?$/i.test(t)) return step({ do: "back" });
  if (/^(reload|refresh|actualise[rz]?|recharge[rz]?)( the page| la page)?$|^(عاود )?(حدث|حدّث|ريفريش)( الصفحة)?$/i.test(t)) return step({ do: "reload" });
  if (/^(pause|stop|mets? (en )?pause)( it| the| la| le)?( video| vid[ée]o| song| music| musique)?$|^(وقف|حبس)( الفيديو| الأغنية| الموسيقى)?$/i.test(t)) return step({ do: "pause" });
  // The sound and the place in a video or a song, in plain words.
  const media = t.replace(/^(please|svp|عافاك|من فضلك)\s+|\s+(please|svp|stp|عافاك|من فضلك)$|[.!]+$/gi, "").trim(), level = /^(?:set |put |mets? )?(?:the |le |ال)?(?:volume|son|صوت)(?: (?:to|at|à|على|في))? ?(\d{1,3}) ?%?$/i.exec(media);
  if (level) return step({ do: "volume", value: level[1] });
  if (/^(louder|(turn|volume) (it )?up|turn up the (volume|sound)|plus fort|monte[rz]? le (son|volume)|(زيد|طلع|ارفع) (في )?(ال)?صوت)$/i.test(media)) return step({ do: "volume", value: "+20" });
  if (/^(quieter|lower|softer|(turn|volume) (it )?down|turn down the (volume|sound)|moins fort|baisse[rz]? le (son|volume)|(نقص|خفض|اخفض) (من )?(ال)?صوت)$/i.test(media)) return step({ do: "volume", value: "-20" });
  if (/^(full ?screen|make it full ?screen|plein [ée]cran|ملء الشاشة|شاشة كاملة)$/i.test(media)) return step({ do: "fullscreen", value: "on" });
  const jump = /^(?:skip|forward|go forward|fast forward|avance[rz]?|قدم)(?: (?:by|de|ب))?(?: (\d{1,4}) ?(?:s|sec\w*|ثاني\S*|ثواني)?)?$/i.exec(media), rewind = /^(?:rewind|go back|recule[rz]?|رجع)(?: (?:by|de|ب))? (\d{1,4}) ?(?:s|sec\w*|ثاني\S*|ثواني)?$/i.exec(media);
  if (jump) return step({ do: "seek", value: `+${jump[1] ?? 30}` });
  if (rewind) return step({ do: "seek", value: `-${rewind[1]}` });
  // "continue" alone goes on with the work, unless a video is on.
  if (/^(continue|كمل)$/i.test(t) && !/youtu\.?be/.test(page)) return null;
  if (/^(play|resume|continue|joue|lecture|reprends?)( it| the video| la vid[ée]o)?$|^(شغل|شغّل|خدم|كمل)(ه|ها| الفيديو)?$/i.test(t)) return step({ do: "play" });
  if (/^(close|ferme[rz]?)( the| le| la)? (browser|page|site|navigateur|web ?page)$|^(سد|أغلق|اغلق) (الصفحة|المتصفح|الموقع)$/i.test(t)) return step({ do: "close" });
  const press = /^(?:click(?: on)?|press|clique[rz]?(?: sur)?|appuie sur|كليكي على|كليكي|اضغط على|اضغط|ورك على|برك على)\s+(?:the\s+|le\s+|la\s+)?["«']?(.{1,60}?)["»']?(?:\s+(?:button|link))?$/i.exec(t);
  if (press && !/\b(and|then|et|puis)\b| و/i.test(press[1])) return step({ do: "click", target: press[1] });
  return null;
}

export function toolPlan(question: string, opts: { hasFiles: boolean; lastHasFiles: boolean; hasVideo?: boolean; hasNews?: boolean; heard?: boolean; geo?: string[]; off?: Set<string> }): ToolPlan | null {
  // Attachment notes are not the question, and a mind map is not a map.
  const asked = question.replace(/\[[^\]]*\]/g, " ").trim(), board = has(BOARD, asked);
  const t = asked.replace(/\b(mind[- ]?maps?|carte mentale)\b|خريطة ذهنية|خرائط ذهنية/gi, " ideas ");
  if (!t) return null;
  const steps: string[] = [];
  const tools = new Set<string>();
  const use = (names: string[], step: string) => {
    names.forEach((n) => tools.add(n));
    steps.push(step);
  };

  const on = (n: string) => !opts.off?.has(n);
  if (has(PHOTO_RE, t) && !has(PPT, t) && !has(VIDEO_RE, t)) use(["edit_picture"], "work on the photo with ONE call of edit_picture (all the changes together: erase = the place of an object, after look_at_image; denoise, deblur, colorize; remove_background, background = a colour, enlarge = 2 to 4, crop, width, rotate, brightness ...)");
  if (board) use(CLI ? ["create_diagram"] : ["board"], CLI ? "draw it with create_diagram (nodes and arrows)" : "put it on the board with ONE call of board: all the cards, each with its parent or its links (read first what it is about with the data or file tools; action = read to see what the user put on it)");
  // "The newspaper every morning at 8": a request for later, whatever it is about.
  if (has(SCHEDULE_RE, t) && !/\b(weather|m[ée]t[ée]o|prayer|pri[èe]re|forecast)\b|طقس|الصلاة|^(what|who|when|which|quel\w*|quand|qui|شنو|شكون|متى|فوقاش)(?=\s)/i.test(t)) return { tools: ["schedule_task"], hint: "(This is for a given time: ONE call of schedule_task with action create, request = what to do then without the time, every, time (every can be \"30 minutes\" or \"2 hours\"; a rare rhythm: cron). If no hour is given take 08:00 and say so. Do not do the request itself now.)" };
  if (has(WATCH_RE, t) && on("schedule_task")) use(["schedule_task"], "to look again later by yourself: schedule_task, action create, request = what to look at and what to tell, every = \"30 minutes\" or what fits, times when it must stop; the user is asked, so do not ask first");
  if (hasMail() && has(MAIL_RE, t) && !/\b(mail ?merge|publipostage)\b|\b(open|ouvre)\b.{0,20}\b(gmail|outlook|browser|chrome)\b|\bon (my|the) screen\b/i.test(t)) use(["mail"], "use the mailbox with the tool mail: list first (unread, from, subject, text, since) and take the ids it gives; read a message before you sum it up or answer it; an address you do not have: action contacts. To write: draft, or send when the user says to send (it asks the user by itself)");
  if (has(ALOUD_RE, t)) use(["speak"], "read it with speak (path of the document, or text; stop = true to stop)");
  else if (on("transcribe_audio") && has(AUDIO_RE, t) && !YOUTUBE.test(t) && (!has(VIDEO_RE, t.replace(/\.(mp4|mov|mkv|webm|avi)\b/gi, "")) || /\b(to|into|en|as) (an? )?(mp3|wav|m4a|audio)\b|\b(sound|audio|son) (of|from|out of|de)\b|\btranscri/i.test(t))) {
    if (/\b(vocals?|karaoke|instrumentals?)\b|كاريوكي/i.test(t)) use(["edit_audio"], "take voice and music apart with edit_audio, action separate");
    else if (/\b(cut|trim|crop|split|join|merge|convert|louder|softer|volume|faster|slower|speed|noise|clean|silence|mix|background music|extract|remove|coupe\w*|d[ée]coupe\w*|fusionn\w*|bruit|extrai\w*|plus (fort|vite|lent))\b|قص|قطع|دمج|حول|ضجيج|صمت|سرع|نقص|زيد/i.test(t)) use(["edit_audio"], "change the sound with edit_audio (one call for each change)");
    // A recording attached to the message is written out in it already: again only for a file.
    if (opts.heard ? /subtitle|sous[- ]titre|\b(srt|vtt|docx|word)\b|ترجمة الفيديو/i.test(t) : /transcri|subtitle|sous[- ]titre|text|texte|write|[ée]cri|said|says|summar|r[ée]sum|minutes|translat|tradui|فرغ|فرّغ|تفريغ|كتب|لخص|ترجم|نص|شنو (قال|كيقول)/i.test(t)) use(["transcribe_audio"], "write what is said with transcribe_audio (save_as srt for subtitles, docx for Word; speakers = true to know who speaks), then do the rest from that text");
  }
  /** The user's own video: ffmpeg, not the tools that make one. "Cut the video" just made by Nabih is edit_video. */
  const film = on("ffmpeg") && filmWork(question) && !(opts.hasVideo && !FFMPEG_RE.test(t) && !FILM_FILE.test(question));
  if (film && on("transcribe_audio") && !tools.has("transcribe_audio") && /\b(subtitles?|captions?|sous[- ]titres?)\b|ترجمة/i.test(t) && !/\.(srt|vtt|ass)\b/i.test(question)) use(["transcribe_audio"], "make its subtitles with transcribe_audio, save_as = srt, then burn them with ffmpeg (-vf subtitles=resultats/NAME.srt)");
  if (film && !tools.has("edit_audio")) use(["ffmpeg"], "work on the video with ffmpeg: first ffmpeg -i FILE to know its length and size when it matters, then ONE command for all of it; the name of the new file last");
  // Rows of a site into Excel: web_scrape goes through the pages itself.
  if (on("automate_browser") && has(AUTOMATE_RE, t) && /\b(automat\w*|playwright|selenium|forms?|formulaires?)\b|[أا]تمت|استمارة/i.test(t)) use(["automate_browser", "browser_open", "browser_look"], "look at the page with browser_open first, then do the repeated steps with ONE script of automate_browser");
  const news = has(NEWS_RE, t) && !/\bpress (enter|the|on)\b/i.test(t);
  // The news as a video. "The news template" names a design, not the subject.
  const subject = t.replace(/\bnews (template|style|design|look|theme)\b|(template|style|design) (of )?(the )?news\b|(قالب|تصميم|ستايل) (ال)?[اأ]خبار/gi, " ");
  const changing = Boolean(opts.hasVideo) && has(EDITWORD, t) && /\b(this|that|the|same|my) video\b|\b(cette|la) vid[ée]o\b|(ال|هاد ال|هذا ال)فيديو/i.test(t);
  const those = !news && Boolean(opts.hasNews) && /\b(it|them|this|these|that|those|instead|ça|les)\b|هاد|هذه|هذا|بدل|عوض|\p{L}(ها|هم)(?!\p{L})/iu.test(t);
  const newsVideo = on("news_video") && has(VIDEO_RE, t) && !changing && ((news && has(NEWS_RE, subject)) || those);
  if (newsVideo) {
    const PAPER = "pdf|newspaper|paper|journal|jarida|جريدة";
    const both = !/\binstead\b|au lieu|بدل|عوض|ماشي|\bnot\b/i.test(t) && new RegExp(`(${PAPER}).*(\\band\\b|\\bet\\b|\\+|,|،|\\sو).*(video|vid[ée]o|فيديو)|(video|vid[ée]o|فيديو).*(\\band\\b|\\bet\\b|\\+|,|،|\\sو).*(${PAPER})`, "i").test(t);
    use(both ? ["news_pdf", "news_video"] : ["news_video", "search_news"], `${both ? "make the newspaper with news_pdf, then the video with news_video, last = true" : `make the video with ONE call of news_video${those ? ", last = true (the news just shown)" : " (query; empty = the news of the day)"}`}. It finds the news and removes the duplicates itself. It is the news of TODAY: give days only if the user names a period (this week = 7)`);
  } else if (news && !(has(VIDEO_RE, t) && (changing || !has(NEWS_RE, subject)))) {
    if (/\b(pdf|newspaper|journal|jarida)\b|جريدة|نشرة/i.test(t)) use(["news_pdf", "search_news", "read_news"], "make the newspaper with news_pdf (query; empty = the news of the day). It is the newspaper of TODAY: give days only if the user names a period (this week = 7). To choose the news or write the editorial, call search_news first");
    else if (/\b(sources?|sites?)\b|مواقع|مصادر/i.test(t) && /\b(add|remove|check|list|ajoute\w*|supprime\w*|v[ée]rifie\w*)\b|[اأ]ضف|احذف|تحقق|لائحة/i.test(t)) use(["news_sources", "search_news"], "manage the news sites with news_sources");
    else use(["search_news", "read_news", "news_pdf"], "find the news with search_news (empty query = all the news of TODAY: give days only if the user names a period, this week = 7), read the important ones with read_news, then answer with the date, the site and the link of each news");
  }
  const web = on("web_search") && (has(WEB_RE, t) || (!opts.lastHasFiles && !news && !CLI_FILES.test(t) && (isShopping(t) || manySites(t)))) && !news;
  if (web) {
    const [names, step] = webPlan(t);
    use(names, `${step}; give the address of the pages you used`);
  }
  // A video attached by the user is something to read, not to make.
  // "Remove the music": the video just made, even if the word video is not said.
  const music = Boolean(opts.hasVideo) && t.length < 90 && (SILENT_RE.test(t) || MUSIC_RE.test(t)) && !(has(VIDEO_RE, t) && has(MAKE, t) && !has(EDITWORD, t));
  // Map data of the user: a layer already saved, a file with places, or words of GIS.
  const said = ` ${normValue(t)} `;
  const layer = layerNames().find((n) => normValue(n).length >= 3 && said.includes(` ${normValue(n)} `)) ?? "";
  const files = opts.geo ?? [];
  const geo = has(GIS_RE, t) || files.length > 0 || (Boolean(layer) && !has(NEWS_RE, t));
  let geoDone = false;
  if (geo && !(has(VIDEO_RE, t) && has(MAKE, t))) {
    const exp = /\b(export\w*|convert\w*|rename|renomme\w*|restore|undo|restaure\w*)\b|صدّر|صدر|سمي|استرجع|رجع/i.test(t);
    const add = !files.length && has(EDITWORD, t) && !has(OTHERFILE, t) && (Boolean(layer) || /\b(layer|couche|point|place|lieu)s?\b|طبقة|نقطة|موقع/i.test(t));
    const ask = /\b(how many|combien|which|quels?|quelles?|near\w*|closest|proches?|within|list|liste|count|nearest|o[uù])\b|كم|شحال|قريب|أقرب|اقرب|لائحة|عدد|أين|فين|\bkm\b/i.test(t);
    if (files.length && !ask && !add) { geoDone = true; use(["gis_import", "gis_query"], `import the file with gis_import, path = "${files[0]}": it is checked and kept for later. Then tell the user what is in it, what was not kept, and what can be done with it (questions, corrections, export)`); }
    else if (add) { geoDone = true; use(["gis_edit", "gis_layers", "gis_query"], `change the layer with gis_edit (add places, set values, delete places)${layer ? `, layer = "${layer}"` : ""}; delete a whole layer, rename, restore = gis_layers. Never invent coordinates`); }
    else if (exp || (/\b(layers|couches)\b|طبقات/i.test(t))) { geoDone = true; use(["gis_layers"], "use gis_layers (list, show, rename, export with to = geojson / csv / xlsx / kml, delete, restore)"); }
    else if (ask) { geoDone = true; use(["gis_query", "gis_import", "gis_layers"], `answer from the data with gis_query${layer ? `, layer = "${layer}"` : files.length ? `, after gis_import of "${files[0]}"` : ""} (by = a column to count by it; near + radius_km; column + value)`); }
  }
  const video = on("create_video") && !(REMARK_ASK.exec(t)?.index! < 12) && !film && !newsVideo && (music || has(VIDEO_RE, t)) && (music || has(MAKE, t) || VIDEO_OF.test(t) || (opts.hasVideo && has(EDITWORD, t)) || (opts.hasVideo && namedTemplate(t)));
  /** An animated map: a trip, countries, figures by country. */
  const mapped = video && has(MAP_RE, t);
  const fileTask = !geoDone && !film && (opts.lastHasFiles || (opts.hasFiles && (has(FILE_OPS, t) || has(EXCEL, t) || /uploads\//.test(t))));
  const packed = !CLI && !geoDone && !film && has(ARCHIVE_RE, t) && !/\b(news|web|site)\b/i.test(t);
  if (packed) use(["zip_files"], "use zip_files: list or extract the archive (rar, 7z, zip…), or create one; then work on its files if the user asks for more");
  else if (!CLI && !film && has(SMALLER_RE, t) && (opts.hasFiles || /\b(pdf|files?|fichiers?|images?|photos?|pictures?|docx|pptx|xlsx)\b|ملف|صور/i.test(t))) use(["compress_files"], "make it smaller with ONE call of compress_files (target_mb when the user gives a size); do not read the file");
  else if (!film && /\.pdf\b|\bpdf\b/i.test(t) && has(TURN_RE, t) && !has(CONVERT, t)) use(["pdf_tools"], "turn the pages with ONE call of pdf_tools, action rotate, WITHOUT degrees unless the user gave them: Nabih looks at each page. Do not read the file first");
  else if (fileTask) {
    use(["read_excel", "read_document", "describe_excel", "list_files"], "first read the attached file with read_excel (Excel/CSV/Word/PDF tables) or read_document (Word/PDF text) to see its exact columns or text");
    const parts = splitInto(t);
    if (parts) use(["split_excel"], `split it with ONE call of split_excel, into = "${parts}" (${parts === "sheets" ? "one Excel with a sheet per value" : "one file per value"})`);
    if (has(JOIN, t)) use(["join_excel"], "join the files by their identical column with join_excel");
    if (has(PIVOT, t)) use(["pivot_table"], "build the pivot table with pivot_table");
    if (/\.pdf\b|\bpdf\b/i.test(t) && has(PDFOPS, t)) use(["pdf_tools"], "use pdf_tools (merge, split, extract, rotate, page numbers, watermark)");
    if (has(CONVERT, t)) use(["convert_file", "extract_tables"], "convert with convert_file; only the tables of a PDF or Word file = extract_tables (to = docx or xlsx)");
    if (has(TEMPLATE, t)) use(["fill_word_template", "mail_merge"], "fill the template with fill_word_template, or one file per Excel row with mail_merge");
    else if (/\.docx\b|\bword\b|وورد/i.test(t) && has(EDITWORD, t)) use(["edit_word"], "edit the Word file with edit_word (keeps its formatting)");
    if (/\.pptx\b|power ?point|بوربوينت|شرائح|slides?/i.test(t) && (has(EDITWORD, t) || has(PICTURE_RE, t))) use(["read_document", "edit_powerpoint", "edit_slide"], has(PICTURE_RE, t) ? "read the slides with read_document, then put the pictures on them with edit_powerpoint add_images (the user's picture file, or words about each slide to find a free picture on the web)" : "read the slides with read_document, then edit the PowerPoint with edit_powerpoint (keeps its design)");
    if (((has(EXCEL, t) && has(EDITWORD, t)) || BORDERS.test(t)) && !/\.docx\b|\bword\b|وورد/i.test(t)) use(["edit_excel"], "edit the Excel file with edit_excel (keeps its formatting)");
    use(["split_excel", "filter_excel", "transform_excel", "merge_excel", "group_stats", "join_excel", "pivot_table", "add_column", "compare_excel", "clean_excel", "run_code"],
      "then do the task with the file tools (split_excel, filter_excel, transform_excel, merge_excel, join_excel, pivot_table, add_column, compare_excel, clean_excel, group_stats), or with run_code for anything else");
  }
  const acr = (t.match(/\b[A-Z][A-Z0-9]{1,6}\b/g) ?? []).filter((x) => acronymHints(x).length);
  if (!on("acronym")) {
    // The meanings found are given with the request.
    if (has(ACRONYM, t) && !acr.length) use(["run_code"], "if it is a Moroccan administrative acronym, find it in the list with run_code (await acronyms())");
  } else if (has(ACRONYM, t) || (acr.length && !fileTask && !has(LETTER, t)))
    use(["acronym"], "get the exact meaning with the tool acronym");
  if (has(ORGCHART, t) && !fileTask) use(["create_diagram"], "draw the organisation chart with create_diagram (nodes and edges), only with the names and posts the user or a file gives");
  if (has(LETTER, t) && has(MAKE, t) && !fileTask) use(["official_letter"], "write the letter with official_letter (it adds the header, salutation and signature; you write a full body)");
  if (has(PPT, t) && has(MAKE, t)) use(["create_presentation"], "make the PowerPoint with create_presentation (gather the facts and images first)");
  if (has(DIAGRAM, t) && !tools.has("create_diagram")) use(["create_diagram"], "draw it with create_diagram");
  if (has(SEARCH, t) && !geoDone) use(["search_files", "find_files"], "search the files with search_files");
  if (has(REMEMBER, t)) use(["memory"], "save or remove the note with memory");
  if (has(CHART, t) && !has(ORGCHART, t)) use(["create_chart", "make_chart"], fileTask ? "draw the chart with make_chart" : "draw the chart with create_chart, using numbers from a tool");
  if (geoDone) { /* its own tools */ }
  else if (has(EXCEL, t) && has(MAKE, t) && !fileTask && web) use(["create_spreadsheet"], "the Excel file comes from web_scrape; create_spreadsheet only to gather facts found on different sites");
  else if (has(EXCEL, t) && has(MAKE, t) && !fileTask) use(["create_spreadsheet", "run_code"], "create the Excel file with create_spreadsheet");
  if (has(WORD, t) && (has(MAKE, t) || /\b(docx|word)\b|وورد/i.test(t)) && !has(EXCEL, t) && !tools.has("official_letter"))
    use(["write_report", "create_document"], "write the Word file with write_report (a file exists only if the tool creates it)");
  if (has(CALC, t) && !fileTask && !tools.size) {
    if (on("evaluate_expression")) use(["evaluate_expression", "run_code", "analyze_dataset"], "compute it exactly with evaluate_expression");
    else use(["run_code"], "compute it exactly with run_code");
  }

  if (has(DASH_RE, t)) use(["create_dashboard"], fileTask ? "make the dashboard with create_dashboard (excel_path, label_column, value_columns)" : "make the dashboard with create_dashboard, using numbers from a tool");
  if (video) {
    if (opts.hasVideo && (music || has(EDITWORD, t) || (namedTemplate(t) && /\b(it|this|that|same|use|with)\b|هاد|هذا|نفس|بقالب/i.test(t) && t.length < 90)) && !/\b(new|nouvelle|nouveau|another video)\b|جديد/i.test(t)) use(["edit_video", "create_video"], `change the video already made with edit_video, only what the user asked${namedTemplate(t) ? ` (template = "${namedTemplate(t)}")` : ""}`);
    else if (mapped) use(["create_video"], `make the video with ONE call of create_video, template = "${chooseTemplate(t)}": a title scene, then scenes of type "map" (a trip = places in order with route true, e.g. places ["Rabat", "Paris"]; countries = the countries to light up; data = [{label: country, value}] for figures, taken from a tool or the user's file${layer ? `; layer = "${layer}" for the user's places` : files.length ? `; layer = "${files[0]}" for the user's places` : ""}), then a title. Nabih draws the map and knows where the places are: no picture, no coordinates to look for`);
    else use(["create_video"], `make the video with create_video, template = "${chooseTemplate(t)}" (its scenes: ${VIDEO_TEMPLATES[chooseTemplate(t)].scenes}). Facts, numbers and chart data come from a tool or the user's file${chooseTemplate(t) === "news" ? ". Images = photos of the news" : ""}`);
  }

  // "Play weeknd starboy", without a word about YouTube.
  if (!steps.length && on("youtube") && !opts.lastHasFiles && playsSong(t)) use(["youtube"], "ONE call of youtube with action play, query = the song and who sings it (put right the letters typed wrong)");

  if (!steps.length) return null;
  return {
    tools: [...tools],
    hint: `(Use your tools: ${steps.join("; ")}. Then answer from the tool results.)`,
  };
}

export function toolReminder(plan: ToolPlan): string {
  if (plan.hint.startsWith("(Plan")) return `(You answered without using a tool. Execute the plan now, step by step, with the tools:\n${plan.hint.slice(1, -1)})`;
  return `(You answered without using a tool. ${plan.hint.replace(/^\(Use your tools: /, "Use your tools now: ").replace(/\)$/, "")} Then give the final answer.)`;
}
