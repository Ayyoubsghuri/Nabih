/**
 * Nabih desktop app (Electron).
 * Starts the Nabih server inside the app, then shows it in a frameless window: there is no Windows title bar
 * or menu; Nabih's own top bar is the draggable title bar and the native minimise / maximise / close buttons
 * are drawn over its right end.
 */
import { BrowserWindow, Menu, app, dialog, ipcMain, nativeImage, nativeTheme, session, shell, systemPreferences } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { desk } from "./desk.mjs";
import { homeIn } from "./home.mjs";
import { keepAlive } from "./revive.mjs";
import { colourShortcuts, placesOf } from "./shortcuts.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, ".."); // contains dist/, data/ and build/server.mjs
const PREFERRED_PORT = 37341; // fixed so conversations saved in the browser storage survive restarts

// Behind the native window buttons: nothing, the black frame of the window goes on under them, in every theme.
const BUTTONS = { color: "#00000000", symbolColor: "#ffffff" };
// The window's colour before the page is drawn, one pair for each theme.
const GROUNDS = {
  ember: { dark: "#080201", light: "#fbf4ec" },
  horizon: { dark: "#010814", light: "#f4f9ff" },
  cobalt: { dark: "#02040b", light: "#f5f8fd" },
  emerald: { dark: "#010705", light: "#f3faf6" },
  amber: { dark: "#080201", light: "#fbf4ec" },
  slate: { dark: "#060607", light: "#f6f6f7" },
};
const themeOf = (look) => (Object.hasOwn(GROUNDS, look) ? look : "ember");
app.setPath("userData", path.join(app.getPath("appData"), "nabih"));
const LOOK_FILE = path.join(app.getPath("userData"), "look.txt");
const lastLook = () => {
  try {
    const [look, mode, glass] = fs.readFileSync(LOOK_FILE, "utf-8").trim().split(" ");
    return { look: themeOf(look), dark: mode === "dark", glass: glass === "glass" };
  } catch {
    return { look: "ember", dark: false, glass: false };
  }
};
const groundOf = ({ look, dark }) => GROUNDS[look][dark ? "dark" : "light"];
/** The icon of the window and the taskbar, in the colour of the theme (here, not in build-res: that folder is not installed). */
const iconOf = ({ look }) => path.join(here, "icons", `${look}.png`);
/** The shortcuts too, when Nabih is installed (the portable version has none). */
const colourLinks = ({ look }) => {
  if (process.platform !== "win32" || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) return;
  try {
    colourShortcuts({ shell, places: placesOf(app), exe: process.execPath, icons: path.join(here, "icons"), look });
  } catch {
    /* the icon stays as it is */
  }
};
const TITLEBAR_HEIGHT = 63; // Nabih's top bar is 64px
// Behind the page once it is there: the black frame.
const FRAME = "#0f1011";
/** Glass: Windows itself blurs what is behind the window (Windows 11 22H2 or later). */
const canGlass = process.platform === "win32" && Number(process.getSystemVersion().split(".")[2]) >= 22621;

if (!app.requestSingleInstanceLock()) app.quit();

// Where uploads and generated files go: Documents\Nabih (easy to find), unless NABIH_WORK_DIR is set.
const workDir = process.env.NABIH_WORK_DIR || homeIn(app.getPath("documents"));
process.env.NABIH_ROOT = ROOT;
process.env.NABIH_WORK_DIR = workDir;
process.env.NODE_ENV = "production";

// Optional settings file: Documents\Nabih\nabih.env (same keys as .env.example).
for (const envFile of [path.join(workDir, "nabih.env"), path.join(ROOT, ".env")]) {
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, "utf-8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"#]*)"?\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  }
}

let win = null;
let baseUrl = "";
let letGo = null, freed = false;
const extras = desk({ window: () => (win && !win.isDestroyed() ? win : null), url: () => baseUrl, icon: () => iconOf(lastLook()), folder: app.getPath("userData") });
// The agent's web page is laid inside this window (server/browser.ts).
globalThis.nabihMainWindow = () => (win && !win.isDestroyed() ? win : null);

async function startServer() {
  const { startServer: start, letGo: free } = await import(pathToFileURL(path.join(ROOT, "build", "server.mjs")).href);
  letGo = free;
  try {
    return await start({ port: PREFERRED_PORT, production: true });
  } catch (err) {
    if (err?.code !== "EADDRINUSE") throw err;
    return await start({ port: 0, production: true });
  }
}

/** Start Ollama in the background if it is installed but not running (the app works without waiting). */
async function wakeOllama() {
  try {
    const core = await import(pathToFileURL(path.join(ROOT, "scripts", "setup-core.mjs")).href);
    await core.ensureOllamaRunning(core.findOllama());
  } catch {
    /* the app shows how to install or start Ollama */
  }
}

function createWindow() {
  const isMac = process.platform === "darwin";
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Nabih",
    ...(canGlass && lastLook().glass ? { backgroundMaterial: "acrylic", backgroundColor: "#00000000" } : { backgroundColor: groundOf(lastLook()) }),
    icon: iconOf(lastLook()),
    titleBarStyle: "hidden",
    ...(isMac
      ? { trafficLightPosition: { x: 20, y: 25 } }
      : { titleBarOverlay: { ...BUTTONS, height: TITLEBAR_HEIGHT } }),
    webPreferences: {
      // An answer is read aloud without a click just before it.
      autoplayPolicy: "no-user-gesture-required",
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      plugins: true, // built-in PDF viewer in the side panel
    },
  });

  win.on("close", (e) => extras.closing(e));
  win.on("closed", () => {
    win = null;
    // Hidden windows (PDF, video) must not keep Nabih running.
    if (!isMac) app.quit();
  });
  win.once("ready-to-show", () => win.show());
  keepAlive(win, { url: () => baseUrl, folder: path.join(workDir, ".nabih") });

  // Links: generated files (web pages, pictures) open in a normal window; web links in the default browser;
  // blank windows are the "Save as PDF" print previews.
  win.webContents.setWindowOpenHandler(({ url }) => {
    // "Open in PowerPoint": the file itself, in the program of this computer (documents of the work folder only).
    if (url?.startsWith(`${baseUrl}/files/`) && /\.(pptx|docx|xlsx)$/i.test(new URL(url).pathname)) {
      const file = path.resolve(workDir, decodeURIComponent(new URL(url).pathname.slice("/files/".length)));
      if (file.startsWith(path.resolve(workDir) + path.sep) && fs.existsSync(file)) shell.openPath(file).then((failed) => { if (failed) shell.showItemInFolder(file); });
      return { action: "deny" };
    }
    if (!url || url === "about:blank" || url.startsWith(`${baseUrl}/files/`)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1000,
          height: 900,
          autoHideMenuBar: true,
          icon: iconOf(lastLook()),
          webPreferences: { sandbox: true, contextIsolation: true },
        },
      };
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(baseUrl)) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });

  // The splash screen, while the server starts, in the theme chosen last.
  const last = lastLook();
  win.loadFile(path.join(here, "splash.html"), { query: { look: last.look, dark: last.dark ? "1" : "0" } });
}

let glassOn = canGlass && lastLook().glass;
ipcMain.on("titlebar:theme", (event, dark, look, wanted, mode) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  const glass = canGlass && Boolean(wanted);
  const now = { look: themeOf(look), dark, glass }, last = lastLook();
  if (now.look !== last.look || now.dark !== last.dark || now.glass !== last.glass) {
    try {
      fs.writeFileSync(LOOK_FILE, `${now.look} ${dark ? "dark" : "light"}${glass ? " glass" : ""}`);
    } catch {
      /* the next opening screen is the usual one */
    }
  }
  if (w && process.platform !== "darwin") {
    if (now.look !== last.look) w.setIcon(nativeImage.createFromPath(iconOf(now))), colourLinks(now);
    try {
      w.setTitleBarOverlay({ ...BUTTONS, height: TITLEBAR_HEIGHT });
      // The glass of Windows is light or dark like Nabih; without glass, as Windows is.
      const source = glass && ["light", "dark"].includes(mode) ? mode : "system";
      if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source;
      if (glass !== glassOn) w.setBackgroundMaterial(glass ? "acrylic" : "none"), (glassOn = glass);
      w.setBackgroundColor(glass ? "#00000000" : FRAME);
    } catch {
      /* window without overlay */
    }
  }
});
ipcMain.on("open:work-folder", () => {
  fs.mkdirSync(workDir, { recursive: true });
  shell.openPath(workDir);
});

ipcMain.handle("mic:status", async () => {
  if (process.platform === "linux") return "unknown";
  if (process.platform === "darwin" && systemPreferences.getMediaAccessStatus("microphone") === "not-determined") await systemPreferences.askForMediaAccess("microphone");
  return systemPreferences.getMediaAccessStatus("microphone");
});
ipcMain.on("mic:settings", () => {
  const url = { win32: "ms-settings:privacy-microphone", darwin: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone" }[process.platform];
  if (url) shell.openExternal(url).catch(() => {});
});

// Opened again while it ends: the new one starts after it.
app.on("second-instance", () => (freed ? app.relaunch() : extras.show()));
// Closed is closed: the model leaves the memory first (a few seconds at most), then everything ends.
app.on("will-quit", (e) => {
  if (freed || !letGo) return;
  freed = true;
  e.preventDefault();
  void Promise.race([letGo().catch(() => {}), new Promise((ok) => setTimeout(ok, 6000))]).then(() => app.quit());
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  // Nabih's own page may use the microphone; nothing else opened in this session may.
  const ours = (url) => Boolean(baseUrl) && String(url ?? "").startsWith(baseUrl);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done, d) => done(permission !== "media" || ours(d?.requestingUrl ?? wc?.getURL())));
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => permission !== "media" || ours(origin));
  createWindow();
  try {
    const port = await startServer();
    baseUrl = `http://localhost:${port}`;
  } catch (err) {
    const missing = /ERR_MODULE_NOT_FOUND|Cannot find (package|module)/.test(String(err));
    dialog.showErrorBox(
      "Nabih could not start",
      (missing
        ? "Some program files are missing: the files were not all unpacked (an antivirus can block them).\n" +
          "Install Nabih with Nabih-Setup.exe, or add the Nabih folder to the antivirus exceptions, then start it again.\n\n"
        : "") + String(err?.stack || err)
    );
    app.quit();
    return;
  }
  void wakeOllama();
  extras.start();
  // An update of Nabih, or a shortcut made since, brings the usual icon back.
  colourLinks(lastLook());
  // "nabih" in cmd. The portable version runs from a temporary folder: no command for it.
  if (app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR) {
    import(pathToFileURL(path.join(ROOT, "cli", "install.mjs")).href).then((m) => m.install()).catch(() => {});
  }
  if (win) win.loadURL(baseUrl);
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      win.loadURL(baseUrl);
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
