/** electron scripts/test-page-place.mjs: a page the agent opens while Nabih is minimised is not over the window when it comes back. */
import { BrowserWindow, app } from "electron";
import { build } from "esbuild";
import path from "node:path";
import { pathToFileURL } from "node:url";

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  let bad = 0;
  const is = (what, ok, saw = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${saw}`); if (!ok) bad++; };
  try {
    const out = path.resolve("build", "test-page-place.mjs");
    await build({ entryPoints: ["server/browser.ts"], outfile: out, bundle: true, platform: "node", format: "esm", packages: "external", logLevel: "error" });
    const web = await import(pathToFileURL(out).href);
    const win = new BrowserWindow({ width: 1000, height: 700 });
    await win.loadURL("data:text/html,Nabih");
    globalThis.nabihMainWindow = () => win;
    // Without a window manager (Linux test machine) nothing minimises: the answers of Windows are given instead.
    const real = process.platform === "win32", size = win.getContentSize.bind(win);
    const away = (on) => {
      if (real) return on ? win.minimize() : win.restore();
      win.isMinimized = () => on;
      win.getContentSize = on ? () => [0, 0] : size;
      if (!on) win.emit("restore");
    };
    /** How much of the window the pages lie over, in points. */
    const over = () => { const [w, h] = size(); return win.contentView.children.map((v) => { const b = v.getBounds(); return Math.max(0, Math.min(w, b.x + b.width) - Math.max(0, b.x)) * Math.max(0, Math.min(h, b.y + b.height) - Math.max(0, b.y)); }); };
    const corner = (n) => over().length === n && over().every((x) => x === 1);
    away(true);
    await wait(1500);
    console.log("minimised:", win.isMinimized(), "size", win.getContentSize());
    await web.openDriver();
    await wait(300);
    console.log("the page waits at", win.contentView.children.map((v) => v.getBounds()));
    away(false);
    await wait(1500);
    is("opened while minimised: only its corner is in the window", corner(1), over());
    win.setContentSize(1200, 800);
    await wait(1000);
    is("window made larger: still in the corner", corner(1), over());
    await web.closeBrowser();
    is("closed: gone", win.contentView.children.length === 0);
  } catch (e) {
    is("no error", false, e?.stack ?? e);
  }
  app.exit(bad ? 1 : 0);
});
