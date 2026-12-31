/**
 * Writes the logo everywhere it is a file: public/logo.svg, build-res/icon.svg and .png, the icon of each theme (electron/icons), and those of
 * the phone app (android).
 *
 *     node scripts/build-logo.mjs
 *
 * The mark is the assistant: one flat head that is also a speech bubble, and two eyes. (In the window it takes the colours of the theme: src/components/brand/Brand.tsx.)
 * Needs a Chromium (playwright, or the browser given in CHROME).
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The colour of each theme. */
const THEMES = { ember: "#FF7417", cobalt: "#3B7BFF", emerald: "#17AE7B", slate: "#A3A6AF", amber: "#F5A524", horizon: "#1F86FF" };
/** The head, in a square of 512. */
export const bot = (c, eyes = "#fff") => `<path d="M176 104H336Q432 104 432 200V276Q432 372 336 372H252L176 434Q152 452 152 424V370Q80 356 80 276V200Q80 104 176 104Z" fill="${c}"/><g fill="${eyes}"><rect x="170" y="190" width="52" height="100" rx="26"/><rect x="290" y="190" width="52" height="100" rx="26"/></g>`;
const svg = (box, inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inside}</svg>\n`;
const icon = (c) => svg("0 0 512 512", `<rect x="16" y="16" width="480" height="480" rx="112" fill="#fff"/><rect x="18" y="18" width="476" height="476" rx="110" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="4"/><g transform="translate(256 256) scale(.88) translate(-256 -264)">${bot(c)}</g>`);
const logo = svg("72 88 368 368", bot(THEMES.ember));
/** Below 32 pixels the head is larger. */
const small = (c) => svg("0 0 512 512", `<rect x="8" y="8" width="496" height="496" rx="112" fill="#fff"/><g transform="translate(256 256) scale(1.12) translate(-256 -264)">${bot(c)}</g>`);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const to = (...p) => path.join(ROOT, ...p);
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage();
  const png = async (s, size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${s}`);
    return page.screenshot({ omitBackground: true });
  };
  fs.writeFileSync(to("public", "logo.svg"), logo);
  // On the dark page of the phone: yellow, like its buttons.
  fs.writeFileSync(to("android", "assets", "logo.svg"), svg("72 88 368 368", bot("#FBCB5E", "#202021")));
  fs.writeFileSync(to("build-res", "icon.svg"), icon(THEMES.ember));
  fs.writeFileSync(to("build-res", "icon.png"), await png(icon(THEMES.ember), 1024));
  for (const [name, c] of Object.entries(THEMES)) {
    fs.writeFileSync(to("electron", "icons", `${name}.png`), await png(icon(c), 256));
    // An .ico is a list of pictures, one for each size.
    const all = [];
    for (const n of [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]) all.push([n, await png(n < 32 ? small(c) : icon(c), n)]);
    const head = Buffer.alloc(6 + all.length * 16);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(all.length, 4);
    let at = head.length;
    all.forEach(([n, d], i) => {
      const o = 6 + i * 16;
      head[o] = head[o + 1] = n % 256;
      head.writeUInt16LE(1, o + 4);
      head.writeUInt16LE(32, o + 6);
      head.writeUInt32LE(d.length, o + 8);
      head.writeUInt32LE(at, o + 12);
      at += d.length;
    });
    fs.writeFileSync(to("electron", "icons", `${name}.ico`), Buffer.concat([head, ...all.map(([, d]) => d)]));
  }
  // The phone cuts the icon in the shape it likes: the head stays in the middle (66 of 108). Yellow on the dark of the app, so that the opening screen has no circle around it.
  fs.writeFileSync(to("android", "res", "drawable-xxxhdpi", "mark.png"), await png(svg("0 0 512 512", `<g transform="translate(256 256) scale(.62) translate(-256 -266)">${bot("#FBCB5E", "#202021")}</g>`), 432));
  await browser.close();
  console.log("the logo and the icons are written");
}
