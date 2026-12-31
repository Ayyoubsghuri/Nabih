import { useEffect, useRef } from "react";

/** What is inside comes out of a blur each time `play` changes. */
export function useBlurIn<T extends HTMLElement>(play: string | number) {
  const ref = useRef<T>(null);
  const first = useRef(play);
  useEffect(() => {
    if (first.current === play) return;
    first.current = play;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ref.current?.animate([{ filter: "blur(16px)", opacity: 0, transform: "scale(0.985)" }, { filter: "blur(0)", opacity: 1, transform: "none" }], { duration: 460, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
  }, [play]);
  return ref;
}
