/* In the page (apart from its own code): what it shows, where things are, and the hand that clicks and writes. Put there only when Nabih asks. */
if (!globalThis.__helperPage) {
  const DOC = Math.random().toString(36).slice(2, 8), ids = new WeakMap(), byId = new Map();
  /** What each number was: a list that is drawn anew makes new boxes for the same things. */
  const was1 = new Map();
  let count = 0, moved = Date.now();
  new MutationObserver(() => (moved = Date.now())).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const idOf = (el) => { let id = ids.get(el); if (!id) { id = `${DOC}-${++count}`; ids.set(el, id); byId.set(id, new WeakRef(el)); } return id; };
  const clean = (s) => String(s ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim();
  /** Without accents, capitals and the signs over Arabic letters: "Élève" is found with "eleve", "أحمد" with "احمد". */
  const plain = (s) => clean(s).normalize("NFKD").replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").toLowerCase();
  const SECRET = /^(cc-|one-time-code|current-password|new-password)/;
  const KINDS = { link: "Hyperlink", button: "Button", textbox: "Edit", searchbox: "Edit", combobox: "ComboBox", listbox: "List", checkbox: "CheckBox", switch: "CheckBox", menuitemcheckbox: "CheckBox", radio: "RadioButton", menuitemradio: "RadioButton", tab: "TabItem", menuitem: "MenuItem", option: "ListItem", treeitem: "TreeItem", slider: "Slider", spinbutton: "Spinner" };
  const roleOf = (el) => {
    const t = el.tagName, r = KINDS[(el.getAttribute("role") ?? "").split(" ")[0]];
    if (t === "INPUT") {
      const k = el.type;
      if (k === "hidden") return "";
      if (/^(button|submit|reset|image|file|color)$/.test(k)) return "Button";
      if (k === "checkbox") return "CheckBox";
      if (k === "radio") return "RadioButton";
      if (k === "range") return "Slider";
      return r === "ComboBox" ? "ComboBox" : "Edit";
    }
    if (t === "TEXTAREA") return "Edit";
    if (t === "SELECT") return "ComboBox";
    if (el.isContentEditable && !el.parentElement?.isContentEditable) return "Edit";
    if (r && r !== "List") return r;
    if (t === "A" && el.hasAttribute("href")) return "Hyperlink";
    if (t === "BUTTON" || t === "SUMMARY") return "Button";
    return "";
  };
  /** The words of a label, without the field in it. */
  const wordsOf = (l) => { const c = l.cloneNode(true); c.querySelectorAll("select,textarea,input,button,script,style").forEach((x) => x.remove()); return c.textContent; };
  const labelOf = (el) => {
    const by = clean((el.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((i) => i && (el.getRootNode().getElementById?.(i)?.textContent ?? "")).join(" "));
    const tag = el.tagName, field = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || el.isContentEditable;
    return by || clean(el.getAttribute("aria-label")) || (field && clean([...(el.labels ?? [])].map(wordsOf).join(" "))) || (tag === "INPUT" && /^(button|submit|reset)$/.test(el.type) && clean(el.value))
      || (!field && clean(el.innerText ?? el.textContent)) || clean(el.getAttribute("placeholder")) || clean(el.getAttribute("aria-placeholder")) || clean(el.getAttribute("alt")) || clean(el.getAttribute("title"))
      || clean(el.querySelector?.("img[alt]")?.alt) || clean(el.querySelector?.("svg title")?.textContent) || (field && clean(el.name)) || "";
  };
  const secret = (el) => el.type === "password" || SECRET.test(el.getAttribute("autocomplete") ?? "");
  const choices = (el) => [...el.options].map((o) => clean(o.textContent)).filter(Boolean);
  const valueOf = (el) => {
    if (secret(el)) return "";
    if (el.tagName === "SELECT") { const l = choices(el); return `${clean(el.selectedOptions[0]?.textContent)} (choices: ${l.slice(0, 15).join(" | ")}${l.length > 15 ? " | …" : ""})`; }
    if (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|reset|image|file)$/.test(el.type))) return clean(el.value);
    return el.isContentEditable ? clean(el.innerText) : "";
  };
  const onOf = (el, role) => {
    if (role === "CheckBox" || role === "RadioButton") return (el.tagName === "INPUT" ? el.checked : el.getAttribute("aria-checked") === "true") ? 1 : 0;
    return el.getAttribute("aria-selected") === "true" || (el.getAttribute("aria-current") ?? "false") !== "false" ? 1 : null;
  };
  const meets = (r, c) => r.right > c.left + 1 && r.left < c.right - 1 && r.bottom > c.top + 1 && r.top < c.bottom - 1;
  /** Everything a person sees or reaches by scrolling, in its order. */
  function look(most = 5000) {
    const out = [], screen = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const row = (el, role, name, rect, clip, depth) => out.push({ el, role, name: name.slice(0, 700), depth, off: !meets(rect, clip) });
    const walk = (el, clip, depth, inside, hand) => {
      if (out.length >= most || el.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|LINK|META)$/.test(el.tagName) || el.getAttribute("aria-hidden") === "true") return;
      const css = getComputedStyle(el);
      if (css.display === "none") return;
      const seen = css.visibility === "visible" && css.opacity !== "0", rect = el.getBoundingClientRect(), sized = rect.width > 1 && rect.height > 1;
      let role = seen || el.tagName === "INPUT" ? roleOf(el) : "";
      const points = css.cursor === "pointer";
      // A box without a role that is made to be clicked: the outermost one.
      if (!role && !inside && seen && sized && ((points && !hand) || el.hasAttribute("onclick")) && !el.querySelector("a[href],button,input,select,textarea,[role=button],[role=link]") && clean(el.innerText).length < 200) role = "Button";
      let within = inside;
      if (role && (sized || el.tagName === "INPUT")) {
        const name = labelOf(el);
        // A hidden tick box is clicked through its label.
        row(el, role, name, sized ? rect : (el.labels?.[0] ?? el).getBoundingClientRect(), clip, depth);
        if (/^(Edit|ComboBox|Button|CheckBox|RadioButton|Slider|Spinner)$/.test(role) && !el.querySelector("a[href],button,input,select,textarea")) return;
        within = true;
      } else if (el.tagName === "IMG" && seen && rect.width > 40 && rect.height > 40 && clean(el.alt) && !inside) return row(el, "Image", clean(el.alt), rect, clip, depth);
      // The label of a field is its name, told with the field.
      else if (seen && sized && !inside && !(el.tagName === "LABEL" && el.control)) {
        const text = clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(" "));
        if (text) {
          // A line of text with bold or coloured words in it is one text.
          const whole = ![...el.querySelectorAll("*")].some((c) => roleOf(c) || !/^inline/.test(getComputedStyle(c).display));
          row(el, "Text", whole ? clean(el.innerText) : text, rect, clip, depth);
          if (whole) return;
        }
      }
      const c = /auto|scroll|hidden|clip/.test(css.overflow + css.overflowY + css.overflowX) && el !== document.body && el !== document.documentElement && sized
        ? { left: Math.max(clip.left, rect.left), top: Math.max(clip.top, rect.top), right: Math.min(clip.right, rect.right), bottom: Math.min(clip.bottom, rect.bottom) } : clip;
      const kids = el.shadowRoot ? el.shadowRoot.children : el.tagName === "SLOT" && el.assignedElements().length ? el.assignedElements() : el.children;
      for (const k of kids) walk(k, css.position === "fixed" ? screen : c, depth + 1, within, hand || points);
    };
    walk(document.body ?? document.documentElement, screen, 1, false, false);
    return out;
  }
  const remember = (x) => { const id = idOf(x.el); was1.set(id, { role: x.role, name: x.name }); return id; };
  /** The thing with this number, or the only one that is the same now. */
  const thing = (id) => { const el = byId.get(id)?.deref(); if (el?.isConnected) return el; const w = was1.get(id), l = w && w.name ? look().filter((x) => x.role === w.role && x.name === w.name) : []; return l.length === 1 ? l[0].el : null; };
  const tell = (x) => ({ id: remember(x), role: x.role, name: x.name, value: /^(Edit|ComboBox|Slider|Spinner)$/.test(x.role) ? valueOf(x.el).slice(0, 20_000) : "", depth: x.depth, off: x.off, enabled: !(x.el.disabled || x.el.getAttribute("aria-disabled") === "true"), password: x.role === "Edit" && secret(x.el), ro: Boolean(x.el.readOnly), on: onOf(x.el, x.role) });
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  /** Until the page is still. */
  const still = async (quiet, most) => { const from = Date.now(); while (Date.now() - from < most && (Date.now() - moved < quiet || document.readyState === "loading")) await wait(40); };
  const high = (b) => b === document.scrollingElement ? innerHeight : b.clientHeight;
  /** What can be scrolled, the largest first: on many sites it is not the page but a part of it. */
  function movers() {
    const root = document.scrollingElement ?? document.documentElement, out = [], rootCss = getComputedStyle(root).overflowY, bodyCss = document.body ? getComputedStyle(document.body).overflowY : "";
    if (root.scrollHeight > innerHeight + 20 && rootCss !== "hidden" && !(bodyCss === "hidden" && rootCss === "visible")) out.push({ el: root, size: innerWidth * innerHeight * 1.2 });
    const all = (n) => { for (const el of n.querySelectorAll("*")) { if (el.shadowRoot) all(el.shadowRoot); if (el === root || el === document.body && out.length || el.scrollHeight <= el.clientHeight + 20 || el.clientHeight < 80 || el.clientWidth < 80 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue; const r = el.getBoundingClientRect(), w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); if (w > 60 && h > 60) out.push({ el, size: w * h }); } };
    all(document);
    return out.sort((a, b) => b.size - a.size).map((x) => x.el);
  }
  const go = (el, top) => el.scrollTo({ top, behavior: "instant" });
  const where = (el = movers()[0]) => { if (!el) return "all of it is on the screen"; const h = high(el), n = Math.max(1, Math.ceil(el.scrollHeight / h)); return `screen ${Math.min(n, Math.round(el.scrollTop / h) + 1)} of ${n}${el.scrollTop + h >= el.scrollHeight - 4 ? " (the end, unless more loads)" : ""}`; };
  const show = (el) => {
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    try { el.animate([{ outline: "3px solid #2563eb", outlineOffset: "2px" }, { outline: "3px solid transparent", outlineOffset: "2px" }], { duration: 1500 }); } catch { /* only to show the user */ }
  };
  /** The rows with these words: all of them in one, else each of them, so that "red shoes price" finds something too. */
  function match(rows, text) {
    const want = plain(text), words = want.split(" ").filter((w) => w.length > 1 || /\d/.test(w)), of = (x) => plain(`${x.name} ${x.role === "Edit" && secret(x.el) ? "" : valueOf(x.el)}`);
    const all = rows.map((x) => ({ x, t: x.role === "Text" || x.role === "Image" || x.role === "Hyperlink" || x.role === "Button" ? plain(x.name) : of(x) }));
    const whole = all.filter((r) => r.t.includes(want)), each = whole.length ? whole : all.filter((r) => words.length && words.every((w) => r.t.includes(w)));
    // The shortest text that says it is the thing itself, not what is around it.
    return each.sort((a, b) => (a.t === want ? 0 : 1) - (b.t === want ? 0 : 1) || a.t.length - b.t.length).map((r) => r.x);
  }
  /** What belongs to it: the price and the button of the same product, the answers to the same question. */
  function around(el, rows) {
    for (let p = el.parentElement ?? el.getRootNode().host, n = 0; p && p !== document.body && n < 9; p = p.parentElement ?? p.getRootNode().host, n++) {
      const l = rows.filter((x) => x.el !== el && p.contains(x.el));
      if (l.length > 40) return [];
      if (l.length >= 2 && l.some((x) => x.role !== "Text" && x.role !== "Image")) return l.slice(0, 14);
    }
    return [];
  }
  /** What a click or a text can be for, by its exact name: what is on the screen first, a button before the words beside it. */
  function exact(name, role) {
    const want = plain(name), rank = (x) => (x.role === "Text" || x.role === "Image" ? 2 : x.off ? 1 : 0), all = look().filter((x) => plain(x.name) === want && (!role || role(x.role))).sort((a, b) => rank(a) - rank(b));
    return all.filter((x) => rank(x) === rank(all[0]));
  }
  /** A list that the page draws itself: opened, and its choice clicked. */
  async function pick(el, text) {
    const want = plain(text), OPTIONS = "[role=option],[role=menuitem],[role=menuitemradio],[role=treeitem],li", seen = (o) => { const r = o.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(o).visibility === "visible"; };
    const options = () => { const box = document.getElementById(el.getAttribute("aria-controls") ?? el.getAttribute("aria-owns") ?? ""), l = [...(box ?? document).querySelectorAll(OPTIONS)].filter((o) => seen(o) && !o.contains(el)); return l.some((o) => o.getAttribute("role")) ? l.filter((o) => o.getAttribute("role")) : l; };
    const before = new Set(options());
    if (el.getAttribute("aria-expanded") !== "true") await globalThis.__helperPage.click({ id: idOf(el) });
    let l = [];
    for (let n = 0; n < 25; n++) {
      l = options(); const fresh = l.filter((o) => !before.has(o)), from = fresh.length ? fresh : l, o = from.find((x) => plain(x.innerText) === want) ?? (from.filter((x) => plain(x.innerText).includes(want)).length === 1 ? from.find((x) => plain(x.innerText).includes(want)) : null);
      if (o) { const r = await globalThis.__helperPage.click({ id: idOf(o) }); return r.why ? { why: r.why } : { value: clean(o.innerText) }; }
      await wait(100);
    }
    return { why: l.length ? `"${text}" is not one of its choices: ${l.slice(0, 30).map((o) => clean(o.innerText).slice(0, 60)).join(" | ")}` : "its list did not open: click it, then read" };
  }
  const near = (l) => l.filter((x) => !x.off).length ? [...l.filter((x) => !x.off), ...l.filter((x) => x.off)] : l;
  globalThis.__helperPage = {
    async read({ find = "", settle = 0, load = true, ms = 15_000 }) {
      if (settle) await still(300, settle);
      let rows = look();
      if (!find) return { title: document.title, where: where(), elements: rows.map(tell) };
      const until = Date.now() + ms;
      let got = match(rows, find), down = 0;
      // Not there yet: the page is read to its end, and what it loads on the way is read too.
      if (!got.length && load) for (const m of movers().slice(0, 3)) {
        const from = m.scrollTop;
        let end = 0;
        // What lies above first: a list that only holds what is on the screen forgot it.
        if (from > 0) { go(m, 0); await wait(35); await still(70, 800); rows = look(); got = match(rows, find); }
        while (!got.length && end < 2 && Date.now() < until && down < 120) {
          const top = m.scrollTop, tall = m.scrollHeight;
          go(m, top + high(m) * 0.85); down++;
          await wait(35); await still(70, 900);
          const more = m.scrollHeight > tall + 4;
          if (m.scrollTop < top + 4 && !more) { end++; await wait(500); } else end = 0;
          rows = look(); got = match(rows, find);
        }
        if (got.length) break;
        go(m, from);
      }
      got = near(got);
      if (got.length) { show(got[0].el); await wait(80); rows = look(); if (!got[0].el.isConnected) got = near(match(rows, find)); const now = new Map(rows.map((x) => [x.el, x])); got = got.map((x) => now.get(x.el) ?? x); }
      const beside = got.slice(0, 2).flatMap((x) => around(x.el, rows)).filter((x, i, l) => l.findIndex((y) => y.el === x.el) === i && !got.slice(0, 15).some((g) => g.el === x.el));
      return { title: document.title, where: where(), found: got.length, down, late: Date.now() >= until, elements: [...got.slice(0, 15).map((x) => ({ ...tell(x), off: false, hit: true })), ...beside.map((x) => ({ ...tell(x), off: false }))] };
    },
    async scroll({ lines = 5, to = "" }) {
      const m = movers()[0];
      if (!m) return { where: where(), why: "nothing can be scrolled here: all of it is on the screen" };
      const top = m.scrollTop;
      if (to === "top") go(m, 0);
      else if (to === "bottom") for (let i = 0; i < 6; i++) { const h = m.scrollHeight; go(m, h); await wait(150); await still(200, 1200); if (m.scrollHeight <= h + 4) break; }
      else go(m, top + Math.sign(lines) * Math.min(Math.abs(lines) * 100, high(m) * Math.max(0.85, Math.abs(lines) / 10)));
      await wait(60); await still(200, 1500);
      return { where: where(m), same: Math.abs(m.scrollTop - top) < 3 };
    },
    async click({ id, double, right, mouse }) {
      let el = thing(id);
      if (!el) return { gone: true };
      const face = el.getBoundingClientRect().width > 1 ? el : el.labels?.[0] ?? el;
      let r = face.getBoundingClientRect();
      if (r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth || !r.width) { face.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }); await wait(120); r = face.getBoundingClientRect(); }
      if (el.disabled || el.getAttribute("aria-disabled") === "true") return { why: "it is off: the page wants something else first (a field, a choice)" };
      const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
      let top = document.elementFromPoint(x, y);
      while (top?.shadowRoot) { const t = top.shadowRoot.elementFromPoint(x, y); if (!t || t === top) break; top = t; }
      const holds = (a, b) => { for (let n = b; n; n = n.parentNode ?? n.host) if (n === a) return true; return false; };
      if (top && !holds(face, top) && !holds(top, face) && ![...(el.labels ?? [])].some((l) => holds(l, top))) {
        let box = top; while (box.parentElement && box.parentElement !== document.body && !/fixed|sticky/.test(getComputedStyle(box).position)) box = box.parentElement;
        return { why: `something lies over it: "${clean(box.innerText).slice(0, 120) || box.tagName.toLowerCase()}". Close that first (Close, Accept, Not now), then click again` };
      }
      if (mouse || el.type === "file") return { mouse: true, name: labelOf(el), role: roleOf(el) || "Text" };
      const at = top && holds(face, top) ? top : face, o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: right ? 2 : 0, buttons: right ? 2 : 1 }, was = moved, page = location.href;
      const ptr = (t, more) => at.dispatchEvent(new PointerEvent(t, { ...o, pointerId: 1, pointerType: "mouse", isPrimary: true, ...more })), ms = (t, more) => at.dispatchEvent(new MouseEvent(t, { ...o, detail: 1, ...more }));
      ptr("pointerover"); ms("mouseover"); ptr("pointermove", { buttons: 0 }); ms("mousemove", { buttons: 0 });
      ptr("pointerdown");
      if (ms("mousedown")) (el.closest("a[href],button,input,select,textarea,[tabindex],[contenteditable]") ?? el).focus?.({ preventScroll: true });
      ptr("pointerup", { buttons: 0 }); ms("mouseup", { buttons: 0 });
      if (right) ms("contextmenu");
      else {
        // A link for another tab: opened by the helper, the browser would stop it as an unwanted window.
        const a = at.closest?.("a[href]");
        if (a && a.target && !/^_(self|top|parent)$/.test(a.target) && /^https?:/.test(a.href)) {
          let stopped = true; const keep = (e) => { stopped = e.defaultPrevented; e.preventDefault(); };
          window.addEventListener("click", keep, { once: true }); at.click(); window.removeEventListener("click", keep);
          if (!stopped) return { open: a.href };
        } else at.click();
        if (double) { ms("mousedown", { detail: 2 }); ms("mouseup", { detail: 2, buttons: 0 }); ms("click", { detail: 2 }); ms("dblclick", { detail: 2 }); }
      }
      await wait(250);
      return { same: moved === was && location.href === page };
    },
    /** The number of the one thing with this name; waited for, because the step before may just have brought it. */
    async one({ name, field, ms = 0 }) {
      const until = Date.now() + ms, ok = field ? (r) => /^(Edit|ComboBox|CheckBox|RadioButton|Slider|Spinner)$/.test(r) : null;
      let l = exact(name, ok);
      while (!l.length && Date.now() < until) { await wait(120); l = exact(name, ok); }
      if (l.length) return { count: l.length, ...tell(l[0]) };
      const like = match(look(), name).filter((x) => x.role !== "Image" && (!ok || ok(x.role))).slice(0, 6);
      return { count: 0, like: like.map((x) => `${x.role} "${x.name.slice(0, 60)}"`) };
    },
    /** A whole form in one go: each field, and what it did not take. */
    async fill({ fields }) {
      const out = [];
      for (const { id, text } of fields) {
        let el = thing(id);
        if (!el) { out.push({ why: "it is not in the page any more" }); continue; }
        if (!roleOf(el)) el = el.closest("label")?.control ?? el;
        const role = roleOf(el);
        let r;
        if (role === "CheckBox" || role === "RadioButton") {
          const want = role === "RadioButton" || !/^(false|no|off|0|untick(ed)?|uncheck(ed)?|non|لا)$/i.test(String(text).trim());
          if (onOf(el, role) === (want ? 1 : 0)) r = {};
          else { r = await this.click({ id: idOf(el) }); if (!r.why && !r.gone && el.isConnected && onOf(el, role) !== (want ? 1 : 0)) r = { why: "it did not take the click" }; }
          r = r.why || r.gone ? { why: r.why ?? "it is not in the page any more" } : { value: want ? "ticked" : "not ticked" };
        } else if (role === "Button" || role === "Hyperlink") r = { why: "this is a button, not a field" };
        else r = await this.type({ id: idOf(el), text });
        out.push(r.gone ? { why: "it is not in the page any more" } : { value: r.value, why: r.why });
      }
      return { out };
    },
    /** The video or the sound of the page: what plays, else the largest. */
    async media({ action, value = "", ask = false }) {
      const all = []; const find = (n) => { for (const el of n.querySelectorAll("*")) { if (/^(VIDEO|AUDIO)$/.test(el.tagName)) all.push(el); if (el.shadowRoot) find(el.shadowRoot); } };
      find(document);
      const size = (m) => { const r = m.getBoundingClientRect(); return r.width * r.height; }, score = (m) => (m.paused || m.ended ? 0 : 1e8) + (m.muted ? 0 : 1e7) + size(m) + (m.currentSrc || m.srcObject ? 10 : 0), m = all.filter((x) => x.currentSrc || x.src || x.srcObject || x.querySelector("source")).sort((a, b) => score(b) - score(a))[0];
      if (!m) return { none: true };
      if (ask) return { score: score(m) };
      const time = (s) => { const t = String(s).trim().split(":").map(Number); return t.length > 1 && t.every(Number.isFinite) ? t.reduce((a, b) => a * 60 + b, 0) : Number(String(s).replace(/s(ec\w*)?$/i, "")); };
      const v = String(value).trim(), end = Number.isFinite(m.duration) ? m.duration : Infinity;
      if (action === "play") { const no = await Promise.race([m.play().then(() => "", (e) => String(e.message)), wait(3000).then(() => "")]); if (no && m.paused) return { why: "the page does not let it start by itself: click its play button" }; }
      else if (action === "pause") m.pause();
      else if (action === "mute") m.muted = true;
      else if (action === "unmute") { m.muted = false; if (!m.volume) m.volume = 0.5; }
      else if (action === "seek") {
        if (/(^|\.)netflix\.com$/.test(location.hostname)) return { why: "this site does not take it: press the key right or left, 10 seconds each time" };
        const by = /^[+-]/.test(v), n = /%$/.test(v) ? (end * parseFloat(v)) / 100 : time(by ? v.slice(1) : v);
        if (!Number.isFinite(n)) return { why: "value is +30, -10, 1:30 or 50%" };
        const to = Math.min(Math.max(0, by ? m.currentTime + (v[0] === "-" ? -n : n) : n), end === Infinity ? 1e9 : Math.max(0, end - 0.2));
        m.currentTime = to; await wait(200);
        if (Math.abs(m.currentTime - to) > 5) return { why: "the player went back by itself: an advertisement may be on, or it is live" };
      } else if (action === "speed") { const n = Number(v.replace(/x$/i, "")); if (!(n >= 0.25 && n <= 4)) return { why: "speed is between 0.25 and 4" }; m.playbackRate = n; }
      else if (action === "volume") { const by = /^[+-]/.test(v), n = parseFloat(v); if (!Number.isFinite(n)) return { why: "value is 0 to 100, +20 or -20" }; const to = Math.min(1, Math.max(0, by ? m.volume + n / 100 : n / 100)); m.volume = to; if (to) m.muted = false; }
      await wait(150);
      const clock = (s) => (Number.isFinite(s) ? `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "live");
      return { state: `${m.paused ? "paused" : "playing"} at ${clock(m.currentTime)} of ${clock(m.duration)}, speed ${m.playbackRate}, volume ${Math.round(m.volume * 100)}%${m.muted ? " (muted)" : ""}` };
    },
    async type({ id, text, add, enter }) {
      let el = thing(id);
      if (!el) return { gone: true };
      // The words beside a field stand for the field.
      if (!roleOf(el)) el = el.closest("label")?.control ?? el;
      if (secret(el)) return { why: "this is a secret field: the user types it" };
      if (el.disabled || el.readOnly) return { why: "nothing can be written in it" };
      el.scrollIntoView({ block: "center", behavior: "instant" });
      if (el.tagName === "SELECT") {
        const w = plain(text), l = [...el.options], o = l.find((x) => plain(x.textContent) === w || x.value === text) ?? l.find((x) => w && plain(x.textContent).includes(w));
        if (!o) return { why: `"${text}" is not one of its choices: ${choices(el).slice(0, 40).join(" | ")}` };
        el.value = o.value;
        for (const t of ["input", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
        return { value: clean(o.textContent) };
      }
      if (roleOf(el) === "ComboBox" && !/^(INPUT|TEXTAREA)$/.test(el.tagName) && !el.isContentEditable && !el.querySelector("input:not([type=hidden]),textarea")) return pick(el, text);
      let f = el;
      if (!/^(INPUT|TEXTAREA)$/.test(el.tagName) && !el.isContentEditable) f = el.querySelector("input:not([type=hidden]),textarea,[contenteditable]:not([contenteditable=false])") ?? el;
      if (!/^(INPUT|TEXTAREA)$/.test(f.tagName) && !f.isContentEditable) { el.click(); await wait(200); f = document.activeElement ?? el; if (!/^(INPUT|TEXTAREA)$/.test(f.tagName) && !f.isContentEditable) return { why: "nothing can be written in it: click it first, then read" }; }
      if (secret(f)) return { why: "this is a secret field: the user types it" };
      f.focus();
      const field = /^(INPUT|TEXTAREA)$/.test(f.tagName);
      if (field && /^(date|time|month|week|datetime-local|number|range|color)$/.test(f.type)) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(f, text);
        for (const t of ["input", "change"]) f.dispatchEvent(new Event(t, { bubbles: true }));
        if (text && !f.value) return { why: `it does not take "${text}"${/^(date|month)/.test(f.type) ? ": write it as 2026-12-31" : f.type === "time" ? ": write it as 14:30" : ""}` };
      } else {
        if (field) { if (add) f.setSelectionRange?.(f.value.length, f.value.length); else f.select(); }
        else { const s = getSelection(), r = document.createRange(); r.selectNodeContents(f); if (add) r.collapse(false); s.removeAllRanges(); s.addRange(r); }
        // As if it came from the keyboard: the editor of the page hears it.
        const done = text ? document.execCommand("insertText", false, text) : document.execCommand("delete");
        if (field && !(add ? f.value.endsWith(text) : f.value === text) && !(done && f.value)) {
          Object.getOwnPropertyDescriptor(f.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(f, add ? f.value + text : text);
          f.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
        }
      }
      if (enter) {
        await wait(150);
        const k = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
        const on = f.dispatchEvent(new KeyboardEvent("keydown", k)) && f.dispatchEvent(new KeyboardEvent("keypress", k));
        f.dispatchEvent(new KeyboardEvent("keyup", k));
        if (on && f.tagName === "INPUT" && f.form) f.form.requestSubmit(f.form.querySelector("[type=submit]:not([disabled]),button:not([type]):not([disabled])") ?? undefined);
        else if (on && !field) return { value: clean(f.innerText), enter: true };
      } else f.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(150);
      return { value: field ? f.value : clean(f.innerText) };
    },
  };
}
