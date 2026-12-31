/**
 * The charts of a PDF that could not be measured (data/docling/figures.py) are read by a model that sees pictures:
 * Granite Vision (IBM, made for charts, used by Docling) when it is installed in Ollama, otherwise the model of the user.
 * What it says is compared with the words printed on the chart; what does not agree is not kept.
 */
import fs from "node:fs";
import { NUM_CTX } from "./config.ts";
import { wholeChat } from "./llama.ts";
import { doclingPages, type PdfBlock, type PdfChart } from "./docling.ts";
import { type ModelInfo, listModels, resolveModel } from "./models.ts";
import { apiChat } from "./providers.ts";

/** The small model for charts, as it is written for Ollama. */
export const CHART_MODEL = "hf.co/ibm-granite/granite-vision-4.1-4b-GGUF:Q4_K_M";
const CHARTS = /^(bar|line|pie)_chart$/;
const ASK = `Read this chart and write its data as a CSV table.
- First line: the names of the columns. First column: the categories (the names on the axis, or of the slices), then one column for each series of the legend.
- Copy the names exactly as they are written on the chart, in their language.
- Numbers without units and without thousands separators, with a point for the decimals. When a value is not written, measure it against the axis.
Only the CSV, nothing else.`;

/** "128 400", "128,400", "23,4 %" → a number; null when it is not one. */
export function num(t: string): number | null {
  let s = t.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/٫/g, ".").replace(/−/g, "-").replace(/\s?(%|٪|MDH|KDH|DHS?|MAD|km²|km|ha|hab\.?)$/i, "").trim();
  if (!/^[-+]?\d[\d\s.,\u00a0\u202f]*$/.test(s)) return null;
  s = s.replace(/[\s\u00a0\u202f]/g, "");
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) && (s.includes(",") || s.split(".").length > 2)) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f\u064b-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function csvRows(text: string): string[][] {
  const body = /```(?:csv)?\s*\n([\s\S]*?)```/.exec(text)?.[1] ?? text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/```\w*/g, "");
  const lines = body.split(/\r?\n/).filter((l) => l.trim());
  const sep = [";", "\t", ",", "|"].map((c) => ({ c, n: lines.filter((l) => l.includes(c)).length })).sort((a, b) => b.n - a.n)[0];
  if (!sep || sep.n < lines.length * 0.7) return [];
  return lines.filter((l) => l.includes(sep.c) && !/^[\s|:-]+$/.test(l)).map((l) => {
    const cells = [...l.replace(/^\||\|$/g, "").matchAll(new RegExp(`(?:^|\\${sep.c})\\s*(?:"((?:[^"]|"")*)"|([^\\${sep.c}]*))`, "g"))].map((m) => (m[1] ?? m[2] ?? "").replace(/""/g, '"').trim());
    return cells;
  });
}

/** The answer of the model as a chart, when it agrees with the words of the picture. */
export function chartFrom(text: string, b: Pick<PdfBlock, "kind" | "words">): PdfChart | null {
  const rows = csvRows(text), cols = rows[0]?.length ?? 0;
  if (rows.length < 3 || cols < 2 || rows.length > 60 || cols > 9 || rows.some((r) => r.length !== cols)) return null;
  const head = rows[0], body = rows.slice(1);
  if (head.slice(1).every((h) => num(h) !== null) && num(head[0]) !== null) return null;
  const values = body.map((r) => r.slice(1).map(num));
  if (values.flat().some((v) => v === null)) return null;
  const words = b.words ?? [], said = ` ${plain(words.join(" "))} `, labels = body.map((r) => r[0]);
  if (labels.some((l) => !l)) return null;
  // Names that are nowhere on the picture were imagined.
  const known = (l: string) => { const p = plain(l).split(" ").filter((w) => w.length > 1 || /\d/.test(w)); return !p.length || p.filter((w) => said.includes(w)).length * 2 >= p.length; };
  if (words.length && labels.filter(known).length < labels.length * 0.6) return null;
  const printed = words.flatMap((w) => (num(w) !== null ? [num(w)!] : [...w.matchAll(/\d[\d.,]*/g)].map((m) => num(m[0])).filter((v): v is number => v !== null)));
  const flat = values.flat() as number[], years = labels.every((l) => /^(19|20)\d\d$/.test(l));
  const scale = printed.filter((v) => !(years && v >= 1900 && v <= 2100));
  if (scale.length && Math.max(...flat) > Math.max(...scale) * 1.3) return null;
  const pie = b.kind === "pie_chart", sum = flat.reduce((a, v) => a + v, 0);
  if (pie && (cols !== 2 || flat.some((v) => v < 0) || sum <= 0)) return null;
  // Every value is written on the picture, each one with its own word: it is exact.
  const left = [...scale];
  const exact = flat.every((v) => { const i = left.indexOf(v); return i >= 0 && (left.splice(i, 1), true); });
  const told = plain([...labels, ...head].join(" ")), rest = words.filter((w) => !/\d/.test(w) && plain(w).length > 1 && !told.includes(plain(w))).slice(0, 6);
  return {
    rest, type: pie ? "pie" : b.kind === "line_chart" ? "line" : "bar", title: "", labels, exact, percent: (pie && Math.abs(sum - 100) < 3) || (exact && words.filter((w) => /\d\s?[%٪]/.test(w)).length >= flat.length),
    series: head.slice(1).map((name, i) => ({ name: cols > 2 ? name : "", values: values.map((r) => r[i]!) })),
  };
}

/** A table that is only a picture, as the model copied it: kept when its words are those of the picture. */
export function tableFrom(text: string, words: string[]): string[][] | null {
  const rows = csvRows(text), cols = rows[0]?.length ?? 0, said = plain(words.join(" ")).replace(/ /g, "");
  if (rows.length < 2 || cols < 2 || rows.some((r) => r.length !== cols) || !words.length) return null;
  const cells = rows.flat().map((c) => plain(c).replace(/ /g, "")).filter(Boolean), there = (c: string) => said.includes(c);
  return cells.filter((c) => /\d/.test(c)).every(there) && cells.filter(there).length >= cells.length * 0.85 ? rows : null;
}

/** What was measured and what the model read, side by side: null when they do not tell the same thing.
 *  The figure of the model, a round one, is taken only when it is inside the error of the measure. */
export function agreed(m: PdfChart, r: PdfChart): PdfChart | null {
  if (m.labels.length !== r.labels.length || m.series.length !== r.series.length) return null;
  const at = m.labels.map((l) => r.labels.findIndex((x) => plain(x) === plain(l)));
  if (new Set(at).size !== at.length || at.includes(-1)) return null;
  const from = m.series.map((s, i) => (m.series.length === 1 ? 0 : s.name ? r.series.findIndex((x) => plain(x.name) === plain(s.name)) : i));
  if (new Set(from).size !== from.length || from.includes(-1)) return null;
  const top = Math.max(...m.series.flatMap((s) => s.values.map(Math.abs))), error = top * (m.type === "line" ? 0.004 : 0.007);
  let same = true;
  const series = m.series.map((s, i) => ({
    ...s, values: s.values.map((v, k) => {
      const w = r.series[from[i]].values[at[k]], d = Math.abs(v - w);
      if (d > top * 0.03) same = false;
      return d <= error ? w : v;
    }),
  }));
  return same ? { ...m, series, by: r.by, checked: true } : null;
}

/** Maps, schemas, tables and charts that are only pictures are explained; not the logos, the photos or the signatures. */
const EXPLAINED = /^(geographical_map|topographical_map|flow_chart|engineering_drawing|scatter_plot|box_plot|bar_chart|line_chart|pie_chart|table|screenshot_from_computer|full_page_image|other)$/;
const EXPLAIN = {
  fr: "Regarde cette image tirée d'un document. En 2 à 4 phrases courtes, en français, dis ce qu'elle montre : le sujet, ce que veulent dire les couleurs ou la légende, les lieux ou les éléments qui ressortent. Dis seulement ce qui se voit ; recopie les noms et les nombres exactement comme ils sont écrits. Pas d'introduction, pas de liste.",
  ar: "انظر إلى هذه الصورة المأخوذة من وثيقة. في جملتين إلى أربع جمل قصيرة بالعربية، قل ماذا تُظهر: الموضوع، ومعنى الألوان أو مفتاح الخريطة، والأماكن أو العناصر البارزة. قل فقط ما يُرى، وانقل الأسماء والأرقام كما هي مكتوبة بالضبط. دون مقدمة ودون قائمة.",
  en: "Look at this picture taken from a document. In 2 to 4 short sentences in English, say what it shows: the subject, what the colours or the legend mean, the places or items that stand out. Say only what can be seen; copy names and numbers exactly as written. No introduction, no list.",
};
/** In the language of the document, not another one. */
const spoken = (t: string, lang: Lang) => (lang === "ar" ? /[\u0600-\u06ff]{3}/.test(t) : !/[\u0600-\u06ff]{3}[^(]{0,40}[\u0600-\u06ff]{3}/.test(t) && (lang === "en" || (t.match(/\b(les?|la|des|du|une?|est|sont|et|dans|sur|par|montre)\b/gi)?.length ?? 0) > (t.match(/\b(the|of|is|are|and|with|shows?|this)\b/gi)?.length ?? 0)));

/** The sentences whose figures are written on the picture. */
export function onlySeen(text: string, words: string[]): string {
  const said = new Set(words.flatMap((w) => [...w.matchAll(/\d[\d.,\u00a0\u202f ]*/g)].flatMap((m) => [num(m[0].trim()), ...m[0].split(/[ \u00a0\u202f]/).map(num)])).filter((v) => v !== null));
  // A name in quotes is a copy: it must be written on the picture, letter for letter.
  const names = ` ${plain(words.join(" "))} `, copied = (x: string) => [...x.matchAll(/["“«]\s*([^"“”«»]{2,60}?)\s*["”»]/g)].every((m) => names.includes(` ${plain(m[1])} `));
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/\*\*|^#+\s*/gm, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?؟])\s+/)
    .filter((x) => [...x.matchAll(/\d[\d.,\u00a0\u202f]*\d|\d/g)].every((m) => said.has(num(m[0]) ?? NaN)) && copied(x) && !/\b(I cannot|I can't|je ne peux pas|as an AI)\b/i.test(x) && /[.!?؟]$/.test(x)).slice(0, 5).join(" ");
}

/** The charts of these pages that have no data yet, or that were only measured, are shown to a model. Gives how many could not be read. */
export async function readFigures(p: string, o: { model?: string; onStatus?: (s: string) => void; signal?: AbortSignal } = {}): Promise<{ unread: number; needsModel: boolean }> {
  const pages = doclingPages(p), pictures = [...pages.values()].flatMap((d) => d.blocks.filter((b) => b.file && fs.existsSync(b.file) && (!b.chart || (!b.chart.exact && !b.chart.by)) && !b.rows && (b.sure ?? 0) > 0.4 && b.width! > 160 && b.height! > 110));
  const charts = pictures.filter((b) => CHARTS.test(b.kind ?? "")), todo = [...charts, ...pictures.filter((b) => !charts.includes(b) && EXPLAINED.test(b.kind ?? ""))].slice(0, 40);
  if (!todo.length) return { unread: 0, needsModel: false };
  const models = await listModels().catch(() => []);
  // The small model of IBM only reads charts; the model of the conversation reads and explains.
  const granite = models.find((m) => /granite[-_.]?(vision|chart)/i.test(m.name) && m.vision !== false) ?? null;
  const asked = await resolveModel(o.model).catch(() => null), mine = asked?.vision ? asked : null;
  const without = charts.filter((b) => !b.chart).length;
  if (!granite && !mine) return { unread: without, needsModel: without > 0 };
  const text = [...pages.values()].flatMap((d) => d.blocks.map((b) => b.text ?? "")).join(" ");
  const lang: Lang = /[\u0600-\u06ff]/.test(text) && (text.match(/[\u0600-\u06ff]/g)!.length > (text.match(/[A-Za-z]/g)?.length ?? 0)) ? "ar" : /\b(les?|des|du|une?|est|pour|dans|sur|par)\b/i.test(text) ? "fr" : "en";
  const look = async (m: ModelInfo, b: PdfBlock, ask: string): Promise<string> => {
    const time = AbortSignal.timeout(240_000), small = m === granite;
    if (m.provider) {
      const picture = { role: "user", content: ask, images: [fs.readFileSync(b.file!).toString("base64")] };
      return await apiChat({ model: m.name, messages: [picture], think: false }, o.signal ? AbortSignal.any([o.signal, time]) : time, () => {}, () => {}).then((r) => r.content, () => {
        if (o.signal?.aborted) throw new Error("stopped");
        return "";
      });
    }
    const r = await wholeChat({
        model: m.name, stream: false, ...(m.thinking ? { think: false } : {}), options: { temperature: 0, num_ctx: small ? 8192 : NUM_CTX, num_predict: 1500 }, ...(small ? { keep_alive: "1m" } : {}),
        messages: [{ role: "user", content: ask, images: [fs.readFileSync(b.file!).toString("base64")] }],
      }, o.signal ? AbortSignal.any([o.signal, time]) : time, small).catch((e) => {
      if (o.signal?.aborted) throw new Error("stopped");
      return null;
    });
    return r?.ok ? String((await r.json().catch(() => null))?.message?.content ?? "") : "";
  };
  let unread = 0;
  for (const [i, b] of todo.entries()) {
    if (o.signal?.aborted) throw new Error("stopped");
    const note = `${b.file}.json`, by = [granite?.name, mine?.name].filter(Boolean).join(" + "), isChart = charts.includes(b);
    // Already looked at by the same models.
    if (fs.existsSync(note) && JSON.parse(fs.readFileSync(note, "utf-8")).by === by) { if (isChart && !b.chart) unread++; continue; }
    o.onStatus?.(`${b.chart ? "checking the chart" : isChart ? "reading the chart" : "looking at the picture"} ${i + 1} of ${todo.length}…`);
    let chart: PdfChart | null = null, rows: string[][] | null = null, says = "", answered = false;
    if (b.chart) {
      // Measured already: a second reading, by a model, makes the figures surer.
      const m = (granite ?? mine)!, t = await look(m, b, m === granite && /4[._]1/.test(m.name) ? "<chart2csv>" : ASK), read = chartFrom(t, b);
      const both = read && agreed(b.chart, { ...read, by: m.name });
      if (t) fs.writeFileSync(note, JSON.stringify({ by, ...(both ? { chart: both } : {}) }));
      continue;
    }
    if (b.kind === "table" && mine) {
      const t = await look(mine, b, "Copy this table as CSV: the same rows and columns, every cell exactly as it is written, in its language, in double quotes. Only the CSV, nothing else.");
      answered ||= Boolean(t);
      rows = tableFrom(t, b.words ?? []);
    }
    for (const m of isChart ? [granite, mine] : []) {
      if (!m || chart) continue;
      const t = await look(m, b, m === granite && /4[._]1/.test(m.name) ? "<chart2csv>" : ASK);
      answered ||= Boolean(t);
      chart = chartFrom(t, b);
      if (chart) chart.by = m.name;
    }
    if (!chart && !rows && mine) {
      const t = await look(mine, b, EXPLAIN[lang]);
      answered ||= Boolean(t);
      if (spoken(t, lang)) says = onlySeen(t, b.words ?? []);
    }
    if (isChart && !chart) unread++;
    if (answered) fs.writeFileSync(note, JSON.stringify({ by, ...(chart ? { chart } : {}), ...(rows ? { rows, heads: [0] } : {}), ...(says ? { says } : {}) }));
  }
  return { unread, needsModel: false };
}

export type Lang = "ar" | "fr" | "en";
export const SAY = {
  ar: { measured: "القيم مقروءة من الرسم الأصلي: تقريبية (≈)", ocr: "الأرقام مقروءة من صورة: يستحسن التحقق منها", original: "الأصل", redrawn: "الرسم الجديد", value: "القيمة", item: "البيان", share: "النسبة", seen: "وصف الصورة:" },
  fr: { measured: "Valeurs lues sur le graphique d'origine : approximatives (≈)", ocr: "Chiffres lus sur une image : à vérifier", original: "Original", redrawn: "Refait", value: "Valeur", item: "Libellé", share: "Part", seen: "Ce que montre l’image :" },
  en: { measured: "Values read from the original chart: approximate (≈)", ocr: "Figures read from a picture: to be checked", original: "Original", redrawn: "Redrawn", value: "Value", item: "Item", share: "Share", seen: "What the picture shows:" },
};

/** The data of a picture as a table, for the tools that read the text of a PDF. */
export function figureRows(b: PdfBlock, lang: Lang = "en"): string[][] | null {
  if (!b.chart) return null;
  const c = b.chart, one = c.series.length === 1;
  return [[SAY[lang].item, ...c.series.map((s) => s.name || (one && c.title) || SAY[lang].value)], ...c.labels.map((l, i) => [l, ...c.series.map((s) => (c.exact ? "" : "≈ ") + String(s.values[i]))])];
}
