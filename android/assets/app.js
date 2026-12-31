/* The page of the phone. Everything from the computer is written as text, never as HTML. */
"use strict";
// Phones whose WebView was never brought up to date.
if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function (...kids) { this.textContent = ""; this.append(...kids); };
const $ = (id) => document.getElementById(id);
const el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };

// ---- the bridge
const calls = new Map();
let n = 0;
const phone = (what, o = {}) => new Promise((ok, no) => { const id = String(++n); calls.set(id, [ok, no]); Phone.call(id, what, JSON.stringify(o)); });
window.got = (id, v, error) => { const c = calls.get(id); calls.delete(id); if (c) error !== null && error !== undefined ? c[1](new Error(error)) : c[0](v); };
const ask = (method, path, body) => phone("ask", { method, path, ...(body ? { body } : {}) });
let toastTimer = 0;
const toast = (t, ms = 3500) => { if (!t) return; $("toast").textContent = t; $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => ($("toast").hidden = true), ms); };
const tried = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(e.message, 6000); } };

const arabic = (t) => (t.match(/[\u0600-\u06ff]/g) || []).length > (t.match(/[A-Za-z\u00c0-\u024f]/g) || []).length;

// ---- text of the model -> elements
function inline(to, text) {
  const re = /\*\*([^*\n]+)\*\*|`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g;
  let at = 0;
  for (let m; (m = re.exec(text)); at = re.lastIndex) {
    to.append(text.slice(at, m.index));
    if (m[1]) { const b = el("b"); inline(b, m[1]); to.append(b); }
    else if (m[2]) to.append(el("code", { textContent: m[2] }));
    else {
      const url = m[4] || m[5];
      if (/^https?:\/\//i.test(url)) to.append(el("a", { href: "#", textContent: m[3] || url, onclick: (e) => { e.preventDefault(); void tried(phone)("link", { url }); } }));
      else to.append(m[3]);
    }
  }
  to.append(text.slice(at));
}
/** pic: draws the picture of this name, on its own line (Word files). */
function written(text, pic) {
  const box = el("div", { className: "it" }), lines = text.replace(/\r/g, "").split("\n");
  const block = (tag, t) => { const e = el(tag, { dir: "auto" }); inline(e, t); return e; };
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    const p = pic && /^!\[([\w.]+)\]$/.exec(l.trim());
    if (p) { box.append(pic(p[1])); i++; }
    else if (/^\s*```/.test(l)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      box.append(el("pre", {}, el("code", { textContent: code.join("\n") })));
    } else if (/^\s*\|.*\|\s*$/.test(l)) {
      const t = el("table");
      let head = true;
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) {
        if (/^[\s|:-]+$/.test(lines[i])) { head = false; continue; }
        const tr = el("tr");
        for (const c of lines[i].trim().slice(1, -1).split("|")) tr.append(block(head ? "th" : "td", c.trim()));
        t.append(tr);
        head = false;
      }
      t.dir = arabic(t.textContent) ? "rtl" : "ltr";
      box.append(el("div", { className: "wide" }, t));
    } else if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ol = /^\s*\d/.test(l), list = el(ol ? "ol" : "ul");
      if (ol) list.start = parseInt(l, 10) || 1;
      for (; i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && /^\s*\d/.test(lines[i]) === ol; i++) list.append(block("li", lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, "")));
      list.dir = arabic(list.textContent) ? "rtl" : "ltr";
      box.append(list);
    } else if (/^#{1,6}\s/.test(l)) { box.append(block("h3", l.replace(/^#+\s+/, ""))); i++; }
    else if (!l.trim() || /^\s*(---+|\*\*\*+)\s*$/.test(l)) i++;
    else {
      const p = [];
      for (; i < lines.length && lines[i].trim() && !/^\s*(```|\||[-*•]\s|\d+[.)]\s|#{1,6}\s)/.test(lines[i]); i++) p.push(lines[i]);
      if (!p.length) p.push(lines[i++]);
      const e = el("p", { dir: "auto" });
      p.forEach((x, k) => { if (k) e.append(el("br")); inline(e, x); });
      box.append(e);
    }
  }
  return box;
}

// ---- small drawings
const LINES = {
  gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4", back: "m14.5 5-7 7 7 7", next: "m9.5 6 6 6-6 6",
  chat: "M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-7L7.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z",
  folder: "M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z",
  clock: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2", link: "M9 12h6M8 8H7a4 4 0 0 0 0 8h1M16 8h1a4 4 0 0 1 0 8h-1",
  text: "M6.5 3.5h7l4.5 4.5v12.5h-11.5zM13.5 3.5V8H18M9.5 12h5M9.5 15.5h5", table: "M4 5.5h16v13H4zM4 10h16M4 14.2h16M10 5.5v13", slides: "M4 5h16v10.5H4zM12 15.5V20M8.5 20h7",
  image: "M4 5h16v14H4zM8.6 10.4a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6zM4.5 17l5-4.5 3 2.5 3-3 4 4", play: "M8 5.5v13l10.5-6.5z", box: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8",
  home: "M4 11l8-7 8 7v8.5h-5.5V14h-5v5.5H4z",
  dots: "M6 12h.01M12 12h.01M18 12h.01", tick: "m5.5 12.5 4.2 4.2 8.8-9.2", cross: "M7 7l10 10M17 7 7 17", save: "M12 4v11M7.5 11 12 15.5 16.5 11M5 19.5h14", share: "M12 15V4.5M8 8l4-4 4 4M6 12v7.5h12V12", open: "M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9",
};
const KIND = [[/\.(xlsx?|csv|ods|tsv)$/i, "table", "Excel"], [/\.(pptx?|odp)$/i, "slides", "PowerPoint"], [/\.docx?$/i, "text", "Word"], [/\.pdf$/i, "text", "PDF"], [/\.(png|jpe?g|webp|gif|svg)$/i, "image", "Picture"], [/\.(mp4|webm|mov)$/i, "play", "Video"], [/\.(mp3|wav|m4a|ogg)$/i, "play", "Audio"], [/\.(zip|rar|7z)$/i, "box", "Archive"]];
const kindOf = (p) => { const k = KIND.find(([re]) => re.test(p)); return k ? { draw: k[1], name: k[2] } : { draw: "text", name: "File" }; };
const NS = "http://www.w3.org/2000/svg";
const icon = (name) => { const v = document.createElementNS(NS, "svg"), d = document.createElementNS(NS, "path"); v.setAttribute("viewBox", "0 0 24 24"); v.setAttribute("aria-hidden", "true"); v.setAttribute("class", "thin"); d.setAttribute("d", LINES[name]); v.append(d); return v; };
const round = (name, label, onclick, className = "round") => { const b = el("button", { className, onclick }, icon(name)); b.setAttribute("aria-label", label); return b; };

// ---- the ball of light, the same as on the computer. Drawn only while it is on the screen.
const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAGMENT = `precision highp float;
uniform vec2 r;uniform float t,e,l;uniform vec3 c0,c1,c2,c3,c4;
float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float s2(vec2 p){return n(p)*.68+n(p*2.03+7.1)*.32;}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*r)/min(r.x,r.y)*2.;
  float a=atan(p.y,p.x),R=.66+.012*sin(t*1.1)+l*(.05+.035*sin(a*3.+t*5.)+.02*sin(a*5.-t*7.)),d=length(p);
  float px=2./min(r.x,r.y);
  // The light it throws around it.
  float halo=exp(-max(d-R,0.)*7.)*(.26+.34*e+.3*l)*smoothstep(1.,.8,d);
  vec3 col=mix(c2,c3,.25)*halo;float al=halo;
  float in_=smoothstep(px*1.5,-px*1.5,d-R);
  if(d<R+px*2.){
    vec2 q=p/R;float qq=min(dot(q,q),1.),z=sqrt(1.-qq);
    // Seen through glass: the middle is larger than the edge.
    vec2 u=q*(.62+.5*(1.-z));
    float w=t*.21;u=mat2(cos(w),-sin(w),sin(w),cos(w))*u;
    vec2 b=vec2(s2(u*1.15+vec2(t*.17,3.)),s2(u*1.15+vec2(9.,-t*.15)));
    float f=s2(u*1.05+b*2.1+t*.06);
    // One dark side, one lit side, and what flows between them.
    float k=smoothstep(.3,.9,f+.42*dot(u,vec2(.75,-.5))+.05*e+.08*l);
    vec3 m=mix(c0,c1,smoothstep(0.,.3,k));m=mix(m,c2,smoothstep(.16,.46,k));m=mix(m,c3,smoothstep(.38,.7,k));m=mix(m,c4,smoothstep(.62,1.,k));
    // Towards the edge the light turns to flame, it does not turn grey.
    m=mix(m,m*c3,(1.-z)*.75);
    float rim=smoothstep(.72,1.,sqrt(qq));
    m+=c2*rim*(.32+.25*e)+c3*pow(rim,6.)*.55;
    m=mix(m,c4,smoothstep(1.-px*5./R,1.-px*2./R,sqrt(qq))*.55);
    col=mix(col,m,in_);al=mix(al,1.,in_);
  }
  // A grain as fine as that of a film.
  col+=(h(gl_FragCoord.xy+fract(t))-.5)*.014*al;
  gl_FragColor=vec4(col,al);
}`;
/** A phone that cannot draw the ball quickly shows the logo. */
let weak = false;
function ball(size) {
  const c = el("canvas", { className: "ball" }), g = c.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
  if (!g || weak) return el("img", { src: "ball.svg", alt: "", className: "ball" });
  c.width = c.height = Math.round(size * Math.min(1.75, devicePixelRatio || 1));
  const shader = (t, src) => { const s = g.createShader(t); g.shaderSource(s, src); g.compileShader(s); return s; }, prog = g.createProgram();
  g.attachShader(prog, shader(g.VERTEX_SHADER, VERTEX));
  g.attachShader(prog, shader(g.FRAGMENT_SHADER, FRAGMENT));
  g.linkProgram(prog);
  g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const at = g.getAttribLocation(prog, "p"), u = (n) => g.getUniformLocation(prog, n), [uT, uE, uL] = ["t", "e", "l"].map(u);
  g.enableVertexAttribArray(at);
  g.vertexAttribPointer(at, 2, g.FLOAT, false, 0, 0);
  g.uniform2f(u("r"), c.width, c.height);
  g.viewport(0, 0, c.width, c.height);
  [[0.1, 0.016, 0.004], [0.54, 0.12, 0.012], [0.886, 0.337, 0.04], [1, 0.647, 0.247], [1, 0.94, 0.81]].forEach((v, i) => g.uniform3f(u(`c${i}`), ...v));
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let t = 14, last = performance.now(), seen = false, frames = 0, first = 0;
  const frame = (now) => {
    if (c.isConnected) seen = true;
    else if (seen) return void g.getExtension("WEBGL_lose_context")?.loseContext();
    requestAnimationFrame(frame);
    if (now - last < 31 || !front) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (++frames === 2) first = now;
    if (frames === 8 && now - first > 900) { weak = true; return c.replaceWith(ball(size)); }
    if (!still) t += dt * 1.1;
    g.uniform1f(uT, t); g.uniform1f(uE, 0.45); g.uniform1f(uL, 0);
    g.drawArrays(g.TRIANGLES, 0, 3);
  };
  requestAnimationFrame(frame);
  return c;
}

// ---- where we are
/** viewing: the file that is open. */
let viewing = "", me = {}, page = "home", chat = null, turn = 0, front = true, drawn = 0;
const size = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const when = (t) => { const d = new Date(t), s = d.toDateString() === new Date().toDateString(); return s ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" }); };
const nameOf = (p) => p.split("/").pop();
const show = (...kids) => $("main").replaceChildren(...kids);
/** One of: join, home, list, chat, file, page. The menu below is on home and list. */
function screen(what, top = []) {
  if (document.body.className !== what) { document.body.className = what; $("main").classList.remove("in"); void $("main").offsetWidth; $("main").classList.add("in"); }
  $("top").replaceChildren(...top);
  const menu = what === "home" || what === "list";
  $("menu").hidden = !menu;
  if (menu) $("menu").replaceChildren(...[["home", "home", "Home"], ["chats", "chat", "Chats"], ["files", "text", "Files"]].map(([id, draw, name]) => { const b = el("button", { onclick: () => { page = id; void home(); } }, el("i", {}, icon(draw)), name); if (page === id) b.setAttribute("aria-current", "page"); return b; }));
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const many = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
const clock = (s) => (s < 3600 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);
/** A time that goes on by itself. from: when it began, by the clock of the phone. */
const since = (from) => { const e = el("span", { className: "since" }); e.dataset.from = from; e.textContent = clock(Math.max(0, Math.round((Date.now() - from) / 1000))); return e; };
setInterval(() => { if (front) for (const e of document.querySelectorAll(".since")) e.textContent = clock(Math.max(0, Math.round((Date.now() - e.dataset.from) / 1000))); }, 1000);

// ---- where a work is
/** "3/19", "part 2 of 5", "40 %": how much of a step is done, from 0 to 1. Nothing when it does not say it. */
function part(t) {
  const p = /(\d+(?:[.,]\d+)?)\s*%/.exec(t || ""), of = /(\d+)\s*(?:\/|of)\s*(\d+)/.exec(t || "");
  if (p) return Math.min(1, parseFloat(p[1].replace(",", ".")) / 100);
  return of && +of[2] && +of[1] <= +of[2] ? of[1] / of[2] : null;
}
/** The plan when there is one, else the step under way. */
function howFar(w) {
  const now = (w.steps || []).filter((s) => s.state === "doing").pop(), plan = w.plan || [], done = plan.filter((s) => s.state === "done").length;
  if (plan.length) return { at: done / plan.length, words: `${Math.min(plan.length, done + 1)} of ${plan.length}` };
  const at = part(now?.at), k = w.count ?? (w.steps || []).length;
  return { at, words: at !== null ? `${Math.round(at * 100)} %` : k ? `Step ${k}` : "" };
}
function bar(at) { const b = el("div", { className: at === null ? "bar going" : "bar" }, el("i")); if (at !== null) b.firstChild.style.width = `${Math.max(4, Math.round(at * 100))}%`; return b; }
const step = (s) => el("li", { className: s.state }, el("i", {}, s.state === "done" ? icon("tick") : s.state === "error" ? icon("cross") : null), el("span", { dir: "auto" }, el("b", { textContent: s.text }), (s.at || s.about) && el("small", { textContent: [s.about, s.at].filter(Boolean).join(" · ") })));
/** What it does now, when it is no tool: thinking, writing. */
function stepsNow(w) {
  const list = w.plan?.length ? w.plan : w.steps || [];
  return list.some((s) => s.state === "doing") ? list : [...list, { text: w.doing || "Working", state: "doing" }];
}
const doingNow = (w) => stepsNow(w).filter((s) => s.state === "doing").pop();
/** A work under way, at the top of the first page: what, how far, and the step of now. */
function workCard(c, from) {
  const far = howFar(c), now = doingNow(c);
  return el("button", { className: "work", onclick: () => void openChat(c.id) },
    el("span", { className: "far" }, el("span", { textContent: c.asks ? "Waits for your answer" : "Working now" }), since(from)),
    el("b", { className: "title", textContent: c.title || "…", dir: "auto" }),
    bar(far.at), el("span", { className: "far" }, el("span", { className: "one", dir: "auto", textContent: now.text }), el("span", { textContent: far.words })),
    now.at && el("small", { className: "one", dir: "auto", textContent: now.at }));
}

/** What the computer does and did: the questions and the work first, then the conversations and the files. */
async function home() {
  viewing = "";
  const mine = ++turn;
  me = await phone("state");
  if (mine !== turn) return;
  if (!me.joined) return welcome();
  if (chat !== null) return openChat(chat);
  void phone("seen", { chat: null });
  if (page === "settings") {
    screen("page", [round("back", "Back", () => window.back()), el("p", { className: "who" }, el("b", { textContent: "Settings" }))]);
    return settingsPage();
  }
  const whole = page !== "home", go = (p) => { page = p; void home(); };
  const state = el("small", { textContent: "Connecting…" }), gear = round("gear", "Settings", () => go("settings"));
  if (!me.notes) gear.append(el("i"));
  if (whole) screen("list", [el("h1", { textContent: page === "chats" ? "Chats" : "Files" })]);
  else screen("home", [el("img", { src: "logo.svg", alt: "" }), el("p", { className: "who" }, el("b", { textContent: "Nabih" }), state), gear]);
  const says = el("div"), asked = el("div"), work = el("div"), chatsBox = el("div"), filesBox = el("div");
  const head = (t, p, more) => el("div", { className: "head" }, el("h2", { textContent: t }), more && el("button", { textContent: "See all", onclick: () => go(p) }));
  if (whole) show(asked, page === "chats" ? chatsBox : filesBox);
  else show(asked, work, says, filesBox, chatsBox);
  $("main").scrollTop = 0;
  /** At the top when nothing works and nothing is asked. */
  const tell = (c) => {
    state.textContent = c ? "Connected" : "Not connected";
    state.className = c ? "good" : "off";
    const day = (t) => new Date(t).toDateString() === new Date().toDateString();
    if (!c) says.replaceChildren(el("div", { className: "calm" }, el("h1", { textContent: "Your computer is not reached" }), el("p", { className: "soft", textContent: `Open Nabih on ${me.pc}. Both must be on the same Wi-Fi.` }), el("button", { className: "main", textContent: "Try again", onclick: () => void home() })));
    else if (c.asks.length || c.chats.some((x) => x.working)) says.replaceChildren();
    else {
      const n = c.chats.filter((x) => day(x.at)).length, f = files.filter((x) => day(x.at)).length;
      says.replaceChildren(el("div", { className: "calm" }, el("h1", { textContent: "Nabih is ready" }), el("p", { className: "soft", textContent: n || f ? `Today: ${many(n, "chat")}, ${many(f, "file")}` : "What it does on your computer comes here." })));
    }
  };
  const fileLine = (x) => fileRow(x.path, `${kindOf(x.path).name} · ${whole ? `${size(x.size)} · ` : ""}${when(x.at)}`);
  const drawFiles = () => {
    if (!whole) return filesBox.replaceChildren(head("New files", "files", files.length > SOME), ...(files.length ? files.slice(0, SOME).map(fileLine) : [empty("No finished files yet.")]));
    const have = new Set(files.map((x) => kindOf(x.path).name)), kinds = [...new Set([...KIND.map((k) => k[2]), "File"])].filter((k) => have.has(k));
    if (!kinds.includes(only)) only = "";
    const chip = (name, label) => { const b = el("button", { textContent: label, onclick: () => { only = name; drawFiles(); $("main").scrollTop = 0; } }); b.setAttribute("aria-pressed", only === name); return b; };
    const at = filesBox.querySelector(".chips")?.scrollLeft ?? 0, chips = kinds.length > 1 && el("div", { className: "chips" }, chip("", "All"), ...kinds.map((k) => chip(k, k === "File" ? "Other" : k)));
    filesBox.replaceChildren(...[chips].filter(Boolean), ...(files.length ? files.filter((x) => !only || kindOf(x.path).name === only).map(fileLine) : [empty("No finished files yet.")]));
    if (chips) chips.scrollLeft = at;
  };
  let rev = -1, slow = 1500, files = [], filed = "", began = new Map(), last = null;
  while (mine === turn && front) {
    try {
      const c = await ask("GET", `/chats?rev=${rev}`);
      if (mine !== turn) return;
      slow = 1500;
      last = c;
      const on = c.chats.filter((x) => x.working), key = c.chats.map((x) => x.files).join() + on.length;
      if (key !== filed) {
        files = (await ask("GET", "/files")).files;
        if (mine !== turn) return;
        filed = key;
        drawFiles();
      }
      rev = c.rev;
      // The clock of the phone and that of the computer are not the same: only the time that passed counts.
      for (const x of on) if (!began.has(x.id)) began.set(x.id, Date.now() - x.seconds * 1000);
      for (const id of began.keys()) if (!on.some((x) => x.id === id)) began.delete(id);
      questions(asked, c.asks);
      if (!whole) {
        tell(c);
        work.replaceChildren(...on.map((x) => workCard(x, began.get(x.id))));
      }
      const calm = c.chats.filter((x) => !x.working), rest = whole ? c.chats : calm.slice(0, SOME);
      chatsBox.replaceChildren(...(whole ? [] : [head("Chats", "chats", calm.length > SOME)]), ...(rest.length ? rest.map(chatRow) : c.chats.length ? [] : [empty("No conversation yet. Those of your computer come here.")]));
      await pause(500);
    } catch (e) {
      if (mine !== turn) return;
      if (!whole) tell(null);
      if (!last && whole) asked.replaceChildren(el("div", { className: "card" }, el("p", { textContent: e.message, dir: "auto" }), el("button", { textContent: "Try again", onclick: () => void home() })));
      else work.replaceChildren();
      rev = -1;
      await pause((slow = Math.min(slow * 2, 15000)));
    }
  }
}
/** How many of each are on the first page. */
const SOME = 3;
/** The kind of file that is shown on the page of the files. */
let only = "";
const empty = (t) => el("p", { className: "soft empty", textContent: t });
const row = (draw, title, about, onclick, className = "item") => el("button", { className, onclick }, el("i", { className: "tile" }, icon(draw)), el("span", {}, el("b", {}, el("bdi", { textContent: title })), el("small", { textContent: about, dir: "auto" })), icon("next"));
const chatRow = (c) => row("chat", c.title || "…", c.asks ? "Waits for your answer" : c.working ? c.doing || "Working…" : `${when(c.at)}${c.files ? ` · ${many(c.files, "file")}` : ""}`, () => void openChat(c.id), `item${c.asks || c.working ? " hot" : ""}`);
/** A question on the screen stays as it is while it waits: what is written in it is not lost. */
function questions(box, asks) {
  const have = new Map([...box.children].map((k) => [k.dataset.id, k]));
  for (const [id, k] of have) if (!asks.some((a) => a.id === id)) k.remove();
  for (const a of asks) if (!have.has(a.id)) box.append(question(a));
}
window.back = () => {
  if (!$("sheet").hidden) return ($("sheet").hidden = true), true;
  // From a file, back to where it was opened.
  if (viewing) return void home(), true;
  if (chat !== null) return (chat = null), void home(), true;
  if (page !== "home" && me.joined) return (page = "home"), void home(), true;
  return false;
};

// ---- joining
function welcome(error) {
  chat = null;
  page = "home";
  screen("join");
  const go = async (code) => {
    joining(el("p", { textContent: "Looking for your computer…" }));
    try {
      await phone("join", { code });
      me = await phone("state");
      toast(`Connected with ${me.pc}`);
      if (!me.notes) await phone("notes");
      void home();
    } catch (e) { welcome(e.message); }
  };
  joining(el("h1", { textContent: "Connect to your computer" }),
    el("p", { className: "soft", textContent: "On the computer: open Nabih, Settings, Phone, then “Connect a phone”. Both must be on the same Wi-Fi." }),
    error && el("p", { className: "bad", textContent: error, dir: "auto" }),
    el("button", { className: "main", textContent: "Scan the code", onclick: async () => { try { const c = await phone("scan"); if (c) void go(c); } catch (e) { if (e.message) toast(e.message, 6000); } } }),
    el("button", { textContent: "Paste the code", onclick: () => sheet((close) => { const i = el("input", { className: "line", placeholder: "nabih://join?…", autocomplete: "off", ariaLabel: "Code" }); return [el("p", { textContent: "On the computer, “Copy as text”, then send it to yourself. It works once, for two minutes." }), i, el("button", { className: "main", textContent: "Connect", onclick: () => { close(); void go(i.value); } })]; }) }));
}
/** The ball in the dark, and the words on the paper below. */
function joining(...kids) {
  const old = $("main").querySelector(".ball");
  show(el("div", { className: "night" }, old || ball(220)), el("section", { className: "paper" }, el("i", { className: "handle" }), ...kids.filter(Boolean)));
}
const number = (x) => joining(el("p", { textContent: "Do you see the same number on your computer? Then say yes there." }), el("p", { className: "number", textContent: x }));

function sheet(make) {
  const close = () => ($("sheet").hidden = true);
  $("sheet").replaceChildren(el("div", {}, ...make(close), el("button", { textContent: "Close", onclick: close })));
  $("sheet").hidden = false;
}
$("sheet").onclick = (e) => { if (e.target === $("sheet")) $("sheet").hidden = true; };

// ---- files and settings
const taken = (path, how, all = []) => tried(async () => {
  all.forEach((b) => (b.disabled = true));
  try { await phone("get", { path, how }); if (how === "save") toast("Saved in Downloads/Nabih"); } finally { all.forEach((b) => (b.disabled = false)); progress(-2); }
})();
function fileRow(path, note) {
  return row(kindOf(path).draw, nameOf(path), note || kindOf(path).name, () => void view(path), `item file ${kindOf(path).name}`);
}
const HOWS = [["open", "Open with another app"], ["save", "Save on this phone"], ["share", "Share"]];
const more = (path) => sheet((close) => [el("p", { className: "name", textContent: nameOf(path), dir: "auto" }), ...HOWS.map(([how, label]) => el("button", { className: "act", onclick: () => { close(); void taken(path, how); } }, icon(how), label))]);

// ---- a file, inside the app
const lookAt = (path, o = {}) => ask("GET", `/look?${new URLSearchParams({ path, ...o })}`);
async function view(path) {
  const mine = ++turn, here = () => mine === turn;
  viewing = path;
  screen("file", [round("back", "Back", () => window.back()), el("p", { className: "who" }, el("b", { textContent: nameOf(path), dir: "auto" }), el("span", { id: "about", textContent: kindOf(path).name })), round("dots", "More", () => more(path))]);
  const about = (t) => { if (here()) $("about").textContent = t; };
  show(el("p", { className: "soft empty", textContent: "Opening…" }));
  $("main").scrollTop = $("main").scrollLeft = 0;
  try {
    const f = await lookAt(path);
    if (!here()) return;
    if (f.kind === "table") tableView(path, f, here, about);
    else if (f.kind === "pages") pagesView(path, f, here, about);
    else if (f.kind === "text") textView(path, f, here);
    else show(el("div", { className: "card" }, el("p", { textContent: `${kindOf(path).name} · ${size(f.size)}` }), el("p", { className: "soft", textContent: "This kind of file opens in an app of your phone." }), ...HOWS.map(([how, label], i) => el("button", { className: i ? "act" : "act main", onclick: () => void taken(path, how) }, icon(how), i ? label : "Open"))));
  } catch (e) {
    if (here()) show(el("div", { className: "card" }, el("p", { textContent: e.message, dir: "auto" }), el("button", { className: "act", textContent: "Try again", onclick: () => void view(path) }), el("button", { className: "act", textContent: "Open with another app", onclick: () => void taken(path, "open") })));
  }
}
function tableView(path, first, here, about) {
  const tabs = el("div", { className: "tabs" }), t = el("table", { className: "grid" }), foot = el("div", { className: "under" });
  show(first.sheets.length > 1 && tabs || "", t, foot);
  let body, n, f;
  const cell = (tag, v) => el(tag, { textContent: v, dir: "auto", className: typeof v === "number" ? "num" : "" });
  const add = () => {
    for (const r of f.rows) body.append(el("tr", {}, el("th", { textContent: ++n }), ...r.map((v) => cell("td", v))));
    about(`${f.sheets.length > 1 ? `${f.sheet} · ` : ""}${many(f.total, "row")}`);
    foot.replaceChildren(n < f.total ? el("button", { textContent: `Show more (${n} of ${f.total} rows)`, onclick: next }) : "", f.more ? el("p", { className: "soft", textContent: `${f.more} more columns: open the file with another app to see them.` }) : "");
  };
  const next = tried(async (e) => {
    e.target.disabled = true;
    try { const g = await lookAt(path, { sheet: f.sheet, from: n }); if (here()) (f = g), add(); } finally { e.target.disabled = false; }
  });
  const draw = (g) => {
    f = g;
    n = 0;
    body = el("tbody");
    t.dir = arabic(g.columns.join(" ") + JSON.stringify(g.rows.slice(0, 5))) ? "rtl" : "ltr";
    t.replaceChildren(el("thead", {}, el("tr", {}, el("th"), ...g.columns.map((c) => cell("th", c)))), body);
    tabs.replaceChildren(...g.sheets.map((s) => { const b = el("button", { textContent: s, dir: "auto", onclick: tried(async () => { const x = await lookAt(path, { sheet: s }); if (here()) draw(x), ($("main").scrollTop = 0); }) }); if (s === g.sheet) b.setAttribute("aria-current", "page"); return b; }));
    add();
    // An Arabic table is read from its right side.
    $("main").scrollLeft = t.dir === "rtl" ? $("main").scrollWidth : 0;
  };
  draw(first);
}
function pagesView(path, f, here, about) {
  const box = el("div", { className: "pages" }), word = f.slides ? "slide" : "page";
  if (f.pages > 1 || f.slides) about(many(f.pages, word));
  const seen = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) seen.unobserve(x.target), void load(x.target); }, { root: $("main"), rootMargin: "900px" });
  const load = async (p) => {
    p.replaceChildren(el("span", { className: "soft", textContent: f.pages > 1 ? `${word} ${p.dataset.n}…` : "Opening…" }));
    try {
      const { image } = await lookAt(path, { page: p.dataset.n });
      if (!here()) return;
      const i = el("img", { alt: `${word} ${p.dataset.n}` });
      i.onload = () => { p.className = "sheet"; p.replaceChildren(i); };
      i.src = image;
    } catch (e) { if (here()) p.replaceChildren(el("button", { textContent: `${e.message} Try again`, onclick: () => void load(p) })); }
  };
  for (let n = 1; n <= f.pages; n++) { const p = el("div", { className: `sheet waits${f.slides ? " wide" : ""}` }); p.dataset.n = n; box.append(p); seen.observe(p); }
  show(box);
  larger(box);
}
/** Two fingers, or two taps: larger and smaller, around what is touched. */
function larger(box) {
  const m = $("main");
  let z = 1, from = 0, z0 = 1, tap = 0;
  const set = (v, x, y) => {
    v = Math.min(5, Math.max(1, v));
    const r = m.getBoundingClientRect(), k = v / z, ax = x - r.left, ay = y - r.top, sx = m.scrollLeft, sy = m.scrollTop;
    z = v;
    box.style.width = `${z * 100}%`;
    m.scrollLeft = (sx + ax) * k - ax;
    m.scrollTop = (sy + ay) * k - ay;
  };
  const far = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  box.addEventListener("touchstart", (e) => { if (e.touches.length === 2) (from = far(e.touches)), (z0 = z), (tap = 0); }, { passive: true });
  box.addEventListener("touchmove", (e) => { if (e.touches.length !== 2 || !from) return; e.preventDefault(); set((z0 * far(e.touches)) / from, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2); }, { passive: false });
  box.addEventListener("touchend", (e) => { if (e.touches.length < 2) from = 0; }, { passive: true });
  box.addEventListener("click", (e) => { const now = Date.now(); if (now - tap < 320) (tap = 0), set(z > 1.2 ? 1 : 2.4, e.clientX, e.clientY); else tap = now; });
}
function textView(path, f, here) {
  const paper = f.plain ? el("pre", { className: "plain", textContent: f.text, dir: "auto" }) : written(f.text, (name) => {
    const i = el("img", { alt: "", className: "pic" });
    lookAt(path, { picture: name }).then((r) => { if (here()) i.src = r.image; }, () => i.remove());
    return i;
  });
  show(el("article", { className: "leaf" }, paper, f.cut && el("p", { className: "soft", textContent: "The rest is long: open the file with another app to read it." })));
}
function settingsPage() {
  const part = (title, about, button) => el("div", { className: "card" }, el("b", { textContent: title }), el("p", { className: "soft", textContent: about }), button);
  const lock = el("input", { type: "checkbox", checked: me.locked, id: "lock", onchange: async () => { const on = lock.checked; if (await phone("unlock", { why: "Change the lock of Nabih" })) await phone("locked", { on }); else lock.checked = !on; } });
  show(
    part(`Connected with ${me.pc}`, "Straight to your computer, on your Wi-Fi. Nothing passes through the internet.", el("button", { className: "bad", textContent: "Disconnect this phone", onclick: () => sheet((close) => [el("p", { textContent: "This phone will need a new code to connect again. The conversations stay on the computer." }), el("button", { className: "bad", textContent: "Disconnect", onclick: async () => { close(); await phone("leave"); void home(); } })]) })),
    part("Notifications", me.notes ? "On: you are told when a work is done." : "Off: you are not told when a work is done.", el("button", { textContent: me.notes ? "Change" : "Switch on", onclick: () => void phone("notes", { settings: me.notes }) })),
    !me.awake ? part("Told at once, even when the phone sleeps", "Android stops the connection of sleeping apps to save the battery. Let Nabih go on.", el("button", { textContent: "Allow", onclick: () => void phone("awake") })) : "",
    me.secure ? el("label", { className: "card switch" }, el("span", {}, el("b", { textContent: "Lock Nabih" }), el("br"), el("span", { className: "soft", textContent: "Asks for your fingerprint or code to open it" })), lock) : "",
  );
}

// ---- a conversation
let stick = true;
$("main").addEventListener("scroll", () => { const m = $("main"); stick = m.scrollHeight - m.scrollTop - m.clientHeight < 80; }, { passive: true });
async function openChat(id) {
  const mine = ++turn;
  chat = id;
  stick = true;
  void phone("seen", { chat: id });
  drawn = 0;
  began = 0;
  opened.clear();
  const title = el("b", { textContent: "…", dir: "auto" });
  screen("chat", [round("back", "Back", () => window.back()), el("p", { className: "who" }, title)]);
  show(empty("Opening…"));
  let rev = -1, slow = 1500;
  while (mine === turn && front) {
    try {
      const c = await ask("GET", `/chat?id=${encodeURIComponent(id)}&rev=${rev}`);
      if (mine !== turn) return;
      slow = 1500;
      if (c.rev !== rev) (title.textContent = c.title), draw(c);
      rev = c.rev;
      await pause(300);
    } catch (e) {
      if (mine !== turn) return;
      if (/gone/.test(e.message)) { chat = null; toast(e.message); return home(); }
      if (rev < 0) show(el("p", { className: "bad", textContent: e.message }));
      await pause((slow = Math.min(slow * 2, 15000)));
    }
  }
}
let said = "", began = 0;
const opened = new Set();
function draw(c) {
  if (!c.working) began = 0;
  const kids = [];
  for (const m of c.messages) {
    if (m.role === "user") kids.push(el("div", { className: "me", dir: "auto" }, m.text, ...(m.sent || []).map((f) => el("small", { textContent: `📎 ${f}` }))));
    else {
      const it = written(m.text || "");
      const did = m.steps || [];
      if (m.state === "working") {
        const far = howFar(m);
        began = began || Date.now() - (c.seconds || 0) * 1000;
        it.prepend(el("div", { className: "work" }, el("span", { className: "far" }, el("span", { textContent: c.ask ? "Waits for your answer" : far.words ? `Working now · ${far.words}` : "Working now" }), since(began)), bar(far.at), el("ul", { className: "steps" }, ...stepsNow(m).map(step))));
      } else if (did.length) {
        const k = c.messages.indexOf(m), d = el("details", { open: opened.has(k), ontoggle: () => (d.open ? opened.add(k) : opened.delete(k)) }, el("summary", { textContent: `What it did · ${many(did.length, "step")}` }), el("ul", { className: "steps" }, ...did.map(step)));
        it.prepend(d);
      }
      for (const f of m.files) it.append(fileRow(f));
      if (m.state === "stopped") it.append(el("p", { className: "soft", textContent: "Stopped" }));
      if (m.state === "error") it.classList.add("bad");
      kids.push(el("div", { className: "answer" }, it));
    }
  }
  if (c.ask) kids.push(question(c.ask));
  // A question that is being answered keeps what is written in it.
  const open = document.activeElement?.closest?.(".question");
  if (open && c.ask && said === c.ask.id) return;
  said = c.ask?.id ?? "";
  // Only what is new comes in softly.
  kids.slice(drawn).forEach((k) => k.classList.add("new"));
  drawn = kids.length;
  const m = $("main"), top = m.scrollTop;
  show(...kids);
  m.scrollTop = stick ? m.scrollHeight : top;
}
function question(a) {
  const box = el("div", { className: "card question" }, el("small", { textContent: "Nabih waits for your answer" }), el("p", { textContent: a.title, dir: "auto" }), a.detail && el("pre", { textContent: a.detail, dir: "auto" }));
  box.dataset.id = a.id;
  const say = (ok, text) => tried(async () => {
    // Something is removed or changed on the computer: the owner of the phone says it, not who holds it.
    if (ok && a.danger && !(await phone("unlock", { why: a.title.slice(0, 120) }))) return;
    box.querySelectorAll("button").forEach((b) => (b.disabled = true));
    await ask("POST", "/answer", { id: a.id, ok, ...(text === undefined ? {} : { text }) });
  });
  if (a.choices.length) box.append(...a.choices.map((x) => el("button", { className: "item", textContent: x, dir: "auto", onclick: say(true, x) })));
  if (a.words) {
    const t = el("input", { className: "line", dir: "auto", ariaLabel: "Your answer" });
    box.append(t, el("div", { className: "row" }, el("button", { textContent: "Skip", onclick: say(false) }), el("button", { className: "main", textContent: "Answer", onclick: () => t.value.trim() && say(true, t.value.trim())() })));
  } else if (!a.choices.length) box.append(el("div", { className: "row" }, el("button", { textContent: "No", onclick: say(false) }), el("button", { className: "main", textContent: a.danger ? "Yes, do it" : "Yes", onclick: say(true) })));
  return box;
}

/** How much of a file has passed. */
const progress = (v) => { $("passed").hidden = v === -2; $("passed").style.setProperty("--at", v < 0 ? "100%" : `${v}%`); };

window.news = (what, v) => {
  if (what === "number") number(v);
  else if (what === "say") toast(v, 6000);
  else if (what === "progress") progress(v);
  else if (what === "chat") { $("sheet").hidden = true; page = "home"; viewing = ""; void openChat(v); }
  else if (what === "gone") { toast("This phone was removed on the computer.", 6000); chat = null; void home(); }
  else if (what === "front") {
    const was = front;
    front = v;
    // Back from another app: what is on the screen is asked again.
    if (v && !was && me.joined && $("sheet").hidden && !viewing) void home();
  }
};
void home();
