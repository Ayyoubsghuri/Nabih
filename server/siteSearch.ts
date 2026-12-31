/**
 * Searches inside one website as a patient person would: its own search box, its map, then link after link, the most promising
 * first, going back to the next one when a page leads nowhere, through the "next" pages of the lists, several levels down.
 * It stops when enough pages answer, or at a number of pages. The walk is done here, so that a small model only has to ask for it.
 */
import { FENCE, FENCE_END, engineList, evaluate, fetchPage, goTo, inParallel, openDriver, openPage, picture, readShown, typeInSearchBox, urlProblem, type BrowserResult, type Driver, type PageRead } from "./browser.ts";
import { upTo } from "./room.ts";
import { setFurther } from "./webKnow.ts";
import { answers, decodeHtml, flat, keywords, linksOf, passages, realLink } from "./webRead.ts";

interface Next { url: string; text: string; score: number; depth: number; trail: string[]; list?: number }
interface Seen { page: PageRead; score: number; trail: string[]; depth: number; list: boolean }

const FILE = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|csv)$/i;
const NEXT = /^(next|older|suivante?s?|page suivante|more|plus|voir plus|load more|التالي|التالية|المزيد|الصفحة التالية|›|»|→|>|>>|\d{1,3})( page)?\s*[›»→>]*$/i;
/** Sections where the content of a site is, when no link speaks of the question. */
const SECTION = /\b(publications?|documents?|news|actualit\w+|articles?|blog|archives?|services?|products?|produits?|textes?|laws?|lois|reports?|rapports?|docs|guides?|faq|catalog\w*|categor\w+|library|resources?|ressources|media)\b|منشورات|وثائق|أخبار|مقالات|خدمات|قوانين|تقارير|نصوص|منتجات|أرشيف/i;

/** The address of the site's own search for these words, from the form of the page. */
export function searchAddress(html: string, base: string, words: string): string | null {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form\s*>/gi)) {
    if (/\bmethod\s*=\s*["']?post/i.test(m[1])) continue;
    const at = (tag: string, name: string) => decodeHtml(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x !== undefined) ?? "");
    const inputs = [...m[2].matchAll(/<input\b[^>]*>/gi)].map((x) => x[0]);
    const field = inputs.find((i) => at(i, "name") && (/search/i.test(at(i, "type")) || (/^(text)?$/i.test(at(i, "type")) && /^(q|s|k|query|search\w*|keys?|keywords?|recherche|mots?(_?cles?)?|term|text|w)$/i.test(at(i, "name")))));
    if (!field) continue;
    try {
      const u = new URL(at(m[1], "action") || base, base);
      if (!sameSite(u.hostname, new URL(base).hostname)) continue;
      for (const i of inputs) if (/hidden/i.test(at(i, "type")) && at(i, "name") && at(i, "value").length < 100) u.searchParams.set(at(i, "name"), at(i, "value"));
      u.searchParams.set(at(field, "name"), words);
      u.hash = "";
      return u.href;
    } catch {
      /* not an address */
    }
  }
  return /\/wp-(content|includes)\//.test(html) ? new URL(`/?s=${encodeURIComponent(words)}`, base).href : null;
}
const bare = (h: string) => h.replace(/^www\./, "").toLowerCase();
const sameSite = (a: string, b: string) => bare(a) === bare(b) || bare(a).endsWith(`.${bare(b)}`) || bare(b).endsWith(`.${bare(a)}`);
const keyOf = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/#.*$/, "").replace(/([?&])(utm_\w+|fbclid|gclid)=[^&]*/g, "$1").replace(/[?&/]+$/, "");

/** What the site asks robots not to visit (for everybody), and its maps. */
async function rules(d: Driver, origin: string): Promise<{ no: (u: string) => boolean; maps: string[] }> {
  const text = await body(d, `${origin}/robots.txt`);
  const maps: string[] = [], deny: RegExp[] = [], allow: RegExp[] = [];
  const rule = (p: string) => new RegExp(`^${p.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\$$/, "$$")}`);
  let mine = false, names = false;
  for (const raw of /<html/i.test(text) ? [] : text.split(/\r?\n/)) {
    const [, k, v] = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(raw) ?? [];
    if (!k) continue;
    const key = k.toLowerCase();
    if (key === "sitemap") maps.push(v);
    else if (key === "user-agent") (mine = (names && mine) || v === "*"), (names = true);
    else {
      names = false;
      if (mine && v && key === "disallow") deny.push(rule(v));
      if (mine && v && key === "allow") allow.push(rule(v));
    }
  }
  const longest = (l: RegExp[], p: string) => Math.max(-1, ...l.filter((r) => r.test(p)).map((r) => r.source.length));
  return { maps, no: (u) => { const x = new URL(u), p = x.pathname + x.search; return longest(deny, p) > longest(allow, p); } };
}
async function body(d: Driver, url: string): Promise<string> {
  if (urlProblem(url)) return "";
  try {
    const r = await Promise.race([d.fetch(url), new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 7000))]);
    return r.status < 400 && !urlProblem(r.url) && r.body.length < 12e6 && !/\.gz$/i.test(url) ? r.body.toString("utf-8") : "";
  } catch {
    return "";
  }
}

const pause = (signal?: AbortSignal) => { if (signal?.aborted) throw new Error("stopped by the user"); };

export async function siteSearch(a: Record<string, any>, say?: (s: string) => void, signal?: AbortSignal): Promise<BrowserResult> {
  const query = String(a.query ?? "").trim();
  if (!query) return { text: "ERROR: give query: what to find in the site." };
  setFurther(null);
  const now = await openPage();
  let start = String(a.site ?? a.url ?? "").trim() || now;
  if (!start) return { text: "ERROR: which site? Give site (its address). If you do not know it, find it with web_search first." };
  if (!/^https?:/i.test(start)) start = `https://${start}`;
  const bad = urlProblem(start);
  if (bad) return { text: `ERROR: ${bad}.` };
  const asks = [query, ...(Array.isArray(a.also) ? a.also : a.also ? [a.also] : []).map((x: unknown) => String(x).trim()).filter(Boolean)].slice(0, 5);
  const words = asks.map(keywords);
  const rate = (text: string) => Math.max(...asks.map((q) => answers(text, q)));
  /** How much a link speaks of the question. */
  const speaks = (text: string, url: string) => {
    let path = url;
    try { path = decodeURIComponent(new URL(url).pathname); } catch { /* as it is */ }
    const f = flat(`${text} ${path.replace(/[-_/.]+/g, " ")}`);
    return Math.max(...words.map((w) => (w.length ? w.filter((x) => f.includes(x)).length / w.length : 0)));
  };
  const most = Math.min(upTo(40, 100), Math.max(3, Math.trunc(Number(a.pages)) || upTo(25, 40)));
  const until = Date.now() + upTo(80, 120) * 1000;
  const wanted = 4, deepest = 5;
  const d = await openDriver();

  const queued = new Set<string>(), queue: Next[] = [], read: Seen[] = [], files = new Map<string, string>();
  let shown = 0, failed = 0, box = false, engine = false, busy = 0;
  const add = (n: Next) => {
    const k = keyOf(n.url);
    if (queued.has(k) || n.depth > deepest || urlProblem(n.url)) return;
    queued.add(k);
    queue.push(n);
  };
  /** A page, opened in the panel when a plain reading gives nothing (made by scripts). */
  const get = async (url: string, open = false): Promise<PageRead> => {
    let p = await fetchPage(d, url, 9000);
    // "Too many requests": the site is left in peace for a moment, then asked once more, slowly from there on.
    if (/answered (429|503)/.test(p.error ?? "")) {
      busy++;
      if (busy > 3) return p;
      await new Promise((r) => setTimeout(r, 2500));
      p = await fetchPage(d, url, 9000);
      if (/answered (429|503)/.test(p.error ?? "")) return p;
    }
    if (!open || p.file || (!p.error && p.text.length >= 250) || shown >= 6) return p;
    shown++;
    const s = await readShown(d, url);
    return s && s.text.length > p.text.length ? { ...s, html: await evaluate<string>(d, "document.documentElement.outerHTML").catch(() => "") } : p;
  };

  say?.(`opening ${start}`);
  let first = await get(start, true);
  // A made-up address: the site itself is searched, from its home page.
  if (/answered (404|410)/.test(first.error ?? "") && new URL(start).pathname.length > 1) (start = new URL(start).origin), (first = await get(start, true));
  if (!first.html && first.error) return { text: `ERROR: ${start} could not be read (${first.error}). Check the address, or find the site with web_search.` };
  const base = new URL(first.url), host = base.hostname;
  const { no, maps } = await rules(d, base.origin);

  /** Takes a page: how well it answers, and where it leads. */
  const take = (page: PageRead, n: { trail: string[]; depth: number; list?: number; found?: boolean }) => {
    const links = page.html ? linksOf(page.html, page.url).filter((l) => sameSite(new URL(l.url).hostname, host)) : [];
    const inLinks = links.reduce((s, l) => s + l.text.length, 0);
    // A page that is mostly links is a way, not an answer.
    const list = Boolean(n.found) || (links.length > 25 && inLinks > page.text.length * 0.55);
    const title = page.title.replace(/\s+/g, " ").trim().slice(0, 70) || new URL(page.url).pathname;
    const trail = [...n.trail, title];
    read.push({ page, score: rate(`${page.title}\n${page.text}`), trail, depth: n.depth, list });
    for (const l of links) {
      const s = speaks(l.text, l.url);
      if (FILE.test(new URL(l.url).pathname)) {
        if (s >= 0.5) files.set(l.url, l.text || l.url.split("/").pop()!);
        continue;
      }
      if (no(l.url)) continue;
      const next = NEXT.test(l.text) && /[?&/](p|pg|page|paged|start|offset|from)\b|\/\d+\/?$/i.test(l.url);
      if (next) { if ((n.list ?? 0) < 6 && (list || n.list)) add({ url: l.url, text: `page ${l.text}`, score: n.found ? 0.55 : 0.3, depth: n.depth, trail: n.trail, list: (n.list ?? 0) + 1 }); }
      else if (s > 0) add({ url: l.url, text: l.text, score: s + (n.found ? 0.3 : 0) - n.depth * 0.04, depth: n.depth + 1, trail });
      else if (n.depth < 3 && l.text) add({ url: l.url, text: l.text, score: (SECTION.test(l.text) ? 0.12 : 0.03) - n.depth * 0.02, depth: n.depth + 1, trail });
    }
  };
  queued.add(keyOf(start)), queued.add(keyOf(first.url));
  take(first, { trail: [], depth: 0 });

  // 1. The site's own search box: with all the words, then with the two that say most.
  const short = keywords(query).sort((x, y) => y.length - x.length).slice(0, 2).join(" ");
  for (const w of [...new Set([...asks, short])].filter(Boolean).slice(0, 4)) {
    pause(signal);
    const url = first.html ? searchAddress(first.html, first.url, w) : null;
    if (!url || Date.now() > until) break;
    say?.(`the site's own search: ${w}`);
    const p = await get(url, true);
    queued.add(keyOf(url));
    if (p.error || !p.html) continue;
    const before = queue.length;
    take(p, { trail: [`search "${w}"`], depth: 0, found: true });
    box ||= queue.length > before;
    if (queue.filter((q) => q.score >= 0.7).length >= 4) break;
  }
  // A box that only works by typing in it.
  if (!box && first.html && !searchAddress(first.html, first.url, query) && /type=["']?search|role=["']?search|placeholder=["'][^"']*(search|recherch|بحث|ابحث)/i.test(first.html)) {
    say?.("typing in the site's search box");
    await goTo(d, first.url).catch(() => {});
    if (await typeInSearchBox(d, short || query)) {
      const s = await evaluate<{ url: string; title: string; text: string; html: string }>(d, "({ url: location.href, title: document.title, text: document.body.innerText, html: document.documentElement.outerHTML })").catch(() => null);
      if (s && sameSite(new URL(s.url).hostname, host)) (box = true), take({ ...s, date: "", description: "" }, { trail: [`search "${short || query}"`], depth: 0, found: true });
    }
  }
  // No search of its own that answers: the search engines, for the pages of this site only.
  if (!box && Date.now() < until) {
    pause(signal);
    say?.(`asking the search engines for the pages of ${host}`);
    const { found } = await engineList(d, `${query} site:${bare(host)}`).catch(() => ({ found: [] }));
    for (const [i, f] of found.slice(0, 10).entries()) {
      const url = realLink(f.url);
      try {
        if (!sameSite(new URL(url).hostname, host) || no(url)) continue;
        if (FILE.test(new URL(url).pathname)) files.set(url, f.title);
        else (engine = true), add({ url, text: f.title, score: 1.2 - i * 0.03, depth: 1, trail: ["search engine"] });
      } catch {
        /* not an address */
      }
    }
  }
  // 2. The map of the site: the addresses that speak of the question, however deep they are.
  let fromMap = 0;
  const level = maps.filter((m) => { try { return sameSite(new URL(m).hostname, host); } catch { return false; } }).slice(0, 3);
  const locs = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => decodeHtml(m[1]));
  for (const xml of await Promise.all((level.length ? level : [`${base.origin}/sitemap.xml`]).map((m) => body(d, m)))) {
    let all = locs(xml);
    if (/<sitemapindex/i.test(xml)) all = (await Promise.all(all.sort((x, y) => speaks("", y) - speaks("", x)).slice(0, 5).map((m) => body(d, m)))).flatMap(locs);
    for (const u of all.slice(0, 60_000).map((url) => ({ url, s: speaks("", url) })).filter((x) => x.s >= 0.5).sort((x, y) => y.s - x.s).slice(0, 15)) {
      try {
        if (!sameSite(new URL(u.url).hostname, host) || no(u.url)) continue;
        if (FILE.test(new URL(u.url).pathname)) files.set(u.url, decodeURIComponent(u.url.split("/").pop()!));
        else fromMap++, add({ url: u.url, text: "", score: u.s, depth: 1, trail: ["map of the site"] });
      } catch {
        /* not an address */
      }
    }
  }

  // 3. Link after link, the most promising first; a page that leads nowhere is left for the next one.
  // One page that says it all is compared with a few others, not with the whole site.
  const enough = () => {
    const full = read.map((r, i) => (!r.list && r.score >= 0.99 ? i : -1)).filter((i) => i >= 0);
    return full.length >= wanted || (full.length > 0 && words[0].length >= 3 && read.length - full[0] > 8);
  };
  while (queue.length && read.length < most && Date.now() < until && !enough() && busy <= 3) {
    pause(signal);
    queue.sort((x, y) => y.score - x.score);
    const batch = queue.splice(0, Math.min(busy ? 1 : 4, most - read.length));
    if (busy) await new Promise((r) => setTimeout(r, 1000));
    say?.(`${read.length} pages read, ${read.filter((r) => !r.list && r.score >= 0.75).length} that answer · ${batch[0].text || batch[0].url.slice(0, 80)}`);
    const got = await inParallel(batch, 4, (n) => get(n.url));
    for (const [i, p] of got.entries()) {
      const n = batch[i];
      if (p.file) { files.set(p.url, n.text || p.url); continue; }
      if (p.error || !p.text || !sameSite(new URL(p.url).hostname, host)) { failed++; continue; }
      if (keyOf(p.url) !== keyOf(n.url)) { if (queued.has(keyOf(p.url)) && read.some((r) => keyOf(r.page.url) === keyOf(p.url))) continue; queued.add(keyOf(p.url)); }
      take(p, n);
    }
  }

  const best = read.filter((r) => r.score > 0).sort((x, y) => Number(x.list) - Number(y.list) || y.score - x.score || x.depth - y.depth);
  // Next to a page that says it, one that only has half of the words is noise.
  const top = Math.max(0, ...best.filter((r) => !r.list).map((r) => r.score));
  const good = best.filter((r) => !r.list && r.score >= Math.max(0.5, top * 0.75)).sort((x, y) => y.score - x.score || speaks(y.page.title, y.page.url) - speaks(x.page.title, x.page.url));
  const give = (good.length ? good : best).slice(0, upTo(4, 10));
  const each = give.length ? Math.floor(upTo(5600, 32_000) / give.length) : 0;
  const levels = Math.max(0, ...read.map((r) => r.depth));
  const why = enough() ? "enough pages answer" : busy > 3 || (busy && failed) ? "the site asked to slow down (too many requests): it was not read further; try again later" : read.length >= most ? `the limit of ${most} pages (pages = a larger number goes on)` : Date.now() >= until ? "the time limit" : "no link left to follow";
  // The best page is left open in front of the user.
  if (good[0]) await goTo(d, good[0].page.url).catch(() => {});
  const list = [...files].map(([url, text]) => ({ url, text, s: speaks(text, url) })).sort((x, y) => y.s - x.s).slice(0, upTo(8, 25));
  return {
    text: [
      `Searched inside ${host} for "${query}": ${read.length} pages read, down to level ${levels}${box ? ", with the site's own search" : ""}${engine ? ", with the search engines" : ""}${fromMap ? ", with its map" : ""}${failed ? `, ${failed} did not open` : ""}. Stopped: ${why}.`,
      good.length ? `${good.length} page(s) speak of it${good[0].score < 0.75 ? ", only in part: say so" : ""}. The best one is open in the side panel. Answer from the texts below, with the address of the page.` : `NOTHING found that answers. Tell the user so, with what was looked at; or try once more with other words, in the language of the site (also = synonyms).`,
      FENCE,
      ...give.map((r) => `\n### ${r.page.title || "(no title)"} — ${r.page.url}${r.page.date ? ` (${r.page.date})` : ""}\nWay: ${r.trail.join(" → ").slice(0, 260)}\n${passages(r.page.text, asks.join(" "), each)}`),
      list.length ? `\nFiles found about it (web_download saves them, then read_document):\n${list.map((f) => `- ${f.text.slice(0, 100)} — ${f.url}`).join("\n")}` : "",
      good.length > give.length ? `\nOther pages about it:\n${good.slice(give.length, give.length + upTo(6, 20)).map((r) => `- ${r.page.title.slice(0, 90)} — ${r.page.url}`).join("\n")}` : "",
      FENCE_END,
    ].filter(Boolean).join("\n"),
    picture: await picture(d),
  };
}
