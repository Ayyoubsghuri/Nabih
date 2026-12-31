/** ffmpeg, Playwright and HyperFrames as the app uses them, on this computer: with its Edge or Chrome, in a folder with an Arabic name. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih فيديو "));
process.env.NABIH_WORK_DIR = path.join(dir, "travail");
process.env.NABIH_APPS_DIR ||= path.join(dir, "apps");
const { ensureWorkDirs, WORK } = await import("../server/config.ts");
ensureWorkDirs();
const { executeTool } = await import("../server/tools.ts");
const { inRoom } = await import("../server/room.ts");
const { localBrowser } = await import("../server/localBrowser.ts");
const { closeAutomation } = await import("../server/automate.ts");
console.log("browser:", localBrowser(), "| electron:", process.versions.electron ?? "no");

async function step(what: string, tool: string, args: Record<string, unknown>, good: (r: any) => boolean) {
  const t = Date.now(), r: any = await inRoom(true, () => executeTool(tool, args));
  console.log(`\n${what}: ${((Date.now() - t) / 1000).toFixed(1)} s\n${r.text.slice(0, 1500)}`);
  if (!r.ok || !good(r)) {
    console.error(`FAILED: ${what}`);
    process.exit(1);
  }
  return r;
}
const file = (r: any) => path.join(WORK, r.links[0].path);
const made = (r: any) => r.links.length === 1 && fs.statSync(file(r)).size > 1000;

const film = await step("a film", "ffmpeg", { command: "ffmpeg -f lavfi -i testsrc2=d=4:s=640x360 -f lavfi -i sine=440:d=4 -pix_fmt yuv420p film.mp4" }, made);
fs.copyFileSync(file(film), path.join(WORK, "uploads", "فيديو العمل 1.mp4"));
fs.writeFileSync(path.join(WORK, "uploads", "ترجمة 1.srt"), "1\n00:00:00,200 --> 00:00:01,800\nمرحبا بكم\n", "utf-8");
await step("cut, with subtitles", "ffmpeg", { command: `ffmpeg -ss 1 -to 3 -i "uploads/فيديو العمل 1.mp4" -vf "subtitles='uploads/ترجمة 1.srt'" -c:a aac clip.mp4` }, (r) => made(r) && /0:02/.test(r.text));
await step("what it is", "ffmpeg", { command: `ffprobe "uploads/فيديو العمل 1.mp4"` }, (r) => /h264/.test(r.text) && /aac/.test(r.text));

const page = "data:text/html;charset=utf-8," + encodeURIComponent(`<title>t</title><ul><li>Rabat<li>Fès</ul><label>Nom <input oninput="document.title=this.value"></label>`);
await step("Playwright", "automate_browser", { script: `await page.goto(${JSON.stringify(page)}); await page.getByLabel("Nom").fill("سلا"); const rows = []; for (const l of await page.locator("li").all()) rows.push({ ville: await l.innerText() }); await writeExcel("villes.xlsx", rows); return [await page.title(), rows.length];` }, (r) => /سلا/.test(r.text) && r.links.length === 1);
await closeAutomation();

await step("HyperFrames", "html_video", { filename: "إعلان", media: ["uploads/فيديو العمل 1.mp4"], html: `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><style>body{margin:0}#root{position:relative;width:1280px;height:720px;background:#0f172a;color:#fff;font-family:"Cairo"}#t{position:absolute;right:80px;top:200px;font-size:90px}#v{position:absolute;left:60px;bottom:60px;width:400px}</style><script src="gsap.min.js"></script></head><body><div id="root" data-composition-id="main" data-start="0" data-duration="2" data-width="1280" data-height="720"><h1 id="t" class="clip" data-start="0" data-duration="2" data-track-index="1">حصيلة المشاريع</h1><video id="v" class="clip" muted playsinline src="assets/فيديو العمل 1.mp4" data-start="0" data-duration="2" data-track-index="2"></video></div><script>const tl=gsap.timeline({paused:true});tl.fromTo("#t",{opacity:0,x:100},{opacity:1,x:0,duration:.6},.1);window.__timelines=window.__timelines||{};window.__timelines["main"]=tl;</script></body></html>` }, (r) => made(r) && r.images?.length === 1);
if (process.env.NABIH_SEEN) fs.copyFileSync(path.join(WORK, "resultats", "إعلان.mp4"), process.env.NABIH_SEEN);
console.log("\nall good");
process.exit(0);
