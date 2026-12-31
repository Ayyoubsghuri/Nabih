import { cn } from "@/src/lib/utils";

/** A small label, stuck a little askew. `two`: the second colour of the theme. */
export function Sticker({ children, two, className }: { children: React.ReactNode; two?: boolean; className?: string }) {
  return <span className={cn("sticker", two && "sticker-two", className)}>{children}</span>;
}
