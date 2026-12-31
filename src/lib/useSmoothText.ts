import { useEffect, useRef, useState } from "react";

/**
 * The text as it is shown: it runs at an even speed even when it arrives in lumps (some words, a whole sentence,
 * a whole answer held until it was checked). The speed follows the time between two arrivals, so it never lags far behind.
 */
export function useSmoothText(text: string, live: boolean): string {
  const [count, setCount] = useState(text.length);
  const at = useRef({ pos: text.length, speed: 0, aim: 0, gap: 0.4, last: 0, drawn: 0, text, frame: 0 }).current;

  useEffect(() => {
    if (text === at.text && live) return;
    const now = performance.now();
    // A line that is replaced (12% by 13%) is not typed again.
    if (!text.startsWith(at.text.slice(0, Math.floor(at.pos)))) at.pos = text.length;
    if (at.last && text !== at.text) at.gap += 0.25 * (Math.min(4, (now - at.last) / 1000) - at.gap);
    if (text !== at.text) at.last = now;
    at.text = text;
    const left = text.length - at.pos;
    if (left <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      at.pos = text.length;
      return setCount(text.length);
    }
    at.aim = left / (live ? Math.min(3, Math.max(0.15, at.gap * 1.3)) : Math.min(1.5, Math.max(0.25, left / 900)));
    if (!at.speed || !live) at.speed = at.aim;
    if (at.frame) return;
    let before = now;
    const tick = (t: number) => {
      const dt = Math.max(0, t - before) / 1000;
      before = Math.max(before, t);
      at.speed += (at.aim - at.speed) * Math.min(1, dt * 8);
      at.pos = Math.min(at.text.length, at.pos + at.speed * dt);
      const end = at.pos >= at.text.length;
      // A long answer is drawn a little less often: each drawing costs more.
      if (end || t - at.drawn >= Math.min(80, at.text.length / 200)) {
        at.drawn = t;
        let n = Math.floor(at.pos);
        if (/[\ud800-\udbff]/.test(at.text[n - 1] ?? "")) n--; // not half an emoji
        setCount(end ? at.text.length : n);
      }
      at.frame = end ? 0 : requestAnimationFrame(tick);
    };
    at.frame = requestAnimationFrame(tick);
  }, [text, live, at]);
  useEffect(() => () => {
    cancelAnimationFrame(at.frame);
    at.frame = 0;
  }, [at]);

  return count >= text.length ? text : text.slice(0, count);
}

/** Markdown cut anywhere, made whole: no loose ** or half a table while the text runs. */
export function wholeMarkdown(cut: string): string {
  if ((cut.match(/^\s*```/gm) ?? []).length % 2) return cut; // inside a block of code
  const lines = cut.split("\n");
  let last = lines.pop()!;
  if (/^\s*\|/.test(last)) {
    // A table grows by whole rows, and starts when its second line is there.
    if (!/^\s*\|/.test(lines[lines.length - 1] ?? "")) return lines.join("\n");
    if (!/^\s*\|/.test(lines[lines.length - 2] ?? "")) lines.pop();
    return lines.join("\n");
  }
  if (last === "" && /^\s*\|/.test(lines[lines.length - 1] ?? "") && !/^\s*\|/.test(lines[lines.length - 2] ?? "")) return lines.slice(0, -1).join("\n");
  // Only the sign of a title, a list, a line or a block so far.
  if (/^\s*(#{1,6}|[-*_+=>`]+|\d+[.)])\s*$/.test(last)) return lines.join("\n");
  last = last.replace(/!?\[[^\]]*(\]?|\]\([^)]*)$/, (m) => (m.startsWith("!") ? "" : m.slice(1).replace(/\].*$/, "")));
  last = last.replace(/[*_`~]+$/, (m, i) => (last.slice(0, i).split(m).length % 2 ? "" : m));
  const signs = last.replace(/^\s*[-*+]\s+/, "");
  if ((signs.match(/`/g) ?? []).length % 2) return [...lines, `${last}\``].join("\n");
  const plain = signs.replace(/`[^`]*`/g, "");
  for (const s of ["**", "~~"]) if ((plain.split(s).length - 1) % 2) last = last.trimEnd() + s;
  if (/(^|[\s("«])\*(?=[^\s*])[^*]*$/.test(plain.replace(/\*\*/g, ""))) last = `${last.trimEnd()}*`;
  return [...lines, last].join("\n");
}
