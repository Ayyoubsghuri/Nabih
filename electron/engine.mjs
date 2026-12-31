/**
 * The engine of Nabih in a terminal: the same server and tools as the desktop app, without its window, for one folder.
 * cli/nabih.mjs starts it and talks to it; it stops with it. A window opens only for a web page the user asked to see.
 * It also runs under plain Node (from source): then what needs a browser (PDF, web pages) uses Playwright if it is there.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { homeIn } from "./home.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const parent = Number(process.env.NABIH_PARENT);
const ready = process.env.NABIH_READY_FILE;
const key = process.env.NABIH_KEY;
delete process.env.NABIH_KEY;
const electron = process.versions.electron ? await import("electron") : null;
const app = electron?.app;

const tell = (o) => {
  fs.writeFileSync(`${ready}.part`, JSON.stringify(o));
  fs.renameSync(`${ready}.part`, ready);
};
let letGo = null, leaving = false;
const end = () => (app ? app.exit(0) : process.exit(0));
/** The model leaves the memory first. */
const quit = () => {
  if (leaving) return;
  leaving = true;
  void Promise.race([letGo?.().catch(() => {}), new Promise((ok) => setTimeout(ok, letGo ? 6000 : 0))]).then(end);
};
for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(s, quit);
// The terminal was closed: stop too.
setInterval(() => {
  try {
    process.kill(parent, 0);
  } catch (e) {
    if (e.code !== "EPERM") quit();
  }
}, 1500);

/** nabih gaia: a place of its own. What the user made and told Nabih is neither read nor changed; only the chosen engine and the models come along. */
function testPlace(state) {
  const place = path.join(state, "gaia"), own = path.join(place, "state"), desk = path.join(place, "desk");
  for (const d of [own, desk, path.join(state, "models")]) fs.mkdirSync(d, { recursive: true });
  for (const f of ["engine.json", "speech-gpu.json", "scan-off", "scan-best", "net-search-off"]) {
    fs.rmSync(path.join(own, f), { force: true });
    if (fs.existsSync(path.join(state, f))) fs.copyFileSync(path.join(state, f), path.join(own, f));
  }
  if (!fs.existsSync(path.join(own, "models"))) fs.symlinkSync(path.join(state, "models"), path.join(own, "models"), "junction");
  process.env.NABIH_GAIA = place;
  process.env.NABIH_STATE_DIR = own;
  process.env.NABIH_WORK_DIR = desk;
}

// Not awaited at the top: Electron only becomes ready once this file has been read.
async function boot() {
  const documents = app ? app.getPath("documents") : path.join(os.homedir(), "Documents");
  const home = homeIn(documents);
  process.env.NODE_ENV = "production";
  process.env.NABIH_ROOT = ROOT;
  // The settings of the desktop app: Documents\Nabih\nabih.env.
  const env = path.join(home, "nabih.env");
  let base = home;
  if (fs.existsSync(env)) {
    for (const line of fs.readFileSync(env, "utf-8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"#]*)"?\s*$/);
      if (m?.[1] === "NABIH_WORK_DIR") base = m[2].trim() || base;
      else if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  }
  process.env.NABIH_STATE_DIR ||= path.join(base, ".nabih");
  if (process.env.NABIH_GAIA) testPlace(process.env.NABIH_STATE_DIR);
  if (app) {
    // Its own browser storage: the desktop app can be open at the same time, and several terminals too.
    const data = path.join(app.getPath("appData"), "Nabih-terminal");
    app.setPath("userData", data);
    if (!app.requestSingleInstanceLock()) app.setPath("userData", path.join(os.tmpdir(), `nabih-terminal-${process.pid}`));
    app.on("window-all-closed", () => {});
    await app.whenReady();
    electron.Menu.setApplicationMenu(null);
    let win = null;
    const window = () => {
      if (win && !win.isDestroyed()) return win;
      win = new electron.BrowserWindow({ show: false, width: 1180, height: 800, title: "Nabih", backgroundColor: "#080201", icon: path.join(ROOT, "build-res", "icon.png"), webPreferences: { sandbox: true, backgroundThrottling: false } });
      // Closing it only puts it away: the page stays open for the next request.
      win.on("close", (e) => {
        e.preventDefault();
        win.hide();
      });
      win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent('<body style="margin:0;background:#080201;color:#fff3e8;font:16px Segoe UI,sans-serif;display:grid;place-items:center;height:100vh">Nabih: no page open'));
      return win;
    };
    globalThis.nabihMainWindow = window;
    let awake = -1;
    globalThis.nabihAwake = (on) => {
      if (on && awake < 0) awake = electron.powerSaveBlocker.start("prevent-app-suspension");
      else if (!on && awake >= 0) electron.powerSaveBlocker.stop(awake), (awake = -1);
    };
    globalThis.nabihShowBrowser = (front) => {
      const w = window();
      // Without taking the keyboard from the terminal, unless the user asked for the window.
      if (front) w.show();
      else if (!w.isVisible()) w.showInactive();
      return true;
    };
  }
  const { startServer, letGo: free } = await import(pathToFileURL(path.join(ROOT, "build", "server.mjs")).href);
  letGo = free;
  tell({ port: await startServer({ port: 0, production: true, key }) });
  const core = await import(pathToFileURL(path.join(ROOT, "scripts", "setup-core.mjs")).href);
  await core.ensureOllamaRunning(core.findOllama()).catch(() => {});
}
boot().catch((err) => {
  tell({ error: String(err?.stack || err) });
  setTimeout(quit, 300);
});
