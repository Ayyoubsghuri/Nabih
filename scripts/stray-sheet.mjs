// For the tests: a long Word table (second argument), and a small Excel file whose sheet claims to go down to the last cell of Excel.
import fs from "node:fs";
import * as XLSX from "xlsx";
const ws = XLSX.utils.aoa_to_sheet([["Nom", "CIN"], ["Said", "Q777777"]]);
const wb = { SheetNames: ["Feuil1"], Sheets: { Feuil1: ws } };
const { default: JSZip } = await import("jszip");
const zip = await JSZip.loadAsync(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
const f = "xl/worksheets/sheet1.xml";
zip.file(f, (await zip.file(f).async("string")).replace(/<dimension ref="[^"]*"/, '<dimension ref="A1:XFD1048576"').replace("</sheetData>", '<row r="1048576"><c r="XFD1048576" t="str"><v> </v></c></row></sheetData>'));
fs.writeFileSync(process.argv[2], await zip.generateAsync({ type: "nodebuffer" }));
if (process.argv[3]) {
  const p = (t) => `<w:tc><w:tcPr><w:tcW w:w="1200" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/></w:rPr><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const line = (c) => `<w:tr>${c.map(p).join("")}</w:tr>`;
  const rows = Array.from({ length: 10000 }, (_, i) => line([i, `Q${150000 + i}`, `Person ${i}`, "المركز", "تقني", 2021]));
  // Then one form per person: "Nom | Alami".
  const form = [["Alami", "K700001", "0661000001"], ["Tazi", "K700002", "0661000002"]].map((v) => `<w:tbl>${["Nom", "CIN", "Telephone"].map((n, i) => line([n, v[i]])).join("")}</w:tbl><w:p/>`).join("");
  const doc = new JSZip();
  doc.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  doc.file("_rels/.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  doc.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>${line(["No", "CIN", "Nom", "Service", "Poste", "Annee"])}${rows.join("")}</w:tbl><w:p/>${form}</w:body></w:document>`);
  fs.writeFileSync(process.argv[3], await doc.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
