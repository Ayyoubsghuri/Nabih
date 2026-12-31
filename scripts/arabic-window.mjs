/** Shown in a window of Windows by test-arabic.ps1: the same Arabic as it is and turned, and what the window answers when it is asked who it is. */
import fs from "node:fs";
import { ordersArabic, turned } from "../cli/arabic.mjs";

const lines = ["محمد المثال", "| محمد المثال | 16/5/1973 | حي مولاي رشيد رقم 21 | AB10001 | 9 796 |", "The person is محمد المثال (Mohamed).", "السلام عليكم، هذا ملف المصلحة (2024).", "| الأولاد، الإعلان، الآبار | مولاي | لائحة |"];
const put = (s) => process.stdout.write(s);
put("\x1b[2J\x1b[H\r\n  AS IT IS\r\n");
for (const l of lines) put(`  ${l}\r\n`);
put("\r\n  TURNED\r\n");
for (const l of lines) put(`${turned(`  ${l}`)}\r\n`);
put("\r\n");
const said = { ordersArabic: process.stdin.isTTY ? await ordersArabic(process.stdin, process.stdout) : null };
if (process.stdin.isTTY) {
  process.stdin.resume();
  process.stdin.setRawMode(true);
  let got = "";
  process.stdin.on("data", (b) => (got += b));
  for (const [n, q] of Object.entries({ DA1: "\x1b[c" })) {
    got = "";
    put(q);
    await new Promise((r) => setTimeout(r, 500));
    said[n] = JSON.stringify(got);
  }
}
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(WT_|TERM|COLORTERM|ConEmu)/i.test(k)));
fs.writeFileSync(process.argv[2], `${JSON.stringify({ said, env }, null, 1)}\n`);
await new Promise((r) => setTimeout(r, 12000));
process.exit(0);
