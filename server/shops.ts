/** Products and their prices, taken from the pages of several shops: found with a search, each shop opened, its next pages too. */
import { type Driver, NEXT, engineList, evaluate, fetchPage, goTo, inParallel, inQuiet, typeInSearchBox, urlProblem } from "./browser.ts";
import { passages, realLink } from "./webRead.ts";
import { upTo } from "./room.ts";
import { productsIn } from "./netSearch.ts";

/**
 * The products of a page: blocks that repeat and hold a price. Runs in the page.
 * A price is a small text with a number and a currency; its product is the largest block around it that holds no other product.
 */
const PRODUCTS = `(() => {
  const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
  const CUR = '(?:dhs?|mad|d\\u0631\\u0647\\u0645|\\u062f\\\\.?\\\\s?\\u0645\\\\.?|\\u062f\\u0631\\u0647\\u0645|\\u20ac|eur|\\\\$|usd|\\u00a3|gbp)';
  const NUM = '\\\\d{1,3}(?:[ .,\\u00a0\\u202f]\\\\d{3})*(?:[.,]\\\\d{1,2})?|\\\\d+(?:[.,]\\\\d{1,2})?';
  const PRICE = new RegExp('(?:(' + CUR + ')\\\\s*(' + NUM + ')|(' + NUM + ')\\\\s*(' + CUR + '))(?![\\\\p{L}\\\\d])', 'iu');
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const old = (el) => { for (let e = el, i = 0; e && i < 3; e = e.parentElement, i++) if (/^(DEL|S|STRIKE)$/.test(e.tagName) || /(^|[-_ ])(old|was|before|regular|barre|crossed|strike|ancien)/i.test(typeof e.className === 'string' ? e.className : '')) return !e.querySelector('ins'); return getComputedStyle(el).textDecorationLine.includes('line-through'); };
  const value = (t) => { const m = PRICE.exec(t); if (!m) return null; let n = (m[2] || m[3]).replace(/[\\s\\u00a0\\u202f]/g, ''); const cut = /[.,](\\d{1,2})$/.exec(n);
    n = (cut ? n.slice(0, cut.index) : n).replace(/[.,]/g, '') + (cut ? '.' + cut[1] : ''); let c = (m[1] || m[4]).toUpperCase(); c = /^(DHS?|MAD)$|[\\u0600-\\u06ff]/.test(c) ? 'MAD' : c === '\\u20ac' ? 'EUR' : c === '$' ? 'USD' : c === '\\u00a3' ? 'GBP' : c; return { n: Number(n), c }; };
  const leaves = [...document.querySelectorAll('body *')].filter((e) => !/^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(e.tagName) && e.textContent.length < 60 && PRICE.test(clean(e.textContent)) && ![...e.children].some((c) => PRICE.test(clean(c.textContent))) && shown(e) && !e.closest('header,footer,nav,[class*=cart],[class*=panier],[class*=filter]'));
  const sign = (el) => el.tagName + '.' + [...el.classList].filter((c) => !/\\d|first|last|odd|even|active/i.test(c)).slice(0, 2).join('.');
  const groups = new Map(), taken = new Set();
  for (const leaf of leaves) {
    let card = null;
    for (let e = leaf; e.parentElement && e !== document.body; e = e.parentElement) {
      const same = [...e.parentElement.children].filter((x) => x.tagName === e.tagName && leaves.some((l) => x.contains(l)));
      if (same.length > 2 && clean(e.innerText).length > 12 && (e.querySelector('a[href]') || e.tagName === 'A')) { card = e; break; }
    }
    if (!card || taken.has(card)) continue;
    taken.add(card);
    const k = sign(card.parentElement) + '>' + card.tagName;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(card);
  }
  const best = [...groups.values()].sort((a, b) => b.length - a.length)[0] || [];
  const rows = [];
  for (const card of best) {
    const prices = leaves.filter((l) => card.contains(l)), now = prices.filter((l) => !old(l)), was = prices.filter(old);
    const p = value(clean((now[0] || prices[0]).textContent)), o = now.length && was.length ? value(clean(was[0].textContent)) : null;
    if (!p || !(p.n > 0)) continue;
    const links = card.tagName === 'A' ? [card] : [...card.querySelectorAll('a[href]')].filter((a) => /^https?:/.test(a.href) && !/#$/.test(a.href));
    const ok = (t) => t.length > 5 && /\\p{L}{2}/u.test(t) && !(PRICE.test(t) && t.length < 30);
    const names = [...[...card.querySelectorAll('h1,h2,h3,h4,h5,[itemprop=name],[class*=name],[class*=title],[class*=titre]')].map((e) => clean(e.innerText)), ...links.map((a) => clean(a.title)), ...links.filter((a) => a !== card).map((a) => clean(a.innerText)).sort((a, b) => b.length - a.length), ...[...card.querySelectorAll('img[alt]')].map((i) => clean(i.alt))].filter(ok);
    const name = names[0] || clean(card.innerText).slice(0, 150);
    const link = (links.find((a) => clean(a.innerText).includes(name.slice(0, 30)) || a.querySelector('h2,h3,h4')) || links[0] || {}).href || location.href;
    rows.push([name.slice(0, 250), p.n, p.c, o && o.n > p.n ? o.n : '', link]);
  }
  return { title: document.title, url: location.href, text: document.body.innerText.length, rows };
})()`;
/** The link of the page that speaks most of what is looked for. Runs in the page. */
const BEST = (words: string[]) => `(() => { const W = ${JSON.stringify(words)}, flat = (s) => s.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '');
  let best = '', top = 0; for (const a of document.querySelectorAll('a[href]')) { if (!/^https?:/.test(a.href) || new URL(a.href).host !== location.host || a.href.split('#')[0] === location.href.split('#')[0]) continue;
    const t = flat(a.textContent.slice(0, 200) + ' ' + decodeURI(a.pathname).replace(/[-_/]+/g, ' ')), n = W.filter((w) => t.includes(w)).length / W.length - a.textContent.trim().length / 2000; if (n > top) (top = n), (best = a.href); }
  return top >= 0.5 ? best : ''; })()`;

type Row = [string, number, string, number | "", string];
interface Page { title: string; url: string; text: number; rows: Row[] }
/** Words that say what to do with the products, not which ones. */
const AROUND = /^(search|find|for|the|and|of|in|on|to|prices?|prix|scrape|excel|top|best|websites?|sites?|des|les|du|de|la|le|en|au|pour|maroc|morocco|المغرب|أسعار|اسعار|ثمن|سعر)$/i;
const CLOSED = /just a moment|attention required|access denied|are you (a )?(human|robot)|captcha|v[ée]rification de s[ée]curit[ée]/i;

/** What is sold beside the thing: a bag is not a laptop. Kept when the request speaks of it. */
const BESIDE = /\b(sacs?|sacoches?|housses?|[ée]tuis?|coques?|cases?|covers?|bags?|sleeves?|chargeurs?|chargers?|adaptateurs?|adapters?|c[âa]bles?|souris|mouse|claviers?|keyboards?|batteries?|battery|supports?|stands?|refroidisseurs?|coolers?|ventilateurs?|fans?|barrettes?|m[ée]moires? ram|stickers?|protecteurs?|protections?|protectors?|films?|verres? tremp[ée]s?|[ée]cran de remplacement|docking|hubs?|cartables?|pi[èe]ces?|charni[èe]res?|t[ée]l[ée]commandes?)\b|حقيبة|شاحن|غطاء|جراب|بطارية|ماوس|لوحة مفاتيح|واقي/iu;
/** It comes first in the name ("Housse pour PC…"), not among what is given with it ("PC portable HP + sac"). */
const isBeside = (name: string, query: string) => { const m = BESIDE.exec(name); return Boolean(m) && m!.index < 28 && !/^\s*(pc|laptop|ordinateur|smartphone|t[ée]l[ée]phone)\b/i.test(name) && !BESIDE.test(query); };

const hostOf = (u: string) => { try { return new URL(u).host.replace(/^www\./, ""); } catch { return ""; } };
export interface Limits { max?: number; min?: number; sites?: number; /** What to look for on the pages of the products. */ about?: string }
export interface Shops { /** What the page of a product says, by its link. */ inside: Map<string, string>; /** Products left out by the price or because they go beside the thing. */ dropped: number; rows: Array<Array<string | number>>; columns: string[]; report: string[]; left: string[]; urls: string[] }
/** The products of the shops found for these words, or of these addresses. */
export async function shopPrices(d: Driver, query: string, urls: string[], pages: number, say?: (s: string) => void, signal?: AbortSignal, limits: Limits = {}): Promise<Shops> {
  const out: Shops = { inside: new Map(), dropped: 0, rows: [], columns: ["product", "price", "currency", "old_price", "site", "link"], report: [], left: [], urls: [] };
  const words = [...new Set(query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !AROUND.test(w)))];
  let targets = urls, said = new Map<string, Array<{ url: string; text: string }>>();
  if (!targets.length) {
    say?.(`searching the web: ${query}`);
    // Two searches: the shops, and the pages that speak of this price. Some sites refuse programs, so there must be more than are asked for.
    const texts = new Map<string, Array<{ url: string; text: string }>>(), asks = [query, ...(limits.max ? [`${query} moins de ${limits.max} ${/maroc/i.test(query) ? "dh" : ""}`.trim()] : [`${query} prix`])], lists: string[][] = [];
    for (const q of asks) {
      const { found } = await engineList(d, q);
      for (const f of found) if (f.text) { const h = hostOf(f.url); texts.set(h, [...(texts.get(h) ?? []), { url: f.url, text: f.text }]); }
      lists.push(found.map((f) => realLink(f.url)));
    }
    said = texts;
    const mixed = Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean);
    const list = mixed.filter((u) => !urlProblem(u) && !/(youtube|facebook|instagram|tiktok|wikipedia|pinterest|reddit)\./.test(u));
    // One address for each shop: the first results are often several pages of the same one.
    const hosts = new Set<string>();
    targets = list.filter((u) => { const h = new URL(u).host.replace(/^www\./, ""); return !hosts.has(h) && hosts.add(h); });
  }
  out.urls = targets;
  const want = urls.length || Math.min(20, Math.max(1, limits.sites || upTo(8, 12)));
  const until = Date.now() + Math.max(upTo(240, 400), want * 30) * 1000, seen = new Set<string>();
  /** Those that fit are kept: how many were new, and how many fit. */
  const keep = (rows: Row[], site: string) => {
    let fresh = 0, fit = 0;
    for (const r of rows) {
      const k = `${r[0]}|${r[1]}|${r[4]}`;
      if (seen.has(k)) continue;
      seen.add(k), fresh++;
      if ((limits.max && r[1] > limits.max) || (limits.min && r[1] < limits.min) || isBeside(r[0], query)) { out.dropped++; continue; }
      fit++;
      out.rows.push([r[0], r[1], r[2], r[3], site, r[4]]);
    }
    return { fresh, fit };
  };
  /** A shop that does not open here, or whose list is not understood: the products that the search itself gives of it. */
  const fromSearch = (site: string) => {
    const rows = (said.get(site) ?? []).flatMap((x) => productsIn(x.text, x.url)), { fresh, fit } = keep(rows, site);
    if (fresh) out.report.push(fit ? `${site}: ${fit} products, from the text the search gives of it` : `${site}: ${fresh} products seen, none ${limits.max || limits.min ? "at this price" : "that fits"}`);
    return fresh > 0;
  };
  const look = () => evaluate<Page>(d, PRODUCTS).catch(() => ({ title: "", url: "", text: 0, rows: [] }) as Page);
  for (const [i, u] of targets.entries()) {
    if (signal?.aborted) throw new Error("stopped by the user");
    const site = new URL(/^https?:/i.test(u) ? u : `https://${u}`).host.replace(/^www\./, "");
    if (out.report.length >= want) break;
    if (Date.now() > until) { out.left.push(`${site}: no time left`); continue; }
    const told = (n: number) => say?.(`${site} (site ${Math.min(want, out.report.length + 1)}/${Math.min(want, targets.length)}), page ${n}: ${out.rows.length} products so far`);
    try {
      told(1);
      await goTo(d, u);
      let p = await look();
      // Shown only when the page is scrolled.
      if (p.rows.length < 3) { await evaluate(d, "scrollTo(0, document.documentElement.scrollHeight / 2)"); await inQuiet(d); p = await look(); }
      if (p.rows.length < 3 && CLOSED.test(p.title)) { if (!fromSearch(site)) out.left.push(`${site}: it refuses to be read by a program`); continue; }
      // An article or the first page of the shop: the link that speaks of it, then its search box.
      if (p.rows.length < 3 && words.length) {
        const link = await evaluate<string>(d, BEST(words)).catch(() => "");
        if (link) { await goTo(d, link); p = await look(); }
        if (p.rows.length < 3 && (await typeInSearchBox(d, words.slice(0, 4).join(" ")))) { await inQuiet(d); p = await look(); }
      }
      let n = 0, read = 1, opened = 1, met = 0;
      for (;;) {
        const { fresh, fit } = keep(p.rows, site);
        met += fresh, n += fit;
        if (!fresh || read >= pages || signal?.aborted || Date.now() > until) break;
        const how = await evaluate<string>(d, NEXT);
        if (!how) break;
        if (how === "next") opened++;
        told(++read);
        await new Promise((ok) => setTimeout(ok, 700)); // not faster than a person
        await inQuiet(d);
        p = await look();
      }
      if (n) out.report.push(`${site}: ${n} products, ${opened} page(s) opened`);
      else if (met) out.report.push(`${site}: ${met} products seen, none ${limits.max || limits.min ? "at this price" : "that fits"}`);
      else if (!fromSearch(site)) out.left.push(`${site}: no list of products with prices`);
    } catch (err: any) {
      if (signal?.aborted) throw err;
      if (!fromSearch(site)) out.left.push(`${site}: ${String(err?.message ?? err).replace(/^ERROR: /, "").slice(0, 120)}`);
    }
  }
  // Then inside: the pages of the first products of each site, for what the list does not say (memory, state, stock).
  const count = new Map<string, number>(), inside = out.rows.filter((r) => { const c = count.get(String(r[4])) ?? 0; count.set(String(r[4]), c + 1); return c < upTo(2, 5) && r[5] && !/#/.test(String(r[5])); }).slice(0, upTo(16, 60));
  if (inside.length && !signal?.aborted) {
    say?.(`opening ${inside.length} product pages…`);
    await inParallel(inside, 5, async (r) => {
      if (signal?.aborted || Date.now() > until + 60_000) return;
      const p = await fetchPage(d, String(r[5]), 9000);
      if (p.error || p.text.length < 80) return;
      const said = `${p.description ? `${p.description}\n` : ""}${passages(p.text, `${r[0]} ${limits.about ?? ""} ram ssd processeur état neuf occasion stock garantie livraison`, 700)}`.replace(/\s+/g, " ").trim();
      out.inside.set(String(r[5]), said.slice(0, 700));
    });
  }
  return out;
}
