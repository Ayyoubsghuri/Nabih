import { cn } from "@/src/lib/utils";

/** Words that come one after the other, out of a blur. When only figures change (a percentage, a page), they change in place: the sentence does not come again. */
export function Words({ text, className, delay = 0, step = 0.055 }: { text: string; className?: string; delay?: number; step?: number }) {
  return (
    <span key={text.replace(/\d+/g, "0")} className={cn("tabular-nums", className)} dir="auto">
      {text.split(/([ \t\r\n]+)/).map((w, i) =>
        /^[ \t\r\n]+$/.test(w) ? " " : (
          <span key={i} className={cn("word-in inline-block")} style={{ animationDelay: `${delay + (i / 2) * step}s` }}>
            {w}
          </span>
        )
      )}
    </span>
  );
}
