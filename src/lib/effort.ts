import type { Effort } from "@/src/types/chat";

/** How much work goes into a request. How long the model thinks is another choice. */
export const EFFORTS: Array<{ value: Effort; label: string; description: string }> = [
  { value: "low", label: "Low", description: "A quick draft: no plan, no check" },
  { value: "medium", label: "Medium", description: "Planned, made, then checked" },
  { value: "max", label: "Max", description: "Each page, slide or scene is planned, written and checked one by one. Much slower, much better documents" },
];
