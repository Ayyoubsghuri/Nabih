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

/** Does it, then waits until the page has gone on: another address, or loaded anew. */
async function goes(tab, act) {
  const was = (await chrome.tabs.get(tab)).url;
  let went = false;
  const hear = (id, c) => { if (id === tab && (c.status === "loading" || c.url)) went = true; };
  chrome.tabs.onUpdated.addListener(hear);
  try {
    await act();
    for (const until = Date.now() + 2500; !went && Date.now() < until; await new Promise((ok) => setTimeout(ok, 60))) if ((await chrome.tabs.get(tab)).url !== was) went = true;
  } finally { chrome.tabs.onUpdated.removeListener(hear); }
  await settled(tab);
  return went;
}
const plain = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f\u064b-\u065f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
/** The open tab that is meant: by a part of its title or address, or next, previous, last. What is only for one's own eyes (private windows) is never looked at. */
async function tabOf(m) {
  const here = (await chrome.tabs.query({ windowId: m.window })), at = here.findIndex((t) => t.id === m.tab), want = plain(m.to);
  if (/^(next|previous|last|first)$/.test(want)) return want === "first" ? here[0] : want === "last" ? here.at(-1) : here[(at + (want === "next" ? 1 : -1) + here.length) % here.length];
  if (/^tab:\d+$/.test(want)) return here.find((t) => t.id === Number(want.slice(4))) ?? null;
  const all = [...here, ...(await chrome.tabs.query({ windowType: "normal" })).filter((t) => t.windowId !== m.window && !t.incognito)], words = want.split(" "), of = (t) => `${plain(t.title)} ${plain(t.url)}`;
  let l = all.filter((t) => plain(t.title) === want);
  if (!l.length) l = all.filter((t) => of(t).includes(want));
  if (!l.length) l = all.filter((t) => words.every((w) => of(t).includes(w)));
  if (!l.length) throw new Error(`no open tab "${m.to}". Open: ${all.slice(0, 20).map((t) => `"${String(t.title).slice(0, 60)}"`).join(", ")}`);
  const other = l.filter((t) => t.id !== m.tab), fit = m.shut ? l : other.length ? other : l;
  if (m.shut && fit.length > 1) throw new Error(`several tabs fit "${m.to}": ${fit.slice(0, 8).map((t) => `"${String(t.title).slice(0, 60)}"`).join(", ")}. Say more of the title`);
  return fit.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

async function work(m) {
  if (m.do === "go") {
    const act = { back: () => chrome.tabs.goBack(m.tab), forward: () => chrome.tabs.goForward(m.tab), reload: () => chrome.tabs.reload(m.tab) }[m.to];
    try { return { went: await goes(m.tab, act) }; } catch { throw new Error(m.to === "back" ? "there is no page before this one in this tab" : m.to === "forward" ? "there is no page after this one" : "the page is not loaded again"); }
  }
  if (m.do === "switch") {
    const t = await tabOf(m);
    if (!t) throw new Error("no such tab");
    await chrome.tabs.update(t.id, { active: true });
    if (t.windowId !== m.window) await chrome.windows.update(t.windowId, { focused: true });
    await settled(t.id);
    return { tab: t.id, window: t.windowId, title: t.title };
  }
  if (m.do === "shut") {
    const t = m.to ? await tabOf({ ...m, shut: true }) : await chrome.tabs.get(m.tab);
    await chrome.tabs.remove(t.id);
    await new Promise((ok) => setTimeout(ok, 150));
    return { title: t.title };
  }
  if (m.do === "media") {
    // The page in front; when nothing is there, the tab that is heard.
    const tabs = [m.tab, ...(await chrome.tabs.query({ audible: true })).filter((t) => !t.incognito && t.id !== m.tab).map((t) => t.id)];
    for (const tab of tabs) {
      const l = (await inPage(tab, "all", "media", { ask: true }).catch(() => [])).filter((x) => x.score !== undefined).sort((a, b) => b.score - a.score);
      if (!l.length) continue;
      const r = (await inPage(tab, l[0].frame, "media", { action: m.action, value: m.value }))[0] ?? {};
      return { ...r, title: tab === m.tab ? "" : (await chrome.tabs.get(tab)).title };
    }
    throw new Error("no video or sound is in this page");
  }
  if (m.do === "one") {
    // Together: the frames are asked at the same time, the first page that has it says so.
    const l = await inPage(m.tab, "all", "one", { name: m.name, field: m.field, ms: m.ms }), hit = l.sort((a, b) => a.frame - b.frame).filter((x) => x.count);
    if (!hit.length) return { count: 0, like: l.flatMap((x) => x.like ?? []).slice(0, 6) };
    return { ...hit[0], count: hit.reduce((n, x) => n + x.count, 0), id: `web:${m.tab}:${hit[0].frame}:${hit[0].id}` };
  }
  if (m.do === "fill") {
    const out = [];
    // In their order; those of one frame that follow each other together.
    for (let i = 0; i < m.fields.length; ) {
      const a = split(m.fields[i].el); let j = i;
      while (j < m.fields.length && split(m.fields[j].el).frame === a.frame) j++;
      const r = (await inPage(a.tab, a.frame, "fill", { fields: m.fields.slice(i, j).map((f) => ({ id: split(f.el).id, text: f.text })) }, 40_000))[0];
      out.push(...(r?.out ?? m.fields.slice(i, j).map(() => ({ why: "the page went away" }))));
      i = j;
    }
    return { out };
  }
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
