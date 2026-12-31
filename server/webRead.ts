/** Reading web pages without showing them: HTML → text, the passages that answer a question, and what a page gives (contacts, date…). */

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", ndash: "–", mdash: "—", eacute: "é", egrave: "è", agrave: "à", ecirc: "ê", ccedil: "ç", ocirc: "ô", icirc: "î", ucirc: "û", euro: "€", deg: "°", copy: "©", middot: "·", bull: "•" };
export const decodeHtml = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|[a-z]+\d?);/gi, (m, e: string) => {
    if (e[0] !== "#") return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
  });

/** Bytes of a page → text, with the encoding the site declares (older Moroccan sites use windows-1256). */
export function pageText(body: Buffer, type = ""): string {
  const head = body.subarray(0, 3000).toString("latin1");
  const cs = (type.match(/charset=["']?([\w-]+)/i) ?? head.match(/charset=["']?([\w-]+)/i))?.[1] ?? "utf-8";
  try {
    return new TextDecoder(cs).decode(body);
  } catch {
    return body.toString("utf-8");
  }
}

const drop = (html: string, tags: string) => html.replace(new RegExp(`<(${tags})\\b[^>]*>[\\s\\S]*?</\\1\\s*>`, "gi"), " ");
const toText = (html: string) =>
  decodeHtml(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/\s+/g, " ")
      .replace(/<h[1-6]\b[^>]*>/gi, "\n## ")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<\/t[dh]>\s*(?=<t[dh])/gi, " | ")
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/tr|\/li|\/section|\/article|\/table|\/ul|\/ol|\/dd|\/dt|\/blockquote)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .filter((l) => l && l !== "##" && l !== "-")
    .join("\n");

export interface Read { title: string; text: string; date: string; description: string }

const meta = (html: string, name: string) => {
  const tag = html.match(new RegExp(`<meta\\b[^>]*(?:property|name|itemprop)\\s*=\\s*["']${name}["'][^>]*>`, "i"))?.[0] ?? "";
  return decodeHtml(tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1] ?? "").trim();
};

export function readHtml(source: string): Read {
  // The hidden data of the tags can hold a ">": it is not text.
  const html = source.replace(/\sdata-[\w-]+\s*=\s*(?:"[^"]*"|'[^']*')/g, "");
  const title = meta(html, "og:title") || decodeHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const date = (meta(html, "article:published_time") || meta(html, "datePublished") || (html.match(/"datePublished"\s*:\s*"([^"]+)/)?.[1] ?? "") || (html.match(/<time\b[^>]*datetime=["']([^"']+)/i)?.[1] ?? "")).slice(0, 10);
  const clean = drop(html.replace(/^[\s\S]*?<body\b[^>]*>/i, ""), "script|style|noscript|svg|template|iframe|select|button");
  const bare = drop(clean, "nav|header|footer|aside|form");
  // The main part of the page when the site marks it, else everything but the menus.
  const mains = [...clean.matchAll(/<(main|article)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)].map((m) => toText(drop(m[2], "nav|aside|footer|form")));
  const main = mains.sort((a, b) => b.length - a.length)[0] ?? "";
  const all = toText(bare);
  const text = main.length > 400 && main.length > all.length * 0.25 ? main : all.length > 200 ? all : toText(clean);
  return { title, text, date, description: meta(html, "description") || meta(html, "og:description") };
}

/** Same spelling for é/e, أ/ا, ة/ه…, to compare words. */
export const flat = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه");

const SMALL = new Set("the a an of in on for to and or is are what how who when where which le la les un une des de du et ou en au aux est que qui quel quelle dans sur pour par من في على الى عن هو هي ما هل كم و او مع هذا هذه التي الذي ديال شنو".split(" "));
export const keywords = (q: string) => [...new Set(flat(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !SMALL.has(w)).map((w) => (w.length > 5 ? w.replace(/^(ال|وال|بال|لل)/, "") : w)))];

/** The parts of a long text that speak of the question, in their order, within `max` characters. */
export function passages(text: string, question: string, max: number): string {
  if (text.length <= max) return text;
  const words = keywords(question);
  if (!words.length) return text.slice(0, max) + "…";
  const blocks: string[] = [];
  for (const line of text.split("\n")) {
    const last = blocks[blocks.length - 1];
    if (last !== undefined && last.length + line.length < 320 && !line.startsWith("## ")) blocks[blocks.length - 1] = `${last}\n${line}`;
    else for (let i = 0; i < line.length || i === 0; i += 700) blocks.push(line.slice(i, i + 700));
  }
  // A word found everywhere on the page ("release") says less than one found in three places ("timeless").
  const flats = blocks.map(flat);
  const weight = words.map((w) => { const c = flats.filter((f) => f.includes(w)).length; return c ? 1 / (1 + Math.log2(c) / 3) : 0; });
  const score = blocks.map((b, i) => {
    const f = flats[i];
    const n = words.reduce((s, w, k) => s + (f.includes(w) ? weight[k] : 0), 0);
    return n * n + (n && /\d/.test(b) ? 0.6 : 0) + (i < 2 ? 0.5 : 0);
  });
  const keep = new Set<number>();
  let size = 0;
  for (const i of score.map((_, i) => i).sort((a, b) => score[b] - score[a] || a - b)) {
    if (!score[i] && keep.size) break;
    if (size + blocks[i].length > max) continue;
    keep.add(i);
    size += blocks[i].length + 2;
  }
  if (!keep.size) return text.slice(0, max) + "…";
  return [...keep].sort((a, b) => a - b).map((i, k, l) => (k && l[k - 1] !== i - 1 ? "… " : "") + blocks[i]).join("\n");
}

export const emailsIn = (t: string) => [...new Set((t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []).filter((e) => !/\.(png|jpe?g|gif|webp|svg|css|js)$/i.test(e)))];
/** Moroccan numbers (05…, 06…, +212…) and other international ones. */
export const phonesIn = (t: string) => [...new Set((t.match(/(?<![\d.,/-])(?:(?:\+|00)\d{1,3}[ .-]?(?:\(0\)[ .-]?)?\d(?:[ .-]?\d){6,11}|0[5-8](?:[ .-]?\d{2}){4})(?![\d/-])/g) ?? []).map((p) => p.trim()))];

/** Pages that act instead of telling: never opened while reading. */
const ACTS = /\b(log-?(in|out)|sign-?(in|out|up)|connexion|deconnexion|register|delete|remove|unsubscribe|cart|panier|basket|checkout|share|print|wp-admin|wp-login)\b|[?&](action|add-to-cart|replytocom|share|print)=/i;
/** The links of a page to its own site (and its sub-sites), without those that act and without pictures. */
export function linksOf(html: string, base: string): Array<{ url: string; text: string }> {
  const from = new URL(base), host = from.hostname.replace(/^www\./, "");
  const out = new Map<string, { url: string; text: string }>();
  for (const m of drop(html, "script|style|noscript|svg|template").matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    let u: URL;
    try {
      u = new URL(decodeHtml(m[1]).trim(), base);
    } catch {
      continue;
    }
    u.hash = "";
    const h = u.hostname.replace(/^www\./, "");
    if (!/^https?:$/.test(u.protocol) || (h !== host && !h.endsWith(`.${host}`)) || u.href === from.href) continue;
    if (ACTS.test(u.pathname + u.search) || /\.(jpe?g|png|gif|webp|svg|ico|css|js|xml|rss|zip|mp4|mp3|exe|dmg|apk)$/i.test(u.pathname)) continue;
    const text = (toText(m[2]).replace(/\s+/g, " ").replace(/^[#\-\s]+/, "") || decodeHtml(/\b(?:title|aria-label|alt)\s*=\s*["']([^"']+)/i.exec(m[0])?.[1] ?? "")).trim().slice(0, 160);
    const old = out.get(u.href);
    if (!old || old.text.length < text.length) out.set(u.href, { url: u.href, text });
  }
  return [...out.values()];
}
/** Those that speak of the question, the best first: what one would click to go further in. */
export function linksAbout(html: string, base: string, question: string, max: number): Array<{ url: string; text: string }> {
  const words = keywords(question);
  if (!words.length) return [];
  return linksOf(html, base).map((l) => ({ ...l, n: words.filter((w) => flat(l.text).includes(w)).length })).filter((l) => l.n >= Math.min(2, words.length) && !/\.\w{3,4}$/.test(new URL(l.url).pathname.replace(/\.(html?|php|aspx?|jsp)$/i, ""))).sort((x, y) => y.n - x.n).slice(0, max).map(({ url, text }) => ({ url, text }));
}

/** How much of the question a text speaks of, in one place (0 to 1). */
export function answers(text: string, question: string): number {
  const words = keywords(question), f = flat(text);
  if (!words.length) return 0;
  let best = 0;
  for (let i = 0; i < f.length; i += 400) best = Math.max(best, words.filter((w) => f.slice(i, i + 900).includes(w)).length);
  return best / words.length;
}

/** The real address behind the links of the search engines. */
export function realLink(href: string): string {
  try {
    const u = new URL(href);
    const ddg = u.searchParams.get("uddg");
    if (ddg) return ddg;
    const b = /(^|\.)bing\.com$/.test(u.hostname) && u.pathname.startsWith("/ck/") ? u.searchParams.get("u") : null;
    if (b?.startsWith("a1")) {
      const s = Buffer.from(b.slice(2), "base64url").toString("utf-8");
      if (/^https?:\/\//.test(s)) return s;
    }
    return href;
  } catch {
    return href;
  }
}
