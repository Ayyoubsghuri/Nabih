/**
 * A video from an HTML page: HyperFrames (HeyGen, Apache-2.0) draws each frame in Edge or Chrome, ffmpeg puts them together.
 * For the models of an API only: they write such a page well, a small model does not. All of it runs on this computer;
 * its statistics, its updates and its cloud are off. Its packages are those of data/hyperframes/packages.json, each one checked;
 * nothing of npm is run. The page of each video is kept, so that it can be changed.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dropDir, CLI, DATA_DIR, OUT, STATE, fileUrl, rel, safeName, workPath } from "./config.ts";
import { ffmpeg } from "./audio.ts";
import { moveTo } from "./ffmpegTool.ts";
import { agreed } from "./folder.ts";
import type { ToolOutput } from "./files.ts";
import { localBrowser } from "./localBrowser.ts";
import { whole } from "./room.ts";
import { HOME, cleanEnv, runProgram, smallEnv, unpack } from "./toolkit.ts";

type Say = ((s: string) => void) | undefined;
interface Pack { path: string; url: string; integrity: string; os?: string }
const LIST = path.join(DATA_DIR, "hyperframes", "packages.json");
const KEPT = path.join(STATE, "html_videos");
let installing: Promise<string> | null = null;

async function engine(say: Say): Promise<string> {
  const { version, packages } = JSON.parse(fs.readFileSync(LIST, "utf-8")) as { version: string; packages: Pack[] };
  const dir = path.join(HOME, `hyperframes-${version}`), ready = path.join(dir, "ready 2"), mods = path.join(dir, "node_modules");
  if (fs.existsSync(ready)) return path.join(mods, "hyperframes");
  if (process.arch !== "x64" || !["win32", "linux"].includes(process.platform)) throw new Error("this is not available for this computer. Use create_video.");
  if (!installing && CLI && !(await agreed("INSTALL HyperFrames for Nabih, one time (about 65 MB to download)", `It makes videos from HTML pages.\nIn Nabih's own folder: ${HOME}`))) throw new Error("not done: the user does not want to install it. Use create_video.");
  installing ??= (async () => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const todo = packages.filter((p) => !p.os || p.os === process.platform), total = todo.length;
    let done = 0;
    const one = async (p: Pack, i: number) => {
      const into = path.join(mods, ...p.path.split("/")), file = path.join(dir, `${i}.tgz`);
      let data: Buffer | null = null;
      for (let tries = 0; !data; tries++) {
        try {
          const r = await fetch(p.url, { signal: AbortSignal.timeout(120_000) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          data = Buffer.from(await r.arrayBuffer());
        } catch (e: any) {
          if (tries >= 3) throw new Error(`HyperFrames could not be downloaded (internet is needed the first time only). Try again. [${e?.cause?.message ?? e?.message}]`);
          await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1)));
        }
      }
      if (`sha512-${crypto.createHash("sha512").update(data).digest("base64")}` !== p.integrity) throw new Error("HyperFrames: a downloaded file is damaged; try again");
      fs.mkdirSync(into, { recursive: true });
      fs.writeFileSync(file, data);
      await unpack(file, into, true);
      say?.(`HyperFrames (first time only): ${Math.round((100 * ++done) / total)}%`);
    };
    const queue = todo.map((p, i) => () => one(p, i));
    await Promise.all(Array.from({ length: 6 }, async () => { for (let f = queue.shift(); f; f = queue.shift()) await f(); }));
    fs.writeFileSync(ready, version);
    return path.join(mods, "hyperframes");
  })().finally(() => (installing = null));
  return installing;
}

/** The fonts of Nabih, Arabic too, beside the page. */
function fonts(dir: string, html: string) {
  const from = path.join(DATA_DIR, "fonts"), css: string[] = [], names = new Set<string>();
  fs.mkdirSync(path.join(dir, "fonts"), { recursive: true });
  for (const f of fs.readdirSync(from)) {
    const m = /^(.+)-(arabic|latin)-(var|\d+)\.woff2$/.exec(f);
    if (!m) continue;
    const name = m[1].split("-").map((w) => (w === "ibm" ? "IBM" : w === "dm" ? "DM" : w[0].toUpperCase() + w.slice(1))).join(" ");
    names.add(name);
    if (!html.includes(name)) continue;
    fs.copyFileSync(path.join(from, f), path.join(dir, "fonts", f));
    css.push(`@font-face{font-family:"${name}";font-weight:${m[3] === "var" ? "100 900" : m[3]};src:url("fonts/${f}") format("woff2");unicode-range:${m[2] === "latin" ? "U+0-2FF,U+2000-206F,U+20A0-20CF,U+2190-22FF" : "U+600-6FF,U+750-77F,U+8A0-8FF,U+FB50-FDFF,U+FE70-FEFF,U+200C-200F"}}`);
  }
  return { css: css.join("\n"), names: [...names] };
}
const MARK = "/* fonts of Nabih */";
const REMOTE = /(?:\bsrc|\bhref|\bposter|data-composition-src)\s*=\s*["']?\s*(?:https?:)?\/\/[^"'\s>]+|url\(\s*["']?(?:https?:)?\/\/[^)]+|@import\s+["'][^"']+|\b(?:fetch|import)\s*\(\s*["'`](?:https?:)?\/\/[^"'`]+/gi;

export async function html_video(a: Record<string, any>, say: Say, signal?: AbortSignal): Promise<ToolOutput & { images?: string[]; web?: { url: string; path: string; kind: string } }> {
  if (!whole()) return { text: "ERROR: this one is for online models. Use create_video." };
  if (a.read) {
    const dir = path.join(await engine(say), "dist", "skills", "hyperframes", "references");
    const pages = fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)), page = pages.find((p) => p === String(a.read).trim());
    return page ? { text: `${fs.readFileSync(path.join(dir, `${page}.md`), "utf-8")}\n\n(In Nabih there is no command line, no Studio and no npx: this tool renders. Media and scripts are files given in media.)` } : { text: `ERROR: read is one of ${pages.join(", ")}` };
  }
  const exe = localBrowser();
  if (!exe) return { text: "ERROR: this needs Microsoft Edge or Google Chrome on the computer. Use create_video." };
  const stem = safeName(String(a.filename || a.change_of || "video")).replace(/\.\w{2,4}$/, "").slice(0, 80) || "video";
  const old = a.change_of ? path.join(KEPT, safeName(path.basename(String(a.change_of))).replace(/\.\w{2,4}$/, "")) : "";
  if (old && !fs.existsSync(path.join(old, "index.html"))) return { text: `ERROR: no page is kept for ${a.change_of}. Kept: ${fs.existsSync(KEPT) ? fs.readdirSync(KEPT).slice(-20).join(", ") : "none"}` };
  let html = String(a.html ?? "").replace(/^```html?\s*|\s*```$/g, "").trim() || (old ? fs.readFileSync(path.join(old, "index.html"), "utf-8") : "");
  if (!html) return { text: "ERROR: give html, the whole page (or change_of with replace)." };
  html = html.replace(new RegExp(`<style>${MARK.replace(/[/*]/g, "\\$&")}[\\s\\S]*?</style>`), "");
  for (const r of Array.isArray(a.replace) ? a.replace : []) {
    const n = html.split(String(r?.find ?? "")).length - 1;
    if (!r?.find || n !== 1) return { text: `ERROR: replace: ${n ? `these words are ${n} times in the page, give more of them` : "not in the page"}: ${String(r?.find ?? "").slice(0, 120)}` };
    html = html.replace(String(r.find), () => String(r.with ?? ""));
  }
  // The library the page asks for is the one that is there.
  html = html.replace(/(<script[^>]*\bsrc\s*=\s*["'])[^"']*gsap(?:@[\d.]+)?[^"']*?gsap(?:\.min)?\.js(["'])/gi, "$1gsap.min.js$2");
  const far = [...html.matchAll(REMOTE)].map((m) => m[0].slice(0, 100));
  if (far.length) return { text: `ERROR: the page may not load anything from the internet: ${far.slice(0, 5).join(" ; ")}. Get the pictures first (find_pictures, web_download), give them in media, and use assets/NAME. gsap.min.js is there. Fonts: write their name only.` };
  if (!/data-composition-id/.test(html) || !/data-duration/.test(html)) return { text: 'ERROR: the page needs its root: <div id="root" data-composition-id="main" data-start="0" data-duration="SECONDS" data-width="1920" data-height="1080">. read = "format" tells all of it.' };
  const long = Math.max(0, ...[...html.matchAll(/data-composition-id[^>]*?data-duration\s*=\s*["']?([\d.]+)|data-duration\s*=\s*["']?([\d.]+)[^>]*?data-composition-id/g)].map((m) => Number(m[1] ?? m[2])));
  if (long > 900) return { text: "ERROR: 15 minutes at most." };
  const media = (Array.isArray(a.media) ? a.media : a.media ? [a.media] : []).map((m: unknown) => workPath(String(m)));
  const lost = media.find((p) => !fs.existsSync(p) || !fs.statSync(p).isFile());
  if (lost) return { text: `ERROR: not found: ${rel(lost)}` };

  const own = await engine(say), tool = await ffmpeg(say);
  // The ffmpeg of Nabih comes without its ffprobe.
  const probe = path.join(own, "..", "@ffprobe-installer", `${process.platform}-x64`, process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
  if (process.platform !== "win32") fs.chmodSync(probe, 0o755);
  fs.mkdirSync(KEPT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(KEPT, ".new_"));
  try {
    if (old) fs.cpSync(old, dir, { recursive: true });
    fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
    for (const p of media) fs.copyFileSync(p, path.join(dir, "assets", path.basename(p)));
    const gsap = path.join(own, "dist", "vendor", "npm");
    const g = fs.readdirSync(gsap).filter((n) => n.startsWith("gsap@")).sort().pop();
    if (g) fs.copyFileSync(path.join(gsap, g, "dist", "gsap.min.js"), path.join(dir, "gsap.min.js"));
    const missing = [...new Set([...html.matchAll(/["'(]((?:\.\/)?assets\/[^"')?#]+)/g)].map((m) => m[1]))].filter((n) => { let f = n; try { f = decodeURIComponent(n); } catch { /* as written */ } return !fs.existsSync(path.join(dir, f)); });
    if (missing.length) return { text: `ERROR: not given in media: ${missing.join(", ")}. There: ${fs.readdirSync(path.join(dir, "assets")).join(", ") || "nothing"}` };
    const f = fonts(dir, html), sheet = f.css ? `<style>${MARK}\n${f.css}</style>` : "";
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + sheet) : `<!doctype html><html><head><meta charset="utf-8">${sheet}</head><body>${html}</body></html>`;
    fs.writeFileSync(path.join(dir, "index.html"), html, "utf-8");

    const tmp = path.join(HOME, "hyperframes-home"), out = path.join(dir, "out.mp4");
    fs.mkdirSync(tmp, { recursive: true });
    let told = "";
    const r = await runProgram(process.execPath, [path.join(own, "bin", "hyperframes.mjs"), "render", dir, "-o", out, "--fps", String([24, 25, 30, 50, 60].includes(Number(a.fps)) ? a.fps : 30), "--quality", a.draft ? "draft" : "looks", "--refuse-outside-files"], {
      cwd: dir, signal, seconds: 3600 * 2,
      env: smallEnv({
        ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {}), HOME: tmp, USERPROFILE: tmp, HYPERFRAMES_CACHE_DIR: path.join(tmp, "cache"),
        HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", HYPERFRAMES_NO_UPDATE_CHECK: "1", HYPERFRAMES_NO_AUTO_INSTALL: "1", HYPERFRAMES_NO_OPTIONAL_INSTALL: "1", HYPERFRAMES_SKIP_SKILLS: "1", CI: "1", NO_COLOR: "1",
        HYPERFRAMES_FFMPEG_PATH: tool, HYPERFRAMES_FFPROBE_PATH: probe, PRODUCER_HEADLESS_SHELL_PATH: exe,
      }),
      onText: (t) => {
        const m = [...t.matchAll(/"code":"(\w+)"[^}]*?"pct":(\d+)/g)].pop();
        const s = m ? `making the video: ${m[2]}%` : "";
        if (s && s !== told) say?.((told = s));
      },
    });
    const notes = `${r.out}\n${r.err}`.split("\n").map((l) => l.trim()).filter((l) => /✗|⚠|error|warn|fail|timed? ?out|missing|not found/i.test(l) && !/@hf-|beginFrame|BeginFrame|deterministic font mapping|sparse keyframes|status of 404|favicon/i.test(l));
    if (r.code !== 0 || !fs.existsSync(out)) return { text: `ERROR: the video could not be made${r.why ? ` (${r.why})` : ""}.\n${(notes.slice(-15).join("\n") || r.err.slice(-1200) || r.out.slice(-1200)).slice(0, 3000)}` };
    fs.mkdirSync(OUT, { recursive: true });
    let file = path.join(OUT, `${stem}.mp4`);
    for (let i = 2; fs.existsSync(file); i++) file = path.join(OUT, `${stem}_${i}.mp4`);
    moveTo(out, file);
    const home = path.join(KEPT, path.parse(file).name);
    fs.rmSync(home, { recursive: true, force: true });
    fs.cpSync(dir, home, { recursive: true });
    // Six moments of it, for the model to judge its work.
    const shot = path.join(dir, "seen.jpg");
    const d = /Duration: (\d+):(\d+):([\d.]+)/.exec((await runProgram(tool, ["-hide_banner", "-nostdin", "-i", file], { cwd: dir, env: cleanEnv(), seconds: 60 })).err);
    const seconds = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : long || 1;
    const many = seconds > 20 ? 12 : 6;
    await runProgram(tool, ["-v", "error", "-nostdin", "-y", "-i", file, "-vf", `fps=${(many / seconds).toFixed(5)}:start_time=0,scale=640:-2,tile=${many === 12 ? "3x4" : "3x2"}:padding=6`, "-frames:v", "1", shot], { cwd: dir, env: cleanEnv(), seconds: 300 });
    const images = fs.existsSync(shot) ? [fs.readFileSync(shot).toString("base64")] : [];
    return {
      text: `Video made: ${rel(file)} (${seconds.toFixed(1)} s, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB). To change it: change_of = "${path.basename(file)}" with replace.${notes.length ? `\nTo check:\n${[...new Set(notes)].slice(0, 8).join("\n").slice(0, 1500)}` : ""}${images.length ? `\n${many} moments of it, in order, are shown to you in the next message: look for what is cut, empty, too small or over something else, and correct it.` : ""}`,
      links: [file], images, web: { url: `${fileUrl(file)}?v=${Date.now()}`, path: rel(file), kind: "mp4" },
    };
  } finally {
    dropDir(dir);
    dropDir(path.join(HOME, "hyperframes-home", ".cache", "hyperframes", "history"));
  }
}

export const HTML_VIDEO_DECLARATION = {
  type: "function",
  function: {
    name: "html_video",
    description: `Make a video (MP4) from a page of HTML, CSS and JavaScript that you write: free design and animation, for a film the templates of create_video cannot give. Each frame is drawn at its exact time, so all motion is a function of time.
The page: <div id="root" data-composition-id="main" data-start="0" data-duration="12" data-width="1920" data-height="1080"> holds everything. Each scene or element with a time is class="clip" with an id, data-start, data-duration, data-track-index. One GSAP timeline: <script src="gsap.min.js"></script>, const tl = gsap.timeline({ paused: true }); tl.fromTo("#title", {opacity:0,y:60}, {opacity:1,y:0,duration:.6}, 0.3); … then at the end window.__timelines = window.__timelines || {}; window.__timelines["main"] = tl. Times are absolute seconds. No Math.random, no timers, no requestAnimationFrame, no CSS transition. Pictures, videos (muted playsinline) and sounds (<audio class="clip" data-start data-duration data-volume>) are files given in media, used as assets/NAME; a voice is made first with speak. Nothing from the internet.
Fonts that are there, by name: Cairo, Tajawal, Amiri, Alexandria, IBM Plex Sans Arabic, Lalezar (Arabic and Latin), DM Sans, Plus Jakarta Sans; Arabic needs dir="rtl". read = "format", "motion", "look", "story", "captions", "sound"… gives the full guide: read format and motion before your first one.`,
    parameters: { type: "object", properties: {
      html: { type: "string", description: "the whole page" }, filename: { type: "string", description: "name of the video" }, media: { type: "array", items: { type: "string" }, description: "files of the work folder the page uses" },
      change_of: { type: "string", description: "a video made before with this tool: its page is taken again" }, replace: { type: "array", items: { type: "object", properties: { find: { type: "string" }, with: { type: "string" } } }, description: "with change_of: exact words of the page, each found once, and what takes their place" },
      fps: { type: "number", description: "30 (default), 24, 25, 50 or 60" }, draft: { type: "boolean", description: "true = quicker, to try" }, read: { type: "string", description: "only read a page of the guide" },
    }, required: [] },
  },
} as const;
