/** Chart colours in fixed order, built around the app's orange (checked for colour-blind readers, light and dark). */
export const PALETTE = ["#e8501f", "#00929a", "#c98a12", "#5b6bb5", "#4f9a3c", "#b0406a"];
export const OTHER = "#a8998a";

/** Colours of charts made before the new look, in the order they were given. */
const OLD = ["#38BDF8", "#A78BFA", "#34D399", "#FB923C", "#F472B6", "#FACC15"];

export function seriesColor(color: string | undefined, index: number): string {
  if (!color) return index < PALETTE.length ? PALETTE[index] : OTHER;
  const old = OLD.indexOf(color.toUpperCase());
  return old >= 0 ? PALETTE[old] : color;
}
