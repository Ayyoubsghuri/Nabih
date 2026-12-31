/**
 * Rendering with the desktop app's own Chromium (Electron runs this server in its main process):
 * SVG / HTML -> PNG and HTML -> PDF, without any extra program. Outside the desktop app
 * (e.g. `npm run dev`), Playwright is used if it is installed; otherwise these return null.
 */
import fs from "fs";
import os from "os";
import path from "path";

let electronCache: any | null | undefined;
export async function electron(): Promise<any | null> {
  if (electronCache !== undefined) return electronCache;
  try {
    const m: any = await import("electron");
    const e = m?.default ?? m;
    electronCache = typeof e?.BrowserWindow === "function" && e.app?.isReady?.() ? e : null;
  } catch {
    electronCache = null;
  }
  return electronCache;
}

export async function playwright(): Promise<any | null> {
  try {
    // Through require so a global install (NODE_PATH) is found too.
    const { createRequire } = await import("module");
    const m: any = createRequire(import.meta.url)("playwright");
    return m?.chromium ? m : (m?.default?.chromium ? m.default : null);
  } catch {
    return null;
  }
}

function tmpHtml(html: string): string {
  const p = path.join(os.tmpdir(), `nabih_render_${Date.now()}_${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(p, html, "utf-8");
  return p;
}

/** Screenshot of an HTML page at a fixed size (PNG bytes), or null when no renderer is available. */
export async function htmlToPng(html: string, width: number, height: number): Promise<Buffer | null> {
  const file = tmpHtml(html);
  try {
    const e = await electron();
    if (e) {
      const win = new e.BrowserWindow({ show: false, width, height, useContentSize: true, webPreferences: { offscreen: true, javascript: true } });
      try {
        await win.loadFile(file);
        await new Promise((r) => setTimeout(r, 400));
        const img = await win.webContents.capturePage({ x: 0, y: 0, width, height });
        return img.toPNG();
      } finally {
        win.destroy();
      }
    }
    const pw = await playwright();
    if (pw) {
      const browser = await pw.chromium.launch();
      try {
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
        await page.goto("file://" + file);
        await page.waitForTimeout(300);
        return await page.screenshot({ type: "png" });
      } finally {
        await browser.close();
      }
    }
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** PNG of an SVG image (its own width/height or viewBox). */
export async function svgToPng(svg: string): Promise<{ png: Buffer; width: number; height: number } | null> {
  const vb = svg.match(/viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/);
  const width = Math.round(Number(svg.match(/<svg[^>]*\swidth="([\d.]+)"/)?.[1] ?? vb?.[1] ?? 900));
  const height = Math.round(Number(svg.match(/<svg[^>]*\sheight="([\d.]+)"/)?.[1] ?? vb?.[2] ?? 600));
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff}svg{display:block;width:${width}px;height:${height}px}</style></head><body>${svg.replace(/^<\?xml[^>]*>\s*/, "")}</body></html>`;
  const png = await htmlToPng(html, width, height);
  return png ? { png, width, height } : null;
}

/** HTML -> PDF bytes (A4), or null when no renderer is available. */
export async function htmlToPdf(html: string, landscape = false, pageCss = false): Promise<Buffer | null> {
  const file = tmpHtml(html);
  try {
    const e = await electron();
    if (e) {
      const win = new e.BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { offscreen: true } });
      try {
        await win.loadFile(file);
        await win.webContents.executeJavaScript("document.fonts.ready.then(() => 1)").catch(() => {});
        await new Promise((r) => setTimeout(r, 300));
        // pageCss: the size and the margins are written in the page (@page).
        return await win.webContents.printToPDF({ pageSize: "A4", landscape, printBackground: true, ...(pageCss ? { preferCSSPageSize: true } : { margins: { marginType: "default" } }) });
      } finally {
        win.destroy();
      }
    }
    const pw = await playwright();
    if (pw) {
      const browser = await pw.chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto("file://" + file);
        await page.evaluate("document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 200)))");
        return await page.pdf(pageCss ? { preferCSSPageSize: true, printBackground: true } : { format: "A4", landscape, printBackground: true, margin: { top: "18mm", bottom: "18mm", left: "15mm", right: "15mm" } });
      } finally {
        await browser.close();
      }
    }
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** Load a page, run an expression in it (it may take minutes) and return its value; null without a renderer. */
export async function runInPage<T>(html: string, expression: string): Promise<T | null> {
  const file = tmpHtml(html);
  try {
    const e = await electron();
    if (e) {
      const win = new e.BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { backgroundThrottling: false, sandbox: true, contextIsolation: false } });
      try {
        await win.loadFile(file);
        return (await win.webContents.executeJavaScript(expression)) as T;
      } finally {
        win.destroy();
      }
    }
    const pw = await playwright();
    if (pw) {
      const browser = await pw.chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto("file://" + file);
        return (await page.evaluate(expression)) as T;
      } finally {
        await browser.close();
      }
    }
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}
