/** Administrative acronyms (DGCT, ONEE, TGR...) in French and Arabic, from data/acronyms.csv. */
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./config.ts";

/** Minimal CSV parser (quotes, commas inside quotes, BOM). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell), (cell = "");
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

interface Acronym {
  acronym: string;
  french: string;
  arabic: string;
  note: string;
}
let ACR: Acronym[] | null = null;
export function acronyms(): Acronym[] {
  if (!ACR) {
    try {
      ACR = parseCsv(fs.readFileSync(path.join(DATA_DIR, "acronyms.csv"), "utf-8")).map((r) => ({
        acronym: r.acronym,
        french: r.french,
        arabic: r.arabic,
        note: r.note ?? "",
      }));
    } catch {
      ACR = [];
    }
  }
  return ACR;
}

const DIAC = /[\u064b-\u065f\u0670\u0640]/g;
/** One spelling for all the forms of a word, without the article "ال". */
const norm = (s: unknown) =>
  String(s ?? "").toLowerCase().replace(DIAC, "").replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}_\s]/gu, " ").replace(/(^|\s)ال/gu, "$1").split(/\s+/).filter(Boolean).join(" ");

export function acronym({ query = "" }: { query?: string }): string {
  const list = acronyms();
  if (!list.length) return "ERROR: acronyms.csv is missing";
  const line = (a: Acronym) => `${a.acronym}: ${a.french} — ${a.arabic}${a.note ? ` (${a.note})` : ""}`;
  const q = String(query).trim();
  if (!q || /^(all|tous|toutes|liste|list|الكل|كل|جميع|لائحة)$/i.test(q)) {
    return `الاختصارات الإدارية (${list.length}):\n` + list.map(line).join("\n");
  }
  const tokens = q.split(/[\s,،;/()]+/).filter(Boolean);
  const exact = list.filter((a) => tokens.some((t) => t.toUpperCase() === a.acronym.toUpperCase()));
  if (exact.length) return exact.map(line).join("\n");
  const nq = norm(q);
  const words = nq.split(" ").filter((w) => w.length > 2);
  const hits = list.filter((a) => {
    const t = norm(`${a.french} ${a.arabic} ${a.note}`);
    return t.includes(nq) || (words.length > 0 && words.every((w) => t.includes(w)));
  });
  if (hits.length) return hits.slice(0, 10).map(line).join("\n");
  return `'${q}' ليس ضمن لائحة الاختصارات الموثقة (${list.length} اختصارا). لا تخمن معناه؛ اطلب من المستخدم توضيحه.`;
}

/** Verified meaning of the acronyms written in a message (for the facts added to the question). */
export function acronymHints(text: string, max = 5): string[] {
  const list = acronyms();
  const found: Acronym[] = [];
  for (const m of text.matchAll(/\b[A-Z][A-Z0-9]{1,6}\b/g)) {
    const a = list.find((x) => x.acronym === m[0]);
    if (a && !found.includes(a)) found.push(a);
  }
  return found.slice(0, max).map((a) => `${a.acronym} = ${a.french} / ${a.arabic}${a.note ? ` (${a.note})` : ""}`);
}
