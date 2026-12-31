/** Makes data/design/previews/*.webp: the title slide and a page of each design, as Nabih really draws them. npx tsx scripts/deck-previews.mts */
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
process.env.NABIH_WORK_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), "previews-"));
const { chromium } = createRequire(import.meta.url)("playwright");
await import("../server/tools.ts");
const { create_presentation } = await import("../server/docTools.ts");
const { deckTemplates } = await import("../server/deckTemplates.ts");
const { deckOf, SLIDE_STYLE, SLIDE_FIT, inline } = await import("../server/pptxView.ts");
const { createCanvas, loadImage } = (await import("@napi-rs/canvas")) as any;
const out = path.resolve("data/design/previews");
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const one = async (t: { id: string }) => {
  const r = await create_presentation({
    filename: `${t.id}.pptx`, title: "Annual report", subtitle: "Results and next steps", theme: t.id,
    slides: [{ title: "Visits rise every year", bullets: ["48 200: visits this year", "+12%: in one year"], chart: { type: "bar", data: [{ label: "2023", value: 31 }, { label: "2024", value: 38 }, { label: "2025", value: 43 }, { label: "2026", value: 48 }] } } as any],
  });
  const d = await deckOf(r.links![0], inline), page = await browser.newPage({ viewport: { width: Math.round(d.width), height: Math.round(d.height) } });
  const shots: Buffer[] = [];
  for (const s of d.slides.slice(0, 2)) {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${SLIDE_STYLE}body{margin:0;padding:0;overflow:hidden}</style>${s}<script>${SLIDE_FIT}</script>`);
    await page.waitForTimeout(250);
    shots.push(await page.locator("body > *").first().screenshot());
  }
  await page.close();
  const c = createCanvas(960, 272), g = c.getContext("2d");
  for (const [i, b] of shots.entries()) g.drawImage(await loadImage(b), i * 482, 0, 478, 269);
  fs.writeFileSync(path.join(out, `${t.id}.webp`), await c.encode("webp", 82));
};
const todo = deckTemplates();
await Promise.all(Array.from({ length: 4 }, async () => { for (let t; (t = todo.shift()); ) await one(t); }));
await browser.close();
console.log(fs.readdirSync(out).length, "pictures,", Math.round(fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0) / 1024), "KB");
process.exit(0);
