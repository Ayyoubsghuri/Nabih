/**
 * What Nabih does outside its window: the notifications ("it is done"), the small window of the quick key,
 * and the icon near the clock when it goes on with its window closed.
 */
import { BrowserWindow, Menu, Notification, Tray, app, clipboard, desktopCapturer, globalShortcut, ipcMain, nativeImage, powerMonitor, powerSaveBlocker, screen, shell } from "electron";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const KEYS = ["Control+Shift+Space", "Control+Alt+Space", "Alt+Shift+I", "Control+Shift+Y"];
/** The small window: a notch (one thin line at the top of the screen), an island (the same line as a pill below the edge), glass, or all black. */
const STYLES = ["notch", "island", "glass", "black"];
const FIRST = { keep: false, notify: true, quick: true, track: false, top: true, style: "notch", key: KEYS[0] };

/** Takes the selected text of the program in front, and writes in it: a small PowerShell that stays ready (Windows). */
export function hands() {
  let child = null, waiting = null, buf = "", chosen = null;
  const stop = () => { child?.kill(); child = null; waiting?.(null); waiting = null; };
  const start = () => {
    if (child || process.platform !== "win32") return;
    const exe = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const c = (child = spawn(exe, ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", path.join(here, "hands.ps1")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }));
    buf = "";
    c.stdin.on("error", () => {});
    c.stdout.on("data", (d) => {
      buf += d;
      for (let i; (i = buf.indexOf("\n")) >= 0; ) {
        const l = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (l === "ready") continue;
        if (l.startsWith("sel ")) { chosen?.(text(`text ${l.slice(4)}`)); continue; }
        waiting?.(l);
        waiting = null;
      }
    });
    c.on("error", () => { if (child === c) stop(); });
    c.on("exit", () => { if (child === c) stop(); });
  };
  /** One order at a time; null = no answer. */
  const ask = (order, ms) => {
    start();
    if (!child || waiting) return Promise.resolve(null);
    return new Promise((ok) => {
      const t = setTimeout(() => { if (waiting === got) waiting = null; ok(null); }, ms);
      const got = (l) => { clearTimeout(t); ok(l); };
      waiting = got;
      child.stdin.write(`${order}\n`);
    });
  };
  const text = (l) => (l?.startsWith("text ") ? Buffer.from(l.slice(5), "base64").toString("utf-8") : "");
  /** Tells each text selected with the mouse in another program, until it is called without a function. own: the program that does not count. */
  const watch = (tell, own = process.pid) => {
    if (tell) start();
    chosen = tell || null;
    child?.stdin.write(tell ? `watch ${own}\n` : "rest\n");
  };
  /** The program in front now is the one the user works in: the next text is taken there. mine: the small window, which does not count. */
  const mark = (mine) => { if (child) child.stdin.write(`mark ${mine}\n`); };
  return { start, stop, watch, mark, take: async () => text(await ask("take", 6000)), put: async (t) => (await ask(`put ${Buffer.from(t, "utf-8").toString("base64")}`, 6000)) === "ok" };
}

export function desk({ window, url, icon, folder }) {
  const FILE = path.join(folder, "desk.json");
  let set = { ...FIRST }, problem = "", tray = null, small = null, leaving = false, block = -1, awake = 0;
  try {
    set = { ...FIRST, ...JSON.parse(fs.readFileSync(FILE, "utf-8")) };
    if (!STYLES.includes(set.style)) set.style = FIRST.style;
  } catch {
    /* the first time */
  }
  const fromWindow = (e) => e.sender === window()?.webContents;
  const own = hands(), shown = new Set();
  const state = () => ({ ...set, keys: KEYS, problem, select: process.platform === "win32" });

  const keepSet = () => {
    try {
      fs.writeFileSync(FILE, JSON.stringify(set));
    } catch {
      /* until it is closed */
    }
  };
  const show = () => {
    const w = window();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  };
  const quit = () => { leaving = true; app.quit(); };
  app.on("before-quit", () => (leaving = true));
  app.on("will-quit", () => { globalShortcut.unregisterAll(); own.stop(); tray?.destroy(); });

  const drawTray = () => {
    if (!set.keep) return void (tray?.destroy(), (tray = null));
    if (tray) return;
    tray = new Tray(nativeImage.createFromPath(icon()).resize({ width: 32, height: 32, quality: "best" }));
    tray.setToolTip("Nabih");
    tray.setContextMenu(Menu.buildFromTemplate([{ label: "Open Nabih", click: show }, ...(set.quick ? [{ label: "Quick window", click: () => void openSmall("") }] : []), { type: "separator" }, { label: "Quit", click: quit }]));
    tray.on("click", show);
  };

  // ---- the small window: a tab at the edge of the screen (the right one at first), with a bubble to write in
  const WIDE = 540, TAB = 352, EDGE = 14, STRIP = { width: 78, height: 262 }, STRIP_UP = { width: 400, height: 74 }, NOTCH = { width: 460, height: 44, open: 480 };
  /** mini: the strip. wanted: the user has it open (pc.ps1 can hide the strip for a moment). */
  let mini = false, wanted = false, rest = false;
  const notch = () => set.style === "notch" || set.style === "island";
  /** The window beside the edge the user chose, with its tab at the height they chose. It is as high as the longest answer: what is empty lets the clicks through. */
  const place = (area) => {
    const fit = (n, to) => Math.round(Math.min(Math.max(0, n), Math.max(0, to))), up = set.up === true, left = !up && set.left === true;
    const share = (n, usual) => (Number.isFinite(n) ? n : usual);
    const put = (x, y, width, height, at) => {
      small.setBounds({ x: area.x + x, y: area.y + y, width, height });
      const d = screen.getDisplayMatching(area);
      small.webContents.send("quick:place", { left, up, ...at, screen: String(d.id), x: area.x + x - d.bounds.x, y: area.y + y - d.bounds.y });
    };
    // The notch hangs in the middle of the top, or where the user moved it along the top.
    if (notch()) {
      const { width } = NOTCH, height = mini ? NOTCH.height : Math.min(NOTCH.open, area.height), middle = Math.min(Math.max(share(set.middle, 0.5) * area.width, width / 2), Math.max(width / 2, area.width - width / 2));
      put(Math.round(middle - width / 2), 0, width, height, { up: false, left: false, top: 0, from: 0 });
      return { x: area.x + Math.round(middle), y: area.y };
    }
    // While it works: only a strip at the edge, as big as what is seen of it.
    if (mini) {
      const { width, height } = up ? STRIP_UP : STRIP;
      const x = up ? fit(share(set.across, 0.5 - TAB / 2 / area.width) * area.width, area.width - width) : left ? 0 : area.width - width, y = up ? 0 : fit(share(set.at, 0.16) * area.height, area.height - height);
      put(x, y, width, height, { top: 0, from: 0 });
      return { x: area.x + x, y: area.y + y };
    }
    const height = Math.min(660, area.height);
    if (up) {
      const tab = fit(share(set.across, 0.5 - TAB / 2 / area.width) * area.width, area.width - TAB), x = fit(tab - (WIDE - TAB) / 2, area.width - WIDE);
      put(x, 0, WIDE, height, { top: 0, from: tab - x });
      return { x: area.x + tab, y: area.y };
    }
    const most = Math.max(0, area.height - TAB), tab = Number.isFinite(set.at) ? fit(set.at * area.height, most) : fit(area.height * 0.16, area.height - height) + EDGE, y = fit(tab - EDGE, area.height - height);
    put(left ? 0 : area.width - WIDE, y, WIDE, height, { top: tab - y, from: 0 });
    return { x: area.x, y: area.y + tab };
  };
  let grab = { x: 82, y: 75 };
  let going = null;
  /** It goes back into the edge, then it is hidden. */
  const away = () => {
    if (!small || going) return;
    wanted = false;
    small.webContents.send("quick:away");
    going = setTimeout(() => { going = null; small?.hide(); }, 160);
  };
  const make = () => {
    const w = new BrowserWindow({
      width: WIDE, height: 600, show: false, frame: false, transparent: true, hasShadow: false, movable: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false, maximizable: false, minimizable: false, title: "Nabih", icon: icon(), backgroundColor: "#00000000",
      webPreferences: { preload: path.join(here, "quick.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, autoplayPolicy: "no-user-gesture-required" },
    });
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.on("close", (e) => { if (!leaving) e.preventDefault(), away(); });
    w.on("closed", () => (own.watch(null), (mini = false), (small = null)));
    w.on("hide", () => own.watch(null));
    // Where the user goes while the small window stays open.
    const seen = setInterval(() => { if (!w.isDestroyed() && w.isVisible() && !w.isFocused() && !mini && !pressing) own.mark(w.getNativeWindowHandle().readUInt32LE(0)); }, 400);
    w.on("closed", () => clearInterval(seen));
    w.loadURL(`${url()}/quick.html`);
    return w;
  };
  /**
   * While Nabih works, the small window is a strip with Stop and New, beside what it works on: it never takes the front, is not in the
   * pictures it takes, and server/windows.ts knows where it is (strip). Then it is whole again, the front stays where it was.
   */
  const shrink = (on, area = screen.getDisplayMatching(small.getBounds()).workArea) => {
    if (on !== mini) {
      mini = on;
      // Hidden first: the program behind has the keyboard again.
      if (on && small.isVisible()) small.hide();
      small.setFocusable(!on);
      small.setSkipTaskbar(true);
      small.setContentProtection(on);
      small.setAlwaysOnTop(on || set.top !== false);
      small.setIgnoreMouseEvents(false);
    }
    place(area);
  };
  /**
   * The glass: a small picture of the screen, taken before the window comes, which the page blurs and shows behind its words. Windows blurs
   * only whole rectangles by itself. It stays in memory, on this computer; without it the glass is only darker.
   */
  const behind = async () => {
    // Only the glass shows something of it: no picture is taken.
    if (set.style !== "glass" || (process.platform !== "win32" && !process.env.NABIH_GLASS)) return;
    const late = new Promise((ok) => setTimeout(ok, 300, []));
    const l = await Promise.race([desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 480, height: 480 } }).catch(() => []), late]), all = screen.getAllDisplays();
    if (!small || small.isDestroyed()) return;
    small.webContents.send("quick:behind", l.flatMap((s, i) => {
      const d = all.find((x) => String(x.id) === s.display_id) ?? (all.length === l.length ? all[i] : null);
      return d && !s.thumbnail.isEmpty() ? [{ id: String(d.id), w: d.bounds.width, h: d.bounds.height, url: `data:image/jpeg;base64,${s.thumbnail.toJPEG(80).toString("base64")}` }] : [];
    }));
  };
  const openSmall = async (text) => {
    if (!url()) return;
    if (!small) small = make();
    const w = small, area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    if (w.webContents.isLoading()) await new Promise((ok) => { w.webContents.once("did-finish-load", ok); w.webContents.once("did-fail-load", ok); });
    if (w.isDestroyed()) return;
    if (!w.isVisible() || mini) await behind();
    if (w.isDestroyed()) return;
    clearTimeout(going);
    going = null;
    apart = false;
    wanted = true;
    if (!w.isFocused()) own.mark(w.getNativeWindowHandle().readUInt32LE(0)), await new Promise((ok) => setTimeout(ok, 40));
    if (w.isDestroyed()) return;
    rest = false;
    w.webContents.send("quick:style", set.style);
    shrink(false, area);
    w.setAlwaysOnTop(set.top !== false);
    w.webContents.send("quick:text", text, set.track, set.top !== false);
    w.show();
    w.focus();
    follow();
  };
  /** While it is on the screen, another text selected with the mouse takes the place of the first. The other program stays in front. */
  const follow = () => own.watch(set.track && !mini && small?.isVisible() ? (t) => t.trim() && small?.isVisible() && !going && small.webContents.send("quick:selected", t.trim()) : null);
  let pressing = false, apart = false;
  const pressed = async () => {
    if (pressing) return;
    if (small?.isVisible() && small.isFocused() && !going && !rest) return away();
    pressing = true;
    try {
      // What is selected is only taken when the user asks for it, with the button (quick:take).
      await openSmall("");
    } finally {
      pressing = false;
    }
  };
  const listenKey = () => {
    globalShortcut.unregisterAll();
    problem = "";
    if (!set.quick) return void (own.stop(), small?.destroy());
    let ok = false;
    try {
      ok = globalShortcut.register(set.key, () => void pressed());
    } catch {
      /* not taken */
    }
    if (ok) own.start();
    else problem = "Another program already uses this shortcut. Choose another one.";
  };
  /** A conversation that goes from one window to the other: only words. */
  const talk = (t) => ({
    id: String(t?.id ?? "").slice(0, 100), title: String(t?.title ?? "").slice(0, 200), ask: String(t?.ask ?? "").slice(0, 100_000).trim(),
    turns: (Array.isArray(t?.turns) ? t.turns : []).slice(-12).filter((m) => /^(user|assistant)$/.test(m?.role) && m.content).map((m) => ({ role: m.role, content: String(m.content).slice(0, 100_000) })),
    ...(t?.follow?.id ? { follow: { id: String(t.follow.id).slice(0, 60), yes: String(t.follow.yes).slice(0, 20), no: String(t.follow.no).slice(0, 20), title: String(t.follow.title ?? "").slice(0, 300), about: String(t.follow.about ?? "").slice(0, 600) } } : {}),
  });
  const mine = (e) => small && e.sender === small.webContents;
  ipcMain.on("quick:follow", (e, on) => { if (mine(e)) (set.track = on === true), keepSet(), follow(); });
  /** At the top of the screen, or back at its side. */
  ipcMain.on("quick:up", (e, on) => { if (mine(e)) (set.up = on === true), keepSet(), place(screen.getDisplayMatching(small.getBounds()).workArea); });
  ipcMain.on("quick:top", (e, on) => { if (mine(e)) (set.top = on === true), keepSet(), small.setAlwaysOnTop(set.top); });
  /** Another style. Back to glass: what is behind is taken, without this window in the picture. */
  const style = async () => {
    const w = small;
    if (!w) return;
    w.webContents.send("quick:style", set.style);
    place(screen.getDisplayMatching(w.getBounds()).workArea);
    if (set.style !== "glass" || mini || !w.isVisible()) return;
    w.setContentProtection(true);
    await new Promise((ok) => setTimeout(ok, 60));
    await behind();
    if (!w.isDestroyed()) w.setContentProtection(mini);
  };
  ipcMain.on("quick:look", (e, name) => { if (mine(e) && STYLES.includes(name)) (set.style = name), keepSet(), void style(); });
  // The user does not write in the notch: the key opens it. Only its face is left: the keyboard goes back to the program behind.
  ipcMain.on("quick:rest", (e, on, face) => { if (!mine(e)) return; rest = on === true; if (face === true && !mini && !pressing && small.isFocused()) small.blur(); });
  let asked = false;
  ipcMain.on("quick:mini", async (e, on) => {
    if (!mine(e)) return;
    asked = on === true;
    // The strip is in no picture: what is behind can be taken again.
    if (!asked && mini) await behind();
    if (!small || asked !== (on === true) || asked === mini) return;
    apart = false;
    shrink(on === true);
    // Closed by the user during the work: it stays closed.
    if (wanted && !going) small.showInactive();
    follow();
  });
  /** The selected text of the program behind, when the user presses the button. */
  ipcMain.handle("quick:take", async (e) => {
    if (!mine(e) || pressing) return "";
    pressing = true;
    try {
      small.hide();
      await new Promise((ok) => setTimeout(ok, 250));
      return (await own.take()).trim();
    } finally {
      pressing = false;
      if (small) small.show(), small.focus(), follow();
    }
  });
  ipcMain.on("quick:drag", (e, what) => {
    if (!mine(e)) return;
    const at = screen.getCursorScreenPoint(), { workArea: area } = screen.getDisplayNearestPoint(at);
    if (what === "start") {
      const tab = place(area);
      // Where Nabih is on the tab, for the edge it is not at yet.
      if (notch()) return void (grab = { x: at.x - tab.x, y: 0 });
      return void (grab = set.up ? { x: at.x - tab.x, y: 75 } : { x: 82, y: at.y - tab.y });
    }
    const part = (n, all) => Math.min(1, Math.max(0, n / all));
    if (what === "move" && notch()) (set.middle = part(at.x - grab.x - area.x, area.width)), place(area);
    else if (what === "move") {
      set.up = at.y < area.y + 60;
      if (set.up) set.across = part(at.x - grab.x - area.x, area.width);
      else (set.left = at.x < area.x + area.width / 2), (set.at = part(at.y - grab.y - area.y, area.height));
      place(area);
    }
    else keepSet();
  });
  ipcMain.on("quick:hide", (e) => mine(e) && away());
  // Elsewhere than on Windows and Mac the page would not hear the mouse come back.
  ipcMain.on("quick:through", (e, on) => { if (mine(e) && process.platform !== "linux") small.setIgnoreMouseEvents(on === true, { forward: true }); });
  // An address opens in the browser of the user; a file, in the window of Nabih.
  ipcMain.on("quick:link", (e, to) => { if (mine(e) && /^https?:\/\//i.test(to)) void shell.openExternal(to).catch(() => {}); });
  ipcMain.on("quick:file", (e, file) => { if (mine(e)) (wanted = false), small.hide(), show(), window()?.webContents.send("desk:file", String(file).slice(0, 1000)); });
  ipcMain.on("quick:copy", (e, t) => mine(e) && clipboard.writeText(String(t)).catch(() => {}));
  ipcMain.on("quick:open", (e, t, front) => {
    if (!mine(e)) return;
    if (front) (wanted = false), small.hide(), show();
    const o = talk(t);
    if (o.turns.length || o.ask) window()?.webContents.send("desk:ask", o);
  });
  // The button of the big window: it makes room for the small one, which goes on with its conversation.
  ipcMain.on("desk:small", async (e, t) => {
    if (!fromWindow(e)) return;
    await openSmall("");
    if (!small) return;
    const o = talk(t);
    if (o.turns.length) small.webContents.send("quick:talk", o);
    window()?.minimize();
    small.focus();
  });
  ipcMain.handle("quick:put", async (e, t) => {
    if (!mine(e)) return false;
    small.hide();
    // Never lost: when it cannot be written in the program, it is in the clipboard.
    const ok = await own.put(String(t));
    wanted = !ok;
    if (!ok) clipboard.writeText(String(t)).catch(() => {}), (small?.show(), small?.focus());
    return ok;
  });

  // ---- notifications
  /**
   * small: the work was asked in the small window. Nothing is said to a user who looks at it already; for a short work (seconds)
   * with Nabih open behind another window, its button in the taskbar is enough. true: the user of this computer knows.
   */
  const news = ({ title, text, always, small: fromSmall, seconds }) => {
    const w = window(), there = w?.isVisible() && !w.isMinimized();
    if (!always && ((there && w.isFocused()) || (fromSmall && small && (small.isVisible() || apart)))) return true;
    if (!set.notify) return false;
    if (there) w.flashFrame(true), w.once("focus", () => w.flashFrame(false));
    if (there && !always && seconds < 60) return true;
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title: String(title).slice(0, 120), body: String(text ?? "").slice(0, 240), icon: icon() });
    // Kept while it is on the screen: a notification that is forgotten no longer answers a click.
    shown.add(n);
    const gone = () => shown.delete(n);
    n.on("click", () => { gone(); if (fromSmall && set.quick) void openSmall(""); else show(); });
    n.on("close", gone);
    n.on("failed", gone);
    n.show();
    if (shown.size > 20) shown.delete(shown.values().next().value);
    return true;
  };
  globalThis.nabihDesk = {
    news: (n) => { try { return news(n); } catch { return false; /* the work is done all the same */ } },
    /** Someone is at this computer: the mouse or a key moved a moment ago. */
    here: () => powerMonitor.getSystemIdleTime() < 60,
    /** The user is in the large window now. */
    inFront: () => { const w = window(); return Boolean(w && w.isVisible() && !w.isMinimized() && w.isFocused()); },
    /** The small window goes out of the way while Nabih looks at the program behind it and writes there; then it is back, without taking the front. */
    aside: (on) => {
      if (!small || mini || on === apart) return;
      if (on && !small.isVisible()) return;
      apart = on;
      if (on) small.hide();
      else small.showInactive(), follow();
    },
    /** Where the strip is, in real pixels, and its window: what is under it is reached all the same (pc.ps1). */
    strip: () => {
      if (!small || !mini || !small.isVisible() || process.platform !== "win32") return null;
      const r = screen.dipToScreenRect(small, small.getBounds()), h = small.getNativeWindowHandle();
      return { id: String(h.length >= 8 ? h.readBigUInt64LE(0) : h.readUInt32LE(0)), x: r.x, y: r.y, w: r.width, h: r.height };
    },
    /** The computer does not fall asleep while the phone waits for an answer. */
    awake: (on) => {
      awake = Math.max(0, awake + (on ? 1 : -1));
      if (awake && block < 0) block = powerSaveBlocker.start("prevent-app-suspension");
      else if (!awake && block >= 0) powerSaveBlocker.stop(block), (block = -1);
    },
  };

  ipcMain.handle("desk:get", (e) => (fromWindow(e) ? state() : null));
  ipcMain.handle("desk:set", (e, patch) => {
    if (!fromWindow(e)) return null;
    for (const k of ["keep", "notify", "quick"]) if (typeof patch?.[k] === "boolean") set[k] = patch[k];
    if (KEYS.includes(patch?.key)) set.key = patch.key;
    if (STYLES.includes(patch?.style)) set.style = patch.style;
    keepSet();
    if ("style" in patch) void style();
    if ("quick" in patch || "key" in patch) listenKey(), tray?.destroy(), (tray = null);
    drawTray();
    return state();
  });

  return {
    show,
    quick: openSmall,
    /** The shortcut was pressed. */
    key: pressed,
    /** The window is closed: Nabih goes on near the clock, when the user chose it. */
    closing: (e) => {
      if (leaving || !set.keep || !tray || !url()) return;
      e.preventDefault();
      window()?.hide();
    },
    start: () => {
      // Windows shows the notifications of a program under the name of its shortcut.
      if (process.platform === "win32" && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR) app.setAppUserModelId("ma.nabih.app");
      listenKey();
      drawTray();
    },
  };
}
