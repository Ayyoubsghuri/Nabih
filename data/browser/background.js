/* The line to Nabih on this computer, and nothing else. config.json (written by Nabih next to this file) says where it listens; both sides show that they know its key before anything is done. */
const open = new Map();
let config = { hosts: [] };
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sign = async (key, text) => { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text))); };

async function connect() {
  try { config = await (await fetch(chrome.runtime.getURL("config.json"), { cache: "no-store" })).json(); } catch { return; }
  // Nabih was updated, and this with it.
  if (config.version && config.version !== chrome.runtime.getManifest().version) return chrome.runtime.reload();
  for (const h of config.hosts ?? []) {
    const name = `${h.port}:${h.key}`;
    if (open.has(name) || !Number.isInteger(h.port)) continue;
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/browser-helper`), mine = crypto.randomUUID();
    open.set(name, ws);
    let sure = false;
    const shut = () => { if (open.get(name) === ws) open.delete(name); badge(); };
    ws.onerror = ws.onclose = shut;
    ws.onopen = () => ws.send(JSON.stringify({ hello: mine }));
    ws.onmessage = async (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (!sure) {
        if (m.proof !== (await sign(h.key, `server ${mine}`))) return ws.close();
        sure = true;
        ws.send(JSON.stringify({ proof: await sign(h.key, `browser ${m.hello}`), version: chrome.runtime.getManifest().version, browser: /Edg\//.test(navigator.userAgent) ? "Edge" : "Chrome" }));
        return badge();
      }
      if (m.ping) return ws.send('{"pong":1}');
      let answer;
      try { answer = { id: m.id, ok: true, result: await work(m) }; } catch (x) { answer = { id: m.id, ok: false, why: String(x?.message ?? x).slice(0, 300) }; }
      try { ws.send(JSON.stringify(answer)); } catch { /* Nabih was closed meanwhile */ }
    };
  }
}
const badge = () => void chrome.action.setBadgeText({ text: [...open.values()].some((w) => w.readyState === 1) ? "on" : "" }).catch(() => {});

const inTime = (p, ms, why) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(why)), ms))]);
async function inPage(tab, frames, name, args, ms = 30_000) {
  const target = frames === "all" ? { tabId: tab, allFrames: true } : { tabId: tab, frameIds: [frames] };
  // A question of the page itself (an alert) holds everything until someone answers it.
  await inTime(chrome.scripting.executeScript({ target, files: ["page.js"] }), 6000, "the page does not answer: a message of the browser may be open over it");
  const r = await inTime(chrome.scripting.executeScript({ target, func: (n, a) => globalThis.__helperPage[n](a), args: [name, args] }), ms, "the page took too long");
  return r.filter((x) => x.result).map((x) => ({ frame: x.frameId, ...x.result }));
}
const settled = async (tab, ms = 8000) => { const until = Date.now() + ms; while (Date.now() < until) { const t = await chrome.tabs.get(tab).catch(() => null); if (!t || (t.status === "complete" && !t.pendingUrl && t.url)) return t; await new Promise((ok) => setTimeout(ok, 100)); } return chrome.tabs.get(tab).catch(() => null); };
const split = (id) => { const [, tab, frame, el] = /^web:(\d+):(\d+):(.+)$/.exec(id) ?? []; if (!el) throw new Error("not an element of this page"); return { tab: Number(tab), frame: Number(frame), id: el }; };

async function work(m) {
  if (m.do === "tab") {
    // The window is known by its title: that of its open tab, and the name of the browser.
    const all = await chrome.windows.getAll({ populate: true, windowTypes: ["normal", "popup", "app"] }), plain = (s) => String(s ?? "").replace(/\s+/g, " ").trim(), title = plain(m.title);
    const fits = all.flatMap((w) => w.tabs.filter((t) => t.active).map((t) => ({ t, w }))).filter(({ t }) => plain(t.title) && title.startsWith(plain(t.title)));
    const best = fits.sort((a, b) => b.t.title.length - a.t.title.length || Number(b.w.focused) - Number(a.w.focused))[0];
    return best ? { tab: best.t.id, window: best.w.id, url: best.t.url ?? "", title: best.t.title } : null;
  }
  if (m.do === "active") { const [t] = await chrome.tabs.query({ active: true, windowId: m.window }); return t ? { tab: t.id, url: t.pendingUrl || t.url || "", title: t.title } : null; }
  if (m.do === "read") {
    const t = await settled(m.tab);
    if (!t) throw new Error("the page is closed");
    const all = await inPage(m.tab, "all", "read", { find: m.find ?? "", settle: m.settle ?? 0, load: false }), main = all.find((x) => x.frame === 0);
    if (!main) throw new Error("the page cannot be read");
    let l = all;
    // Looked for in every part first, then down the page, as far as it loads.
    if (m.find && !all.some((x) => x.found)) l = [...(await inPage(m.tab, 0, "read", { find: m.find, ms: 15_000 })), ...all.filter((x) => x.frame)];
    const top = l.find((x) => x.frame === 0) ?? main;
    const elements = l.sort((a, b) => a.frame - b.frame).flatMap((x) => x.elements.slice(0, x.frame ? 300 : 5000).map((e) => ({ ...e, id: `web:${m.tab}:${x.frame}:${e.id}` })));
    const tabs = m.find ? [] : (await chrome.tabs.query({ windowId: t.windowId })).slice(0, 30).map((x) => ({ id: `tab:${x.id}`, role: "TabItem", name: `Tab: ${x.title ?? ""}`.slice(0, 120), value: "", depth: 0, off: false, enabled: true, password: false, on: x.active ? 1 : null }));
    return { title: t.title, url: t.url, where: top.where, found: l.reduce((n, x) => n + (x.found ?? 0), 0), down: top.down ?? 0, late: Boolean(top.late), elements: [...elements, ...(tabs.length > 1 ? tabs : [])] };
  }
  if (m.do === "scroll") return (await inPage(m.tab, 0, "scroll", { lines: m.lines, to: m.to }))[0];
  if (m.do === "click" && /^tab:\d+$/.test(m.el)) { await chrome.tabs.update(Number(m.el.slice(4)), { active: true }); return {}; }
  if (m.do === "click" || m.do === "type") {
    const at = split(m.el), r = (await inPage(at.tab, at.frame, m.do, { id: at.id, double: m.double, right: m.right, mouse: m.mouse, text: m.text, add: m.add, enter: m.enter }).catch((e) => {
      // The click opened another page before it could answer.
      if (/frame|removed|context|navigat/i.test(e.message)) return [{}];
      throw e;
    }))[0] ?? {};
    if (r.open) { const t = await chrome.tabs.get(at.tab); await chrome.tabs.create({ url: r.open, windowId: t.windowId, index: t.index + 1, openerTabId: t.id }); return {}; }
    return r;
  }
  throw new Error("not known");
}
chrome.alarms.create("again", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.tabs.onActivated.addListener(connect);
chrome.tabs.onUpdated.addListener((_id, c) => { if (c.status === "complete") void connect(); });
chrome.action.onClicked.addListener(connect);
void connect();
