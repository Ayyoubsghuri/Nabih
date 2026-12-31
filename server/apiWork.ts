/** What Nabih says to Claude, ChatGPT and Grok while they work: little, and only what they cannot know. */
import path from "path";
import { WORK, rel } from "./config.ts";
import { walkFolder } from "./folder.ts";

/** What is in the folder, at the start of a conversation: the files nearest to the top first. */
export function folderList(): string {
  const all = walkFolder(WORK, 3000).map(rel);
  if (!all.length) return "This folder has no files yet.";
  const depth = (p: string) => p.split(/[\\/]/).length;
  const shown = [...all].sort((a, b) => depth(a) - depth(b) || path.dirname(a).localeCompare(path.dirname(b)) || a.localeCompare(b)).slice(0, 120);
  return `Files of this folder: ${shown.join(", ")}${all.length > shown.length ? `, and ${all.length - shown.length} more deeper in it (folder_overview, find_files)` : ""}.`;
}

const LEAVE = /\b(would you like|do you want|shall i|should i|may i|can i (go ahead|proceed|start)|let me know (if|which|whether|what|how)|if you('d| would)? (like|want|prefer)|(ready|happy) to (start|proceed|go ahead)|voulez-vous|souhaitez-vous|veux-tu|dois-je|puis-je|dites-moi (si|quel)|si vous (le )?(voulez|souhaitez))\b|هل (تريد|ترغب|تود|أبدأ|أواصل)|أخبرني (إذا|إن)|واش (بغيتي|نبدا|نكمل)/i;
const OFFER = /\b(would you like me|do you want me|shall i|should i|may i (go|proceed|start)|can i (go ahead|proceed|start)|voulez-vous que je|souhaitez-vous que je|veux-tu que je|dois-je)\b|هل (تريد|ترغب|تود) (أن|في أن|مني)|هل (أبدأ|أواصل)|واش (نبدا|نكمل|بغيتيني)/i;
/** The answer ends by asking whether to do the work. `later`: the work was asked for in an earlier message, only a clear offer counts. */
export const asksLeave = (answer: string, later = false) => (later ? OFFER : LEAVE).test(answer.trim().slice(-450));

/** Before the user sees it: the model looks at what it made with fresh eyes. */
export function checkMessage(request: string, files: string[], problems: string[]): string {
  const deck = files.some((f) => /\.pptx$/i.test(f)), page = files.some((f) => /\.(docx|pdf|html?)$/i.test(f));
  return `(Automatic check of Nabih before the user sees anything. This is not a message of the user.
Their request, word for word: « ${request.slice(0, 4000)} »
Made: ${files.slice(-20).join(", ")}${problems.length ? `\nProblems found by Nabih:\n${problems.slice(0, 10).map((p) => `- ${p}`).join("\n")}` : ""}
Judge it as a demanding person who has to use it tomorrow:
- Is everything they asked for there, from their own material, with its real names and figures?${deck ? "\n- Look again at the slides (look_at_image on the file): words cut or too small to read, empty halves, the same page again and again, a title that says nothing, a slide of plain lines where a chart, a drawing or large figures would show it." : page ? "\n- Look at its pages (look_at_image on the file): tables cut, empty pages, titles without text under them, a placeholder left." : ""}
- What would make it clearly better? Do that now, in the same file.
If it is already right, change nothing. Then write the answer for the user, who has not seen the one above: what is made and where, what it shows, what you had to assume. A few lines.)`;
}
