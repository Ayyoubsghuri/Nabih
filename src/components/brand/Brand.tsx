import { cn } from "@/src/lib/utils";

/** The logo: the assistant, one flat head that is also a speech bubble, and two eyes. The same drawing as public/logo.svg (scripts/build-logo.mjs), in the colour of the theme. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="72 88 368 368" className={cn("h-5 w-5 shrink-0", className)} aria-hidden="true">
      <path d="M176 104H336Q432 104 432 200V276Q432 372 336 372H252L176 434Q152 452 152 424V370Q80 356 80 276V200Q80 104 176 104Z" fill="var(--mark)" />
      <g className="bot-eyes" fill="#fff">
        <rect x="170" y="190" width="52" height="100" rx="26" />
        <rect x="290" y="190" width="52" height="100" rx="26" />
      </g>
    </svg>
  );
}

/** Something is being done: the assistant looks left and right, and blinks. */
export function OrbSpinner({ className }: { className?: string }) {
  return <BrandMark className={cn("bot-busy h-4 w-4", className)} />;
}
