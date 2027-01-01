// Bridge of the small window: the selected text comes in, the result goes back.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("quick", {
  onText: (cb) => ipcRenderer.on("quick:text", (_e, text, follow, top) => cb(String(text), follow === true, top !== false)),
  onSelected: (cb) => ipcRenderer.on("quick:selected", (_e, text) => cb(String(text))),
  follow: (on) => ipcRenderer.send("quick:follow", on === true),
  /** The selected text of the program behind, when the user asks for it. */
  take: () => ipcRenderer.invoke("quick:take"),
  /** At the top of the screen, or at the side. */
  up: (on) => ipcRenderer.send("quick:up", on === true),
  /** In front of the other windows. */
  top: (on) => ipcRenderer.send("quick:top", on === true),
  /** "notch", "island", "glass" or "black". */
  style: (name) => ipcRenderer.send("quick:look", String(name)),
  onStyle: (cb) => ipcRenderer.on("quick:style", (_e, name) => cb(String(name))),
  /** Nothing is written in the notch now: the key opens it. face: only its face is left. */
  rest: (on, face) => ipcRenderer.send("quick:rest", on === true, face === true),
  /** While it works: a strip at the edge. */
  mini: (on) => ipcRenderer.send("quick:mini", on === true),
  hide: () => ipcRenderer.send("quick:hide"),
  copy: (text) => ipcRenderer.send("quick:copy", String(text)),
  put: (text) => ipcRenderer.invoke("quick:put", String(text)),
  /** To the big window, with the conversation: { id, title, turns, ask }. show: false when the user is there already. */
  open: (talk, show) => ipcRenderer.send("quick:open", talk, show !== false),
  /** The conversation of the big window, to go on here. */
  onTalk: (cb) => ipcRenderer.on("quick:talk", (_e, talk) => cb(talk)),
  /** The tab is dragged with the mouse: "start", "move", "end". */
  drag: (what) => ipcRenderer.send("quick:drag", String(what)),
  onPlace: (cb) => ipcRenderer.on("quick:place", (_e, at) => cb({ left: at?.left === true, up: at?.up === true, top: Number(at?.top) || 0, from: Number(at?.from) || 0, screen: String(at?.screen), x: Number(at?.x) || 0, y: Number(at?.y) || 0 })),
  /** What is on each screen, small, for the glass. */
  onBehind: (cb) => ipcRenderer.on("quick:behind", (_e, l) => cb(Array.isArray(l) ? l : [])),
  onAway: (cb) => ipcRenderer.on("quick:away", () => cb()),
  through: (on) => ipcRenderer.send("quick:through", on === true),
  link: (url) => ipcRenderer.send("quick:link", String(url)),
  file: (path) => ipcRenderer.send("quick:file", String(path)),
  canPut: process.platform === "win32",
});
