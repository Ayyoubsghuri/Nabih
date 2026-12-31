/**
 * The window never stays black: when the page, its process or the one of the graphics card stops, the page is shown again.
 * What happened is written in .nabih/window.log, on this computer only.
 */
import { app, dialog, powerMonitor } from "electron";
import fs from "node:fs";
import path from "node:path";

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** One colour everywhere: nothing is drawn. */
export function isBlank(image) {
  if (image.isEmpty()) return false;
  const b = image.resize({ width: 80 }).toBitmap();
  for (let i = 4; i < b.length; i++) if (i % 4 !== 3 && Math.abs(b[i] - b[i % 4]) > 4) return false;
  return true;
}

export function keepAlive(win, { url, folder }) {
  const file = path.join(folder, "window.log"), page = win.webContents;
  const log = (text) => {
    try {
      fs.mkdirSync(folder, { recursive: true });
      if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 300_000) fs.renameSync(file, `${file}.old`);
      fs.appendFileSync(file, `${new Date().toISOString()} Nabih ${app.getVersion()}: ${String(text).slice(0, 1500)}\n`);
    } catch {
      /* no log */
    }
  };
  let times = [], asking = false;
  const again = async (why) => {
    if (win.isDestroyed() || !url()) return;
    log(`shown again: ${why}`);
    times = times.filter((t) => Date.now() - t < 120_000);
    if (times.length >= 4) {
      // It stops each time: not for ever, the user decides.
      if (asking) return;
      asking = true;
      const { response } = await dialog.showMessageBox(win, { type: "warning", message: "Nabih's window stopped several times.", detail: `Reason: ${why}\nThe details are in ${file}`, buttons: ["Try again", "Close Nabih"], defaultId: 0, cancelId: 0 });
      asking = false;
      if (response === 1) return app.quit();
      times = [];
    }
    times.push(Date.now());
    if (!win.isDestroyed()) win.loadURL(url());
  };

  page.on("render-process-gone", (_e, d) => {
    log(`the page stopped: ${d.reason} (${d.exitCode})`);
    if (d.reason !== "clean-exit") setTimeout(() => void again(`the page stopped (${d.reason})`), 400);
  });
  page.on("did-fail-load", (_e, code, text, failed, main) => {
    if (main && code !== -3 && url() && failed.startsWith(url())) setTimeout(() => void again(`the page did not load (${text})`), 1500);
  });
  page.on("unresponsive", () => log("the page does not answer"));
  page.on("console-message", (e) => { if (e.level === "error") log(`error in the page: ${e.message}`); });

  // Black while everything runs: drawn again, and when that is not enough, loaded again.
  let looking = false;
  const look = async (why) => {
    if (looking || win.isDestroyed() || !win.isVisible() || win.isMinimized() || !page.getURL().startsWith(url() || "-")) return;
    looking = true;
    try {
      for (let n = 0; n < 3; n++) {
        await wait(n ? 900 : 300);
        if (win.isDestroyed() || page.isLoading() || page.isCrashed()) return;
        // null: no answer, which is not a proof.
        const image = await Promise.race([page.capturePage(), wait(4000).then(() => null)]).catch(() => null);
        if (!image || !isBlank(image)) return;
        page.invalidate();
      }
      await again(`nothing was drawn (${why})`);
    } finally {
      looking = false;
    }
  };
  const gone = (_e, d) => {
    if (d.reason === "clean-exit") return;
    log(`the process ${d.type}${d.name ? ` ${d.name}` : ""} stopped: ${d.reason} (${d.exitCode})`);
    if (d.type === "GPU") setTimeout(() => void look("the process of the graphics card stopped"), 1500);
  };
  const woke = () => setTimeout(() => void look("after sleep"), 2500);
  app.on("child-process-gone", gone);
  powerMonitor.on("resume", woke);
  win.on("closed", () => (app.off("child-process-gone", gone), powerMonitor.off("resume", woke)));
  for (const e of ["focus", "restore", "show"]) win.on(e, () => void look(e));
}
