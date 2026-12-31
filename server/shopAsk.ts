/** What a request says about shopping and about how many websites to open: "search 10 websites for laptops under 3500dh". */
const FIG = String.raw`(\d{1,3}(?:[ .,\u00a0\u202f]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|alf|ألف|الف)?`, CUR = String.raw`(?:dhs?|mad|dirhams?|درهم|دراهم|€|euros?|\$|usd|dollars?)`;
const UNDER = new RegExp(String.raw`(?:\b(?:under|below|less than|cheaper than|up to|at most|max(?:imum)?|within|budget(?: of| de)?|moins de|moins cher que|jusqu'?[àa]|inf[ée]rieur [àa]|maximum|ne d[ée]passe pas|9?all? (?:mn|men))|<=?|[أا]?قل من|تحت|حتى|لا يتجاوز|ما ?يفوتش?|ميزانية)\s*:?\s*${FIG}\s*(${CUR})?`, "iu");
const AFTER = new RegExp(String.raw`${FIG}\s*(${CUR})\s*(?:max(?:imum)?|or less|budget|et moins|ou moins|أو أقل)`, "iu");
const BETWEEN = new RegExp(String.raw`(?:between|entre|from|de|بين|من)\s*${FIG}\s*(?:${CUR})?\s*(?:and|et|to|[àa]|و|إلى|الى|-)\s*${FIG}\s*(${CUR})`, "iu");
const OVER = new RegExp(String.raw`(?:\b(?:over|above|more than|at least|plus de|[àa] partir de|minimum)|>=?|أكثر من|اكثر من)\s*${FIG}\s*(${CUR})`, "iu");
const num = (n: string, k?: string) => Number(n.replace(/[ .,\u00a0\u202f](?=\d{3}(?!\d))/g, "").replace(",", ".")) * (k ? 1000 : 1);
const latin = (t: string) => t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

const FOR = new RegExp(String.raw`(?:\b(?:for|with|pour|avec|around|about|environ)|(?<!\p{L})[بف]|حوالي)\s*${FIG}\s*(${CUR})`, "iu");
/** The price that is asked for, and the request without it. */
export function budgetOf(text: string): { max?: number; min?: number; money: boolean; rest: string } {
  const t = latin(text), b = BETWEEN.exec(t);
  if (b) return { min: num(b[1], b[2]), max: num(b[3], b[4]), money: true, rest: t.replace(b[0], " ") };
  const u = UNDER.exec(t) ?? AFTER.exec(t) ?? FOR.exec(t), o = OVER.exec(t);
  let rest = t;
  for (const m of [u, o]) if (m) rest = rest.replace(m[0], " ");
  return { ...(u ? { max: num(u[1], u[2]) } : {}), ...(o ? { min: num(o[1], o[2]) } : {}), money: Boolean(u?.[3] || o?.[3]), rest: rest.replace(/\s+/g, " ").trim() };
}

const SITES = String.raw`(?:web ?)?(?:sites?|shops?|stores?|boutiques?|magasins?|مواقع|موقع|متاجر|متجر)`;
const COUNT = new RegExp(String.raw`\b(\d{1,2})\s+(?:[\p{L}]+\s+)?${SITES}(?!\p{L})`, "iu");
/** How many websites the user names, 0 = not said. */
export const sitesAsked = (t: string) => Math.min(20, Number(COUNT.exec(latin(t))?.[1] ?? 0));
const MANY = /\b(?:several|many|multiple|various|different|any|all|other|more|plusieurs|diff[ée]rents|tous les|n'importe quels?|d'autres)\s+(?:different\s+|the\s+)?(?:web ?)?(?:sites|website|shops|stores|site)\b|\b(?:go|look|search|get|dig|enter)\s+(?:deep(?:er)?\s+)?(?:in|into|inside)\s+(?:the\s+)?(?:web ?)?sites\b|\binside websites\b|\bdans (?:les|des) sites\b|(?:عدة|بزاف د|كل|جميع|أي|اي|شي)\s*(?:ال)?(?:مواقع|موقع)|(?:داخل|وسط)\s+(?:ال)?مواقع/iu;
export const ADDRESS = /https?:\/\/|\b[\w-]+\.(?:ma|com|org|net|gov|fr|io|co|shop|store)\b/i;
/** Several websites have to be opened, not one that is known. */
export const manySites = (t: string) => !ADDRESS.test(t) && (sitesAsked(t) > 1 || MANY.test(t));

const PRICE = /\b(?:prices?|prix|cheap(?:est|er)?|buy|purchase|for sale|on sale|acheter|achat|pas cher|moins cher|promos?|promotions?|tarifs?|how much (?:is|does|are|for)|combien co[uû]te\w*|taman|ch7al|bch7al|nchri)\b|(?:^|\s)(?:ال)?(?:سعر|أسعار|اسعار|ثمن|أثمنة|اثمنة|الثمن)(?:\s|$)|بشحال|شحال (?:ثمن|كيدير|داير)|نشري|شراء|رخيص|أرخص|ارخص|للبيع/iu;
const LOOK = /\b(?:find|search\w*|look\w*|compare|show|give|list|get|want|need|what|which|how much|cherch\w*|trouv\w*|compar\w*|donne\w*|quels?|quelles?|je veux|combien|9leb|qleb|bghit)\b|قلب|قلّب|ابحث|بحث|لقى|لقا|قارن|بغيت|أريد|اريد|شنو|ما هو|ما هي|بشحال|شحال|عطيني|أعطني/iu;
const OTHER = /\b(?:passe?ports?|visas?|permis|driving licen[cs]e|carte (?:nationale|grise|s[ée]jour)|timbres?|tickets?|billets?|trains?|flights?|vols?|taxis?|tramway|fuel|gasoil|diesel|essence|petrol|gold|bitcoin|crypto|electricity|[ée]lectricit[ée]|water|tuition|subscription|abonnement|invoice|facture|devis|quote|contract|contrat|report|rapport|letter|lettre|email|write|draft|r[ée]dige\w*|[ée]cris|calculate|calcul\w*|compute|stock market|bourse|exchange|shares?|salary|salaires?|budget of the|tax|imp[oô]t|column|colonne|row|sheet|excel file|my file|formula|formule|news|presentation|slides?)\b|جواز|تأشيرة|فيزا|رخصة|البطاقة الوطنية|طابع|تذكرة|تذاكر|قطار|طيران|الذهب|البنزين|المازوط|الكهرباء|فاتورة|عقد|تقرير|رسالة|اكتب|احسب|حسب|الراتب|ضريبة|عمود|البورصة|سعر الصرف|الأخبار/iu;
/** Something to buy is looked for: its price is on the pages of the shops, not in a list of results. */
export const isShopping = (t: string) => !OTHER.test(t) && (budgetOf(t).money || (PRICE.test(t) && LOOK.test(t)) || (budgetOf(t).max !== undefined && manySites(t)));

/** "Just search any website", said after a request: that request, with this. */
const GO_ON = /\b(?:web ?sites?|sites?|web|internet|google|online|search|shops?|stores?|cherche\w*|recherche\w*)\b|موقع|مواقع|الانترنت|الإنترنت|قلب|ابحث|كوكل|جوجل/iu;
export function wholeAsk(asks: string[]): string {
  // A yes with the question it answers (followUp.ts) is still only a yes here.
  const last = (asks[asks.length - 1] ?? "").trim().replace(/^(\S+(?: \S+)?) \([^)]*[?؟]\)$/, "$1"), before = (asks[asks.length - 2] ?? "").trim();
  if (!before || before.length > 400 || last.split(/\s+/).length > 8 || !GO_ON.test(last) || ADDRESS.test(last) || budgetOf(last).money) return last;
  // Words of its own: it is another subject.
  const own = last.toLowerCase().replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !GO_ON.test(w) && !/^(?:just|any|all|the|please|use|try|open|inside|other|more|them|yourself|every|some|for|and|you|can|deep|deeper|again|dans|sur|les|des|tous|autres?|plusieurs|juste|n'importe|quel|quels|fais|شي|أي|اي|كل|في|من|غير|فقط|جميع|عافاك)$/iu.test(w));
  return own.length || !(isShopping(before) || manySites(before)) ? last : `${before}. ${last}`;
}

const SHOP_WORDS: Array<[RegExp, string]> = [[/\blap ?tops?\b|لابتوب|حاسوب محمول|بيسي بورطابل/giu, "pc portable"], [/\b(?:smart|mobile |cell ?)?phones?\b(?! case)|هاتف|هواتف|تيليفون|بورطابل/giu, "smartphone"], [/\bfridges?\b|\brefrigerators?\b|ثلاجة|تلاجة/giu, "réfrigérateur"], [/\bwashing machines?\b|غسالة|آلة غسيل/giu, "machine à laver"], [/\bprinters?\b|طابعة/giu, "imprimante"], [/\bscreens?\b|\bmonitors?\b|شاشة/giu, "écran"], [/\btv\b|\btelevisions?\b|تلفاز|تلفزة/giu, "télévision"], [/\btablets?\b|طابليت/giu, "tablette"], [/\bheadphones?\b|سماعات/giu, "casque audio"], [/\bshoes\b|حذاء|أحذية|صباط/giu, "chaussures"]];
/** Words for the shops of Morocco, which write in French. */
export function shopWords(query: string, ask = ""): string {
  const NOISE = new RegExp(String.raw`\b\d{1,2}\s+(?:\p{L}+\s+)?${SITES}(?!\p{L})|\b(?:search|find|look|go|open|enter|bghit|chi|show|give|get|me|please|just|any|all|inside|about|for|the|on|in|from|websites?|sites?|web|internet|online|cherche\w*|trouve\w*|dans|sur|des|les|pour|compare|of|what|is|are|how|much|which|info|information|i|want|need|to|buy|and|with|prices?)\b|قلب|ليا|على|ابحث|عن|بغيت|نشري|أريد|في|شنو|هو|ثمن|سعر|بشحال|مواقع|موقع|(?<!\p{L})ب(?=\s)`, "giu");
  // Morocco, unless another country or its money is named.
  const here = !/\b(?:france|usa|america|uk|england|spain|espagne|germany|allemagne|italy|italie|dubai|uae|canada|china|turkey|turquie|europe|amazon|aliexpress|ebay|euros?|dollars?|usd)\b|€|\$|فرنسا|اسبانيا|إسبانيا|أمريكا|دبي|تركيا/iu.test(`${query} ${ask}`);
  let q = budgetOf(query).rest.replace(/\b(?:morocco|maroc)\b|ف?(?:ال)?مغرب/giu, " ").replace(NOISE, " ");
  if (here) for (const [re, w] of SHOP_WORDS) q = q.replace(re, ` ${w} `);
  q = q.replace(/[.,;:!?؟]+/g, " ").replace(/\s+/g, " ").trim();
  // Only a price in the words of the model: the thing is in the request itself.
  return /\p{L}{2}|\d/u.test(q) ? `${q}${here ? " maroc" : ""}` : ask && ask !== query ? shopWords(ask) : query;
}
