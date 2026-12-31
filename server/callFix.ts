/**
 * The calls of a small model that no tool can take: broken JSON, a parameter that must be there and is not, a word that
 * is not one of the choices. The first time the tool itself says what is wrong; the second time the model fills in a
 * strict form of that tool, where a wrong shape cannot be written.
 */
import { spelling } from "./tools.ts";

const none = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
/** What is wrong with the shape of a call; "" when nothing is. */
export function wrongShape(params: any, args: unknown): string {
  if (typeof args === "string") {
    if (!args.trim()) args = {};
    else try { args = JSON.parse(args); } catch { return "its parameters are not JSON"; }
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) return "its parameters are not an object";
  const props = params?.properties ?? {}, a = spelling(params, args as Record<string, unknown>);
  const lost = (params?.required ?? []).filter((k: string) => none(a[k]));
  if (lost.length) return `${lost.join(", ")} missing`;
  for (const [k, v] of Object.entries(a)) {
    const p = props[k];
    if (!p || none(v)) continue;
    if (Array.isArray(p.enum) && typeof v === "string" && !p.enum.some((e: unknown) => String(e).toLowerCase() === v.trim().toLowerCase())) return `${k} is one of: ${p.enum.join(", ")}`;
  }
  return "";
}
/** Ollama and llama.cpp answer so when the model wrote a call they cannot read: the whole answer would be lost. */
export const brokenCall = (e: unknown) => /error parsing tool call|failed to parse (?:tool|input|function)|invalid character .{0,80}(?:looking for|in string|after)|tool.?call.{0,40}(?:invalid|malformed|unexpected)/i.test(String((e as Error)?.message ?? e));
