import { motion } from "framer-motion";
import { cn } from "@/src/lib/utils";

/** The highlight behind the active button of a group: it flows to the next one like a drop. */
export function LiquidPill({ id, className }: { id: string; className?: string }) {
  return (
    <motion.span
      layoutId={id}
      className={cn("absolute inset-0 -z-10 bg-surface-muted", className)}
      style={{ borderRadius: 999 }}
      transition={{ type: "spring", stiffness: 260, damping: 19, mass: 0.9 }}
    />
  );
}
