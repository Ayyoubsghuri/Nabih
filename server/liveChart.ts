/**
 * A chart for what is open on the screen (Word, PowerPoint, Paint): the model gives the figures, Nabih draws them to scale. Nothing is
 * measured by eye, so the picture is as true as the figures are.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PdfChart } from "./docling.ts";
import { svgToPng } from "./render.ts";
import { chartSvg } from "./smartWord.ts";

const S = { type: "string" };
export const CHART_SCHEMA = { kind: { type: "string", enum: ["bar", "line", "pie"] }, title: S, labels: { type: "array", items: S }, series: { type: "array", items: { type: "object", properties: { name: S, values: { type: "array", items: { type: "number" } } }, required: ["values"] } } };
export const CHART_HOW = 'kind (bar, line, pie), title, labels: ["Jan", "Feb"], series: [{name: "Sales", values: [12, 15]}], one value for each label. Only figures that the user gave or that stand in what is open; never invented ones';
const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/[\s\u00a0\u202f%]/g, "").replace(/^(-?\d+),(\d{1,2})$/, "$1.$2").replace(/,(?=\d{3}\b)/g, "") || NaN));
/** The chart as the model gave it, or what is missing in it. */
export function chartOf(v: any): PdfChart | string {
  const labels = (Array.isArray(v?.labels) ? v.labels : []).map((l: unknown) => String(l).replace(/\s+/g, " ").trim().slice(0, 60));
  const given = Array.isArray(v?.series) ? v.series : Array.isArray(v?.values) ? [{ values: v.values }] : [];
  // [12, 15] alone is one series.
  const series = (given.length && given.every((s: any) => typeof s === "number" || typeof s === "string") ? [{ values: given }] : given).slice(0, 6).map((s: any, i: number) => ({ name: String(s?.name ?? (i ? `Series ${i + 1}` : "")).slice(0, 40), values: (Array.isArray(s?.values) ? s.values : Array.isArray(s?.data) ? s.data : []).map(num) }));
  if (!labels.length || labels.length > 40) return "a chart needs labels: 1 to 40 names";
  if (!series.length) return "a chart needs series: [{name, values: [figures]}]";
  const off = series.find((s: any) => s.values.length !== labels.length);
  if (off) return `a chart needs one value for each label: ${labels.length} labels, ${off.values.length} values${off.name ? ` in "${off.name}"` : ""}`;
  if (series.some((s: any) => s.values.some((n: number) => !Number.isFinite(n)))) return "the values of a chart are figures only";
  const kind = String(v.kind ?? v.type ?? "bar").toLowerCase(), type = /pie|donut|secteur|camembert/.test(kind) ? "pie" : /line|area|courbe/.test(kind) ? "line" : "bar";
  if (type === "pie" && (series.length > 1 || series[0].values.some((n: number) => n < 0) || !series[0].values.some((n: number) => n > 0))) return "a pie shows one series of figures above 0: use bar";
  return { type, title: String(v.title ?? "").trim().slice(0, 120), labels, series, exact: true };
}
const esc = (s: string) => s.replace(/[&<>]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[x]!);
/** Its picture, with the title above it. */
export function chartPicture(c: PdfChart): string {
  const svg = chartSvg(c), body = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, ""), up = c.title ? 70 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 ${640 + up}" width="1280" height="${640 + up}" font-family="Arial, sans-serif" fill="#333"><rect width="1280" height="${640 + up}" fill="#fff"/>${up ? `<text x="640" y="48" text-anchor="middle" font-size="34" font-weight="700">${esc(c.title)}</text>` : ""}<g transform="translate(0,${up})">${body}</g></svg>`;
}
let draw = svgToPng;
/** For the tests. */
export const setChartDraw = (f: typeof svgToPng) => (draw = f);
/** The file of the picture, in a place of its own: removed with forget() when it stands where it belongs. */
export async function chartPng(c: PdfChart): Promise<{ file: string; forget: () => void }> {
  const r = await draw(chartPicture(c));
  if (!r) throw new Error("the chart could not be drawn");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih-chart-")), file = path.join(dir, "chart.png");
  fs.writeFileSync(file, r.png);
  return { file, forget: () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* still held: a temporary folder */ } } };
}
