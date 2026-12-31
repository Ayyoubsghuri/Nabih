import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Keep a scrolling box on its last line while its content grows.
 * Scrolling up stops the following; coming back to the bottom (or calling follow()) resumes it.
 */
export function useStickToBottom() {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);

  const follow = useCallback(() => {
    stick.current = true;
    if (box) box.scrollTop = box.scrollHeight;
  }, [box]);

  useEffect(() => {
    if (!box || !content) return;
    stick.current = true;
    lastTop.current = 0;
    const toEnd = () => {
      if (stick.current) box.scrollTop = box.scrollHeight;
    };
    const onScroll = () => {
      const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
      if (atEnd) stick.current = true;
      else if (box.scrollTop < lastTop.current - 2) stick.current = false; // the user went up
      lastTop.current = box.scrollTop;
    };
    // Going up by wheel counts at once, even while new text keeps arriving.
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0 && box.scrollHeight > box.clientHeight) stick.current = false;
    };
    const ro = new ResizeObserver(toEnd);
    ro.observe(content);
    ro.observe(box);
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("wheel", onWheel, { passive: true });
    toEnd();
    return () => {
      ro.disconnect();
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("wheel", onWheel);
    };
  }, [box, content]);

  return { boxRef: setBox, contentRef: setContent, follow };
}
