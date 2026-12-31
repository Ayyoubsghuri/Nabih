/** tsx scripts/test-archive.ts: an archive made and opened again with Arabic names and a password, a .rar opened, on this system. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih أرشيف "));
process.env.NABIH_WORK_DIR = dir;
const { archive } = await import("../server/archive.ts");
let bad = 0;
const is = (what: string, ok: boolean, saw = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : saw}`); if (!ok) bad++; };
const put = (p: string, t: string | Buffer) => (fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }), fs.writeFileSync(path.join(dir, p), t));
const read = (p: string) => { try { return fs.readFileSync(path.join(dir, p), "utf-8"); } catch { return ""; } };
put("uploads/عمل/تقرير 1.txt", "مرحبا");
put("uploads/عمل/sub/n.txt", "x\n".repeat(50_000));
for (const [format, password] of [["zip", ""], ["zip", "1234"], ["7z", "سر 1"], ["tar.gz", ""]]) {
  const m = await archive({ action: "create", zip: `t.${format}`, format, paths: ["uploads/عمل"], password }), file = m.links?.[0];
  if (password) is(`${format}: the password is asked for`, /password/.test((await archive({ action: "extract", zip: path.relative(dir, file ?? "x") })).text));
  const r = await archive({ action: "extract", zip: path.relative(dir, file ?? "x"), to: `resultats/o-${format}${password ? "-p" : ""}`, password });
  is(`${format}${password ? " with a password" : ""}`, read(`resultats/o-${format}${password ? "-p" : ""}/عمل/تقرير 1.txt`) === "مرحبا", `${m.text} | ${r.text}`);
}
// A .rar of one file, "a.txt" = "hello nabih", stored: written by hand after the public description of the format.
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
const block = (body: number[]) => { const b = Buffer.from([body.length, ...body]), c = Buffer.alloc(4); c.writeUInt32LE(crc(b)); return Buffer.concat([c, b]); };
const text = Buffer.from("hello nabih"), sum = Buffer.alloc(4);
sum.writeUInt32LE(crc(text));
put("uploads/a.rar", Buffer.concat([Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]), block([1, 0, 0]), block([2, 2, text.length, 4, text.length, 0x20, ...sum, 0, 0, 5, ...Buffer.from("a.txt")]), text, block([5, 0, 0])]));
const rar = await archive({ action: "extract", zip: "uploads/a.rar" });
is("rar", read("resultats/a/a.txt") === "hello nabih", rar.text);
is("nothing is left behind", !fs.readdirSync(path.join(dir, ".nabih")).some((n) => n.startsWith("archive-")));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
