import { useEffect, useRef } from "react";

/** Where each colour of the theme (--glow-0 … --glow-4 in src/index.css) stands: x, y, width, height, strength. */
const PLACES: [number, number, number, number, number, number][] = [
  [1, 0.12, 0.08, 0.36, 0.3, 1], [4, 0.92, 0.12, 0.36, 0.42, 1], [3, 0.16, 0.44, 0.26, 0.2, 1.05], [2, 0.96, 0.52, 0.26, 0.13, 1.1],
  [1, 0.5, 0.66, 0.26, 0.13, 1], [0, 0.22, 0.98, 0.5, 0.26, 1.5], [4, 0.95, 0.92, 0.28, 0.3, 1], [3, 0.62, 0.34, 0.2, 0.13, 0.55],
];
const W = 176, H = 132;

function paint(ctx: CanvasRenderingContext2D, img: ImageData, colours: number[][], t: number) {
  const { sin, exp, sqrt } = Math, d = img.data;
  let k = 0;
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const a = u + 0.15 * sin(v * 4.1 + 0.7 + t) + 0.07 * sin(v * 8.3 - u * 3 + 1.9 - t * 0.7);
      const b = v + 0.13 * sin(u * 3.9 - 0.8 - t * 0.8) + 0.06 * sin(u * 7.7 + v * 4 + t * 0.5);
      let r = 0, g = 0, l = 0, all = 0;
      for (const [c, px, py, w, h, s] of PLACES) {
        const dx = (a - px) / w, dy = (b - py) / h, near = s * exp(-1.7 * (dx * dx + dy * dy)) + 1e-5, q = colours[c];
        r += q[0] * near; g += q[1] * near; l += q[2] * near; all += near;
      }
      d[k++] = sqrt(r / all); d[k++] = sqrt(g / all); d[k++] = sqrt(l / all); d[k++] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * The coloured light behind the files, in the colours of the theme. It is a small drawing made large, so it costs almost nothing:
 * it stands still at rest, and flows slowly while the agent works.
 */
export function Light({ busy }: { busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const time = useRef(0);
  const again = useRef<() => void>(() => {});
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    const look = () => {
      const css = getComputedStyle(document.documentElement);
      const colours = [0, 1, 2, 3, 4].map((i) => (css.getPropertyValue(`--glow-${i}`).trim().match(/[\da-f]{2}/gi) ?? ["0", "0", "0"]).map((h) => parseInt(h, 16) ** 2));
      again.current = () => paint(ctx, img, colours, time.current);
      again.current();
    };
    look();
    const themes = new MutationObserver(look);
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent"] });
    return () => themes.disconnect();
  }, []);
  useEffect(() => {
    if (!busy || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // 15 pictures a second: the computer is for the AI model.
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      time.current += 0.03;
      again.current();
    }, 66);
    return () => window.clearInterval(timer);
  }, [busy]);
  return (
    <>
      <canvas ref={ref} width={W} height={H} className="light-colours absolute inset-0 h-full w-full" aria-hidden="true" />
      <i className="light-grain" aria-hidden="true" />
    </>
  );
}
