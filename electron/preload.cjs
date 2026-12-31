// Bridge between the Nabih window and the desktop shell (no Node access is given to the page).
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("nabihDesktop", {
  platform: process.platform,
  /** Match the native window buttons (minimise / maximise / close) to the app theme. */
  setTheme: (dark, look, glass, mode) => ipcRenderer.send("titlebar:theme", Boolean(dark), String(look ?? ""), Boolean(glass), String(mode ?? "")),
  /** Glass for the main window: Windows 11 22H2 or later. */
  glass: process.platform === "win32" && Number(process.getSystemVersion().split(".")[2]) >= 22621,
  /** Open the work folder (uploads and generated files) in the file explorer. */
  openWorkFolder: () => ipcRenderer.send("open:work-folder"),
  /** Where a file chosen or dropped by the user is (a model of several GB is not sent through the page). */
  pathOf: (file) => webUtils.getPathForFile(file),
  /** Microphone: what the system says about it, and its settings page. */
  mic: {
    status: () => ipcRenderer.invoke("mic:status"),
    openSettings: () => ipcRenderer.send("mic:settings"),
  },
  /** What goes on when the window is closed, the quick key, the notifications. */
  desk: {
    get: () => ipcRenderer.invoke("desk:get"),
    set: (patch) => ipcRenderer.invoke("desk:set", patch),
    /** To the small window, with this conversation. */
    small: (talk) => ipcRenderer.send("desk:small", talk),
    /** A conversation or a request that comes from the small window. */
    onAsk: (cb) => {
      const f = (_e, talk) => cb(talk);
      ipcRenderer.on("desk:ask", f);
      return () => ipcRenderer.removeListener("desk:ask", f);
    },
    /** A file made from the small window, to look at here. */
    onFile: (cb) => {
      const f = (_e, path) => cb(String(path));
      ipcRenderer.on("desk:file", f);
      return () => ipcRenderer.removeListener("desk:file", f);
    },
  },
  /** The agent's live web page, laid over a rectangle of the side panel (null = out of sight). */
  browser: {
    place: (rect) => ipcRenderer.send("browser:place", rect),
    nav: (what) => ipcRenderer.send("browser:nav", String(what)),
    onState: (cb) => {
      const f = (_e, state) => cb(state);
      ipcRenderer.on("browser:state", f);
      return () => ipcRenderer.removeListener("browser:state", f);
    },
  },
});
