/**
 * A long document (PDF, Word, PowerPoint, text) is read as a long recording is (talk.ts): part by part, once, with notes on the board.
 * What the time is for a recording, the page is here.
 */
import fs from "node:fs";
import { detectLanguage } from "./answerFilter.ts";
import { exactPdf } from "./board.ts";
import { fileUnits } from "./search.ts";
import { workPath } from "./config.ts";
import { alreadyRead } from "./talk.ts";
import type { Said, Transcript } from "./transcribe.ts";

export const BIG_KIND = /\.(pdf|docx|pptx|txt|md|rtf|odt)$/i;
/** The request is about the whole file: a precise question is answered quicker by a search in it. */
export const WHOLE = /\b(summar\w*|sum up|overview|main (?:points?|ideas?)|key points?|points?|everything|whole|entire|analy[sz]\w*|explain|board|notes?|r[ée]sum\w*|synth[èe]se|essentiel|tout|expli\w+|tableau de bord|fiche)\b|لخص|ملخص|تلخيص|نقاط|النقط|أهم|حلل|تحليل|اشرح|شرح|كل ما|كامل|اللوحة|السبورة|ملاحظات/i;
/** A document that repeats the file, subject by subject; an analysis or a proposal is planned from its notes instead. */
export const RETELLS = /\b(summar\w*|sum up|overview|points?|r[ée]sum\w*|synth[èe]se|fiche)\b|لخص|ملخص|تلخيص|نقاط|النقط/i;

/** A PDF may hold Arabic as the shapes that are printed (ﺑﺨﺼﻮص): the letters themselves are given. */
const plain = (t: string) => t.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]+/g, (x) => x.normalize("NFKC"));
const seen = new Map<string, Transcript | null>();
const key = (file: string) => { const p = workPath(file), s = fs.statSync(p); return `${p} ${s.size} ${s.mtimeMs}`; };
/** Read before in this session of Nabih: its notes serve every later question. */
export function knownBig(file: string): Transcript | null {
  try { const t = seen.get(key(file)); return t && alreadyRead(t) ? t : null; } catch { return null; }
}
/** The text of a file with the page of each line, when it is too long for one request; else null. */
export async function bigFile(file: string, longer: number, signal?: AbortSignal): Promise<Transcript | null> {
  if (!BIG_KIND.test(file)) return null;
  const k = key(file);
  if (seen.has(k)) return seen.get(k)!;
  await exactPdf(file, undefined, signal);
  // Whole lines, not passages: nothing of a long paragraph is cut.
  const pieces = (await fileUnits(workPath(file))).units.map((u) => ({ where: u.where, text: plain(u.shown), page: Number(/^page (\d+)/i.exec(u.where)?.[1]) || undefined })), slides = /\.pptx$/i.test(file), paged = pieces.some((p) => p.page) || slides, said: Said[] = [];
  let at = 0;
  for (const [i, p] of pieces.entries()) {
    at = paged ? p.page ?? (Number(/\d+/.exec(p.where)?.[0]) || at || 1) : i + 1;
    let line = "";
    const put = () => { if (line.trim()) said.push({ from: at, to: at, text: line.trim() }); line = ""; };
    for (const s of p.text.split(/\n+|(?<=[.!?؟])\s+(?=\S{2})/)) { if (line.length + s.length > 350) put(); line += `${s} `; }
    put();
  }
  const text = said.map((x) => x.text).join("\n"), lang = detectLanguage(text.slice(0, 20_000));
  const t: Transcript | null = text.length > longer ? { text, said, seconds: at, cached: true, language: lang === "ar" ? "arabic" : lang === "fr" ? "french" : "english", doc: slides ? "slide" : paged ? "p." : "§" } : null;
  seen.set(k, t);
  if (seen.size > 30) seen.delete(seen.keys().next().value!);
  return t;
}
