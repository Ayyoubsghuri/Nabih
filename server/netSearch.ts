/**
 * A web search made for models (Parallel, free, without a key): it gives the pages with their text, not only titles. Only the words
 * searched are sent. When it is switched off, does not answer or asks to slow down, the search engines of the browser are used.
 */
import fs from "node:fs";
import path from "node:path";
import { STATE } from "./config.ts";
import { electron } from "./render.ts";

const URL_OF = "https://mcp.parallel.ai/mcp", OFF = path.join(STATE, "net-search-off");
export const netOn = () => process.env.NABIH_NET_SEARCH !== "off" && !fs.existsSync(OFF);
export function setNet(on: boolean) {
  if (on) fs.rmSync(OFF, { force: true });
  else fs.mkdirSync(STATE, { recursive: true }), fs.writeFileSync(OFF, "");
}

export interface NetPage { url: string; title: string; about: string; text: string }
/** Until when it is left in peace. */
let rest = 0;
const plain = (s: string) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1").replace(/[*_~#>|]+/g, " ").replace(/\s+/g, " ").trim();

/** The pages found for these words, [] when it cannot be used. */
export async function netSearch(query: string, also: string[] = []): Promise<NetPage[]> {
  if (!netOn() || Date.now() < rest || !query.trim()) return [];
  try {
    const net = (await electron())?.net, go: typeof fetch = net ? (u, o) => net.fetch(u as string, o as any) : fetch;
    const r = await go(URL_OF, {
      method: "POST", signal: AbortSignal.timeout(12_000),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "web_search", arguments: { objective: query.slice(0, 300), search_queries: [query, ...also].map((q) => q.slice(0, 120)).slice(0, 3) } } }),
    });
    if (r.status === 429) return (rest = Date.now() + 10 * 60_000), [];
    if (!r.ok) return (rest = Date.now() + 60_000), [];
    const body = await r.text(), json = body.trimStart().startsWith("{") ? body : (body.split("\n").filter((l) => l.startsWith("data:")).pop() ?? "").slice(5);
    const result = JSON.parse(json).result, said = (result?.content ?? []).map((c: any) => c.text ?? "").join("");
    if (result?.isError) return /rate|limit|quota/i.test(said) && (rest = Date.now() + 10 * 60_000), [];
    return (JSON.parse(said).results ?? []).filter((x: any) => /^https?:\/\//.test(x?.url)).map((x: any) => {
      const text = (x.excerpts ?? []).join("\n...\n").trim().slice(0, 12_000);
      return { url: x.url, title: String(x.title ?? "").replace(/\s+/g, " ").trim().slice(0, 140) || x.url, about: plain(text).slice(0, 260), text };
    });
  } catch {
    // No connection, or blocked here: the next searches do not wait for it.
    rest = Date.now() + 60_000;
    return [];
  }
}

/** Never a number glued to the word before it ("B19 199" is B1 at 9 199), nor a reduction ("-2 400"). */
const AMOUNT = String.raw`(?<![\p{L}\d)\]%.,\-–])(?<!\d[ \u00a0\u202f])(\d{1,3}(?:[ .,\u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(dhs?|mad|درهم|د\.\s?م\.?|€|eur|\$|usd|£|gbp)(?![\p{L}\d])`;
const LOOSE = /\d[\d .,\u00a0\u202f]*(?:dhs?|mad|درهم|د\.\s?م\.?|€|eur|\$|usd|£|gbp)(?![\p{L}\d])/iu;
const toNumber = (s: string) => { let n = s.replace(/[\s\u00a0\u202f]/g, ""); const cut = /[.,](\d{1,2})$/.exec(n); n = (cut ? n.slice(0, cut.index) : n).replace(/[.,]/g, "") + (cut ? `.${cut[1]}` : ""); return Number(n); };
const money = (c: string) => (/^(dhs?|mad|درهم|د\.\s?م\.?)$/i.test(c) ? "MAD" : /€|eur/i.test(c) ? "EUR" : /\$|usd/i.test(c) ? "USD" : "GBP");
const NOW = /(?:prix actuel|prix de vente|prix sold[ée]|sale price|current price|now)[^\d]{0,14}$/i, WAS = /(?:initial|r[ée]gulier|d'origine|ancien|regular|original|was|au lieu de)[^\d]{0,14}$/i;
/** The products with their price in the text of a result. A price is only given to the name just before it, never across a cut ("..."). */
export function productsIn(text: string, base: string): Array<[string, number, string, number | "", string]> {
  const out: Array<[string, number, string, number | "", string]> = [], done = new Set<string>();
  for (const part of text.split(/\n\s*\.{3}\s*\n/)) {
    const links = [...part.matchAll(/(?<!!)\[((?:\\.|[^\]\\]|\[[^\]]*\])*)\]\((\S+?)\)/g)].map((m) => ({ at: m.index!, end: m.index! + m[0].length, name: m[1], url: m[2] }))
      .filter((l) => plain(l.name).length > 8 && /\p{L}{2}/u.test(l.name) && !/add-to-cart|\/vendors?\b|\/cart\b/i.test(l.url) && !/^(ajout\w*|s[ée]lectionnez|afficher|voir|add|choix|quick|lire|en savoir)/i.test(plain(l.name)));
    for (const [i, l] of links.entries()) {
      let url: string;
      try { url = new URL(l.url, base).href; } catch { continue; }
      if (done.has(url)) continue;
      // A price inside the words of a link counts when a heading or "at" sets it apart from the name.
      const priced = new RegExp(AMOUNT, "iu").exec(l.name), inName = priced && /##|\s(?:[àa]|d[èe]s|from)\s*$/i.test(l.name.slice(0, priced.index)) ? priced : null;
      if (priced && !inName) continue;
      // Up to the next product, also one whose link is cut.
      const after = inName ? "" : part.slice(l.end, links.slice(i + 1).find((n) => n.url !== l.url)?.at ?? part.length).replace(/!?\[(?:\\.|[^\]\\]|\[[^\]]*\])*\]\(\S+?\)/g, " ").split("[")[0].slice(0, 900);
      const where = inName ? l.name : after;
      // A price glued to a word comes first: which one is right cannot be told.
      const any = LOOSE.exec(where), sure = new RegExp(AMOUNT, "iu").exec(where);
      if (!sure || (any && any.index < sure.index)) continue;
      const all = [...where.matchAll(new RegExp(AMOUNT, "giu"))].map((m) => { const before = where.slice(Math.max(0, m.index! - 40), m.index!); return { n: toNumber(m[1]), c: money(m[2]), old: (where.slice(0, m.index!).match(/~~/g) ?? []).length % 2 === 1 || WAS.test(before), now: NOW.test(before) }; }).filter((p) => p.n > 0);
      const p = all.find((x) => x.now) ?? all.find((x) => !x.old) ?? all[0];
      if (!p) continue;
      const was = all.find((x) => x.old && x.n > p.n);
      let name = inName ? l.name.slice(0, inName.index) : l.name;
      if (/##/.test(name)) name = name.slice(name.lastIndexOf("##"));
      name = plain(name.replace(/\\(.)/g, "$1")).replace(/\s*(?:[àa]|d[èe]s|from)\s*$/i, "").slice(0, 200);
      // The name of a picture, of a section of the shop or a text with another price is not a product.
      if (name.length < 6 || !/\s/.test(name) || /^images?\b/i.test(name) || LOOSE.test(name) || /\/(collections?|categor(?:y|ie|ies)|product-category|c|marque|brand)\/[^/]+\/?$/i.test(new URL(url).pathname)) continue;
      done.add(url);
      out.push([/\b(rupture|[ée]puis[ée]|indisponible|out of stock|sold out)\b/i.test(after) && !/en stock/i.test(after) ? `${name} (out of stock)` : name, p.n, p.c, was ? was.n : "", url]);
    }
  }
  return out;
}
