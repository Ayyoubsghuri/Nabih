/** Installs Docling as the app does and reads two samples: a report with a table, and a scan (used by the Windows build). */
import { executeTool } from "../server/tools.ts";
import { doclingState, installDocling } from "../server/docling.ts";
import fs from "fs";
import path from "path";
import { UPLOADS } from "../server/config.ts";

const t = Date.now();
let last = "";
await installDocling((s) => { if (s.replace(/\d+/g, "") !== last) console.log((last = s.replace(/\d+/g, "")) && s); });
console.log(doclingState(), `installed in ${Math.round((Date.now() - t) / 1000)} s`);
fs.mkdirSync(UPLOADS, { recursive: true });
for (const f of ["table.pdf", "scan.pdf"]) {
  const at = Date.now();
  fs.copyFileSync(path.join("scripts", "samples", f), path.join(UPLOADS, f));
  const r = await executeTool("read_document", { path: `uploads/${f}` });
  const said = typeof r === "string" ? r : r.text;
  console.log(`--- ${f}: ${Date.now() - at} ms\n${said}`);
  if (!/ألف;.*الملفات = 128400/.test(said) || !/جيم;.*الملفات = 9840/.test(said)) throw new Error(`${f} was not read well`);
}
const w = await executeTool("convert_file", { path: "uploads/table.pdf", to: "docx" });
console.log(typeof w === "string" ? w : w.text);
if (!/layout of the PDF/.test(typeof w === "string" ? w : w.text)) throw new Error("Docling did not make the Word file");
// Charts are understood, and made again in the Word file.
fs.copyFileSync(path.join("scripts", "samples", "charts.pdf"), path.join(UPLOADS, "charts é محضر.pdf"));
const c = await executeTool("read_document", { path: "uploads/charts é محضر.pdf" }), data = typeof c === "string" ? c : c.text;
console.log(data);
if (!/128400/.test(data) || !/15260/.test(data)) throw new Error("The chart was not read");
const v = await executeTool("convert_file", { path: "uploads/charts é محضر.pdf", to: "docx" }), made = typeof v === "string" ? v : v.text;
console.log(made);
if (!/4 chart\(s\) made again/.test(made)) throw new Error("The charts were not made again");
// The libraries for the graphics card: this computer has none, so they must load, say so, and read on the processor with the same result.
if (process.platform === "win32") {
  const { doclingCard, readWithDocling, doclingPages } = await import("../server/docling.ts");
  const at = Date.now(), shown = setInterval(() => void doclingCard.state().then((s) => console.log(s.step)), 20_000);
  await doclingCard.install(true).finally(() => clearInterval(shown));
  const s = await doclingCard.state();
  console.log("card:", s, `${Math.round((Date.now() - at) / 1000)} s`);
  if (!/does not see the card/.test(s.error)) throw new Error("the libraries of the card did not load");
  process.env.NABIH_DOCLING_CARD_TEST = "1";
  const f = path.join(UPLOADS, "scan again.pdf");
  fs.copyFileSync(path.join("scripts", "samples", "scan.pdf"), f);
  fs.appendFileSync(f, "\n% again\n");
  const lines: string[] = [];
  await readWithDocling(f, { onStatus: (l) => lines.push(l) });
  console.log(lines.join("\n"), await doclingCard.state());
  if (!/128400/.test(JSON.stringify([...doclingPages(f).values()]))) throw new Error("the scan was not read with the libraries of the card");
}
process.exit(0);
