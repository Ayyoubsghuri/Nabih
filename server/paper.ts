/** How a printed document looks: the style of the preview in the File Studio, for the PDF of the window and the PDF made from a file. */
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./config.ts";

/** The fonts of the preview (SIL Open Font License), put into the page itself. Arabic there is in the font of the system: Segoe UI on Windows; Plex when the system has none. */
const FACES: Array<[string, string, string]> = [["Paper-text", "dm-sans-latin-var", "100 1000"], ["Paper-title", "plus-jakarta-sans-latin-var", "200 800"], ...["400", "500", "700"].map((w): [string, string, string] => ["Paper-arabic", `ibm-plex-sans-arabic-arabic-${w}`, w])];
let faces = "";
function fontFaces(): string {
  try {
    return (faces ||= FACES.map(([name, file, weight]) => `@font-face{font-family:"${name}";font-weight:${weight};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(DATA_DIR, "fonts", `${file}.woff2`)).toString("base64")}) format("woff2")}`).join("\n"));
  } catch {
    return "";
  }
}
/** The same proportions and colours as .relay-prose and .doc-paper in src/index.css, for a page of paper. */
export function paperCss(rtl: boolean): string {
  const system = 'system-ui,"Segoe UI","Paper-arabic",Arial,sans-serif';
  return `${fontFaces()}
body{font-family:"Paper-text",${system};font-size:11.5pt;line-height:${rtl ? 1.75 : 1.62};color:#27272A;margin:0 6mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2,h3{font-family:"Paper-title",${system};font-weight:600;color:#111113;line-height:1.4;margin:1.15em 0 .4em;break-after:avoid${rtl ? "" : ";letter-spacing:-.015em"}}h1{font-size:1.35em}h2{font-size:1.2em}h3{font-size:1.08em;color:#18181B}
h1.title{font-size:1.5em;font-weight:700;margin:0 0 .8em}
p{margin:0 0 .78em;orphans:3;widows:3}b,strong{font-weight:600;color:#111113}.small,.sub{font-size:9.5pt;color:#71717A}.nth{padding-inline-start:18px;text-indent:-18px}a{color:#2563EB;text-decoration:none}
ul,ol{margin:.3em 0 .8em;padding-inline-start:1.45em}li{margin:0 0 .25em}li::marker{color:#71717A}
table{border-collapse:collapse;width:100%;margin:.85em 0;font-variant-numeric:tabular-nums}thead{display:table-header-group}tr{break-inside:avoid}td,th{border-bottom:1px solid #E4E4E7;padding:.45em .65em;font-size:10pt;line-height:1.5;text-align:start}th{font-family:"Paper-title",${system};background:#18181B;color:#FAFAFA;font-weight:600}th b{color:inherit}
.img{text-align:center}img{max-width:100%;max-height:230mm}`;
}
