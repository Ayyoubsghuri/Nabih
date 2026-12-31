/** Ends the splash screen written in index.html: the assistant goes away in a blur, and the app is behind it. */
const MIN_MS = 1500;

let gone = () => {};
/** The splash screen is away and the app is seen. */
export const splashGone = new Promise<void>((ok) => (gone = ok));

export function endSplash() {
  const splash = document.getElementById("splash");
  if (!splash) return gone();
  const go = () => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return splash.remove(), gone();
    splash.classList.add("splash-gone");
    window.setTimeout(() => (splash.remove(), gone()), 950);
  };
  window.setTimeout(go, Math.max(0, MIN_MS - performance.now()));
}
