import { pictureLinks, pictureUrl } from "@/src/lib/picture";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { ChartData, DocumentData, SpreadsheetData } from "@/src/types/chat";

function sanitizeFileName(name: string, fallbackExt: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*]+/g, "-")
    .replace(/\s+/g, "-");
  if (!cleaned) return `nabih-file.${fallbackExt}`;
  return cleaned.toLowerCase().endsWith(`.${fallbackExt}`)
    ? cleaned
    : `${cleaned.replace(/\.(xlsx|csv|pdf|md|svg|docx)$/i, "")}.${fallbackExt}`;
}

const ARABIC = /[\u0600-\u06FF]/;
const escapeHtml = (v: unknown) =>
  String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const inline = (t: string) => escapeHtml(t)
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, src: string) => `<img alt="${alt}" src="${/^(?:https?:|data:)/.test(src) ? src : window.location.origin + pictureUrl(src)}" onerror="this.remove()">`)
    .replace(/&lt;br\s*\/?&gt;/g, "<br>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

function tableHtml(columns: Array<string | number>, rows: Array<Array<string | number>>): string {
  return `<table><thead><tr>${columns.map((c) => `<th>${inline(String(c))}</th>`).join("")}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${inline(String(c ?? ""))}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

/** Small Markdown -> HTML converter (headings, bullets, tables, bold) for print exports. */
function markdownToHtml(md: string): string {
  const lines = pictureLinks(md).split(/\r?\n/);
  const html: string[] = [];
  let list = false;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!/^[-*] /.test(s) && list) {
      html.push("</ul>");
      list = false;
    }
    if (!s) continue;
    if (s.startsWith("|")) {
      const block: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) block.push(lines[i++].trim());
      i--;
      const cells = block
        .filter((l) => !/^\|?\s*:?-{2,}/.test(l))
        .map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      html.push(tableHtml(cells[0] ?? [], cells.slice(1)));
    } else if (s.startsWith("### ")) html.push(`<h3>${inline(s.slice(4))}</h3>`);
    else if (s.startsWith("## ")) html.push(`<h2>${inline(s.slice(3))}</h2>`);
    else if (s.startsWith("# ")) html.push(`<h1>${inline(s.slice(2))}</h1>`);
    else if (/^[-*] /.test(s)) {
      if (!list) html.push("<ul>");
      list = true;
      html.push(`<li>${inline(s.slice(2))}</li>`);
    } else html.push(`<p>${inline(s)}</p>`);
  }
  if (list) html.push("</ul>");
  return html.join("\n");
}

/**
 * jsPDF's built-in fonts cannot draw Arabic, so Arabic content is exported with the browser's
 * print dialog ("Save as PDF"), which shapes Arabic and lays it out right-to-left.
 */
async function printAsPdf(title: string, bodyHtml: string) {
  const rtl = ARABIC.test(title + bodyHtml);
  const w = window.open("", "_blank");
  if (!w) {
    alert("Allow pop-ups to export the PDF.");
    return;
  }
  // The window is opened first (a click may do that), then the look comes from Nabih's server.
  const css = await fetch(`/api/paper.css?rtl=${rtl ? 1 : 0}`).then((r) => (r.ok ? r.text() : ""), () => "") || "body{font-family:Arial,sans-serif;line-height:1.7}";
  w.document.write(`<!doctype html><html lang="${rtl ? "ar" : "fr"}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>${css}
p,li,td,th{unicode-bidi:plaintext;text-align:start}@page{size:A4;margin:16mm 12mm 18mm}@page{@bottom-center{content:counter(page);font:9pt Arial;color:#5F6B66}}</style></head><body>${bodyHtml.replace(/^<h1>/, '<h1 class="title">')}<script>window.onload=()=>document.fonts.ready.then(()=>window.print())<\/script></body></html>`);
  w.document.close();
}

/** Ask the Nabih server to build a right-to-left aware Word file from Markdown. */
export async function exportDocumentToDocx(name: string, docData: DocumentData) {
  let body = docData.body;
  if (docData.tableColumns?.length && docData.tableRows?.length) {
    body += `\n\n| ${docData.tableColumns.join(" | ")} |\n| ${docData.tableColumns.map(() => "---").join(" | ")} |\n`;
    body += docData.tableRows.map((r) => `| ${r.map((c) => String(c ?? "")).join(" | ")} |`).join("\n");
  }
  const res = await fetch("/api/export/docx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: sanitizeFileName(name, "docx"), title: docData.subtitle ?? "", body }),
  });
  if (!res.ok) {
    alert("Word export failed.");
    return;
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFileName(name, "docx");
  a.click();
  URL.revokeObjectURL(url);
}

/** Every sheet as it is now: the one that is shown is the data itself. */
export const allSheets = (d: SpreadsheetData): SpreadsheetData[] => {
  const { sheets, at = 0, file: _, ...now } = d;
  return sheets?.length ? sheets.map((s, i) => (i === at ? now : s)) : [now];
};

/** Nabih's server gives the file its look; without it, the plain one. */
export async function exportSpreadsheetToXlsx(name: string, data: SpreadsheetData) {
  const all = allSheets(data);
  const r = await fetch("/api/export/xlsx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, sheet: data.sheetName, columns: data.columns, rows: data.rows, keep: data.keep, twice: data.twice, sheets: all.length > 1 ? all : undefined }) }).catch(() => null);
  if (r?.ok) {
    const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
    a.href = url;
    a.download = sanitizeFileName(name, "xlsx");
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const wb = XLSX.utils.book_new();
  for (const s of all) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([s.columns, ...s.rows]), (s.sheetName || "Sheet1").replace(/[\\/?*:[\]]/g, " ").slice(0, 31), true);
  XLSX.writeFile(wb, sanitizeFileName(name, "xlsx"));
}

export function exportSpreadsheetToCsv(name: string, data: SpreadsheetData) {
  const aoa: Array<Array<string | number>> = [data.columns, ...data.rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFileName(name, "csv");
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSpreadsheetToPdf(name: string, data: SpreadsheetData) {
  if (ARABIC.test(name + JSON.stringify(data.columns) + JSON.stringify(data.rows.slice(0, 200)))) {
    printAsPdf(name, `<h1>${escapeHtml(name.replace(/\.xlsx$/i, ""))}</h1><p class="sub">${escapeHtml(data.sheetName)} · ${data.rows.length}</p>${tableHtml(data.columns, data.rows)}`);
    return;
  }
  const doc = new jsPDF({ orientation: data.columns.length > 5 ? "landscape" : "portrait" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(name.replace(/\.xlsx$/i, ""), 14, 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(100);
  doc.text(`Sheet: ${data.sheetName} · ${data.rows.length} rows · Exported ${new Date().toLocaleDateString()}`, 14, 25);

  autoTable(doc, {
    startY: 32,
    head: [data.columns],
    body: data.rows.map((r) => r.map((c) => String(c ?? ""))),
    theme: "grid",
    headStyles: {
      fillColor: [24, 24, 27],
      textColor: [250, 250, 250],
      fontStyle: "bold",
      fontSize: 9,
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [39, 39, 42],
    },
    alternateRowStyles: {
      fillColor: [244, 244, 245],
    },
    margin: { left: 14, right: 14 },
  });

  doc.save(sanitizeFileName(name, "pdf"));
}

export async function importSpreadsheetFile(file: File): Promise<{
  name: string;
  spreadsheet: SpreadsheetData;
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array" });
  const normalizedName = file.name.toLowerCase().endsWith(".xlsx")
    ? file.name
    : `${file.name.replace(/\.(csv|xls|xlsx)$/i, "")}.xlsx`;
  const sheets = wb.SheetNames.map((n) => readSheet(wb.Sheets[n], n)).filter((s, i) => i === 0 || s.rows.some((r) => r.some((v) => v !== "")));
  return { name: normalizedName, spreadsheet: { ...(sheets[0] ?? readSheet({}, "Sheet1")), ...(sheets.length > 1 ? { sheets, at: 0 } : {}) } };
}
function readSheet(ws: XLSX.WorkSheet, sheetName: string): SpreadsheetData {
  const aoa = XLSX.utils.sheet_to_json<Array<string | number>>(ws, {
    header: 1,
    defval: "",
  });

  const headerRow = aoa[0] ?? [];
  const columns =
    headerRow.length > 0
      ? headerRow.map((h, i) => String(h || `Column ${i + 1}`))
      : ["Column 1", "Column 2"];

  const rows = aoa.slice(1).map((row) =>
    columns.map((_, colIdx) => {
      const val = row[colIdx];
      if (typeof val === "number" && Number.isFinite(val)) return val;
      const str = String(val ?? "");
      if (str.trim() !== "" && /^-?\d+(\.\d+)?$/.test(str.trim())) {
        return Number(str.trim());
      }
      return str;
    })
  );

  return { sheetName, columns, rows: rows.length > 0 ? rows : [columns.map(() => "")] };
}

export function exportDocumentToPdf(name: string, docData: DocumentData) {
  if (/!\[[^\]]*\]\(/.test(docData.body) || ARABIC.test(name + (docData.subtitle ?? "") + docData.body + JSON.stringify(docData.tableRows ?? []))) {
    const title = name.replace(/\.(pdf|md|txt|docx)$/i, "");
    printAsPdf(
      title,
      `${docData.subtitle ? `<h1>${escapeHtml(docData.subtitle)}</h1>` : ""}${markdownToHtml(docData.body)}${
        docData.tableColumns?.length && docData.tableRows?.length ? tableHtml(docData.tableColumns, docData.tableRows) : ""
      }`
    );
    return;
  }
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 56;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 52) {
      pdf.addPage();
      y = 54;
    }
  };

  // The title of the document, when it has one: never the name of the file.
  if (docData.subtitle) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(20);
    pdf.setTextColor(18, 18, 22);
    const titleLines = pdf.splitTextToSize(docData.subtitle, maxWidth);
    pdf.text(titleLines, margin, y);
    y += titleLines.length * 24 + 10;
  }

  // Render simplified markdown lines cleanly
  const lines = docData.body.split("\n");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      y += 8;
      continue;
    }

    if (line.startsWith("### ")) {
      ensureSpace(24);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);
      pdf.setTextColor(24, 24, 28);
      pdf.text(line.slice(4).replace(/\*\*/g, ""), margin, y);
      y += 18;
      continue;
    }

    if (line.startsWith("## ") || line.startsWith("# ")) {
      const text = line.replace(/^#{1,2}\s+/, "").replace(/\*\*/g, "");
      ensureSpace(28);
      y += 6;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(13.5);
      pdf.setTextColor(18, 18, 22);
      pdf.text(text, margin, y);
      y += 20;
      continue;
    }

    if (line.startsWith("- ") || line.startsWith("* ") || /^\d+\.\s+/.test(line)) {
      const bulletText = line
        .replace(/^[-*]\s+/, "•  ")
        .replace(/\*\*/g, "")
        .replace(/`/g, "");
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10.5);
      pdf.setTextColor(45, 45, 52);
      const wrapped = pdf.splitTextToSize(bulletText, maxWidth - 10);
      ensureSpace(wrapped.length * 15 + 4);
      pdf.text(wrapped, margin + 8, y);
      y += wrapped.length * 15 + 3;
      continue;
    }

    const plain = line.replace(/\*\*/g, "").replace(/`/g, "");
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10.5);
    pdf.setTextColor(45, 45, 52);
    const wrapped = pdf.splitTextToSize(plain, maxWidth);
    ensureSpace(wrapped.length * 15 + 6);
    pdf.text(wrapped, margin, y);
    y += wrapped.length * 15 + 5;
  }

  // Optional embedded data table
  if (
    docData.tableColumns &&
    docData.tableColumns.length > 0 &&
    docData.tableRows &&
    docData.tableRows.length > 0
  ) {
    ensureSpace(90);
    y += 14;
    autoTable(pdf, {
      startY: y,
      head: [docData.tableColumns],
      body: docData.tableRows.map((r) => r.map((c) => String(c ?? ""))),
      theme: "grid",
      margin: { left: margin, right: margin },
      headStyles: {
        fillColor: [24, 24, 27],
        textColor: [250, 250, 250],
        fontSize: 9.5,
      },
      bodyStyles: {
        fontSize: 9,
        textColor: [39, 39, 42],
      },
      alternateRowStyles: {
        fillColor: [245, 245, 247],
      },
    });
  }

  pdf.save(sanitizeFileName(name, "pdf"));
}

export function exportDocumentToMarkdown(name: string, docData: DocumentData) {
  let content = docData.subtitle ? `# ${docData.subtitle}\n\n` : "";
  content += docData.body;
  if (
    docData.tableColumns?.length &&
    docData.tableRows?.length
  ) {
    content += `\n\n| ${docData.tableColumns.join(" | ")} |\n`;
    content += `| ${docData.tableColumns.map(() => "---").join(" | ")} |\n`;
    for (const row of docData.tableRows) {
      content += `| ${row.map((c) => String(c ?? "")).join(" | ")} |\n`;
    }
  }
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFileName(name, "md");
  a.click();
  URL.revokeObjectURL(url);
}

export function exportChartToPdf(name: string, chart: ChartData) {
  const columns = [chart.xKey, ...chart.series.map((s) => s.label)];
  const rows = chart.data.map((d) => [
    String(d[chart.xKey] ?? ""),
    ...chart.series.map((s) => d[s.key] ?? ""),
  ]);
  exportDocumentToPdf(`${name}.pdf`, {
    subtitle: chart.subtitle || `${chart.chartType.toUpperCase()} chart dataset`,
    format: "pdf",
    body: `This PDF summarizes the underlying data for **${name}** (${chart.chartType} visualization, ${chart.data.length} records).`,
    tableColumns: columns,
    tableRows: rows,
  });
}

export function exportChartSvg(containerEl: HTMLElement | null, name: string) {
  const svg = containerEl?.querySelector("svg[data-chart]");
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGElement;
  // A file on its own has no theme: write the real colours and fonts in it.
  const theme = getComputedStyle(document.documentElement);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const serialized = new XMLSerializer().serializeToString(clone).replace(/var\((--[\w-]+)\)/g, (_m, v: string) => theme.getPropertyValue(v).trim().replace(/"/g, "'") || "inherit");
  const blob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFileName(name, "svg");
  a.click();
  URL.revokeObjectURL(url);
}
