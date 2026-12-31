/**
 * Planning phase: before acting, the model writes a JSON plan (intent, constraints, missing info,
 * decision, steps, stop condition). The plan is shown in the thinking panel, checked against the
 * real tool list, and then executed by the agent loop (or turned into a question / an abstention).
 */
import { CLI } from "./config.ts";
import { upTo } from "./room.ts";
import { TOOL_DECLARATIONS } from "./tools.ts";
import { detectLanguage } from "./answerFilter.ts";

export type Decision = "execute" | "clarify" | "abstain";

export interface PlanStep {
  step: number;
  action: string;
  why: string;
  args: Record<string, unknown>;
}

export interface Plan {
  intent: string;
  constraints: string[];
  missing_info: string[];
  decision: Decision;
  plan: PlanStep[];
  stop_condition: string;
  /** Message to the user for clarify / abstain (in the user's language). */
  reply?: string;
}

/** JSON schema passed to Ollama (structured output). */
export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    intent: { type: "string" },
    constraints: { type: "array", items: { type: "string" } },
    missing_info: { type: "array", items: { type: "string" } },
    decision: { type: "string", enum: ["execute", "clarify", "abstain"] },
    plan: {
      type: "array",
      items: {
        type: "object",
        properties: { step: { type: "integer" }, action: { type: "string" }, why: { type: "string" }, args: { type: "object" } },
        required: ["step", "action", "why", "args"],
      },
    },
    stop_condition: { type: "string" },
    reply: { type: "string" },
  },
  required: ["intent", "constraints", "missing_info", "decision", "plan", "stop_condition"],
};

const INTERNAL = new Set(["answer", "internal_step", "reply", "respond", "final_answer", "summarize", "check"]);
const toolNames = () => new Set(TOOL_DECLARATIONS.map((t) => t.function.name));

function toolCatalog(off: Set<string>): string {
  return TOOL_DECLARATIONS.filter((t) => !off.has(t.function.name)).map((t) => {
    const f = t.function;
    const req = new Set(f.parameters.required ?? []);
    const params = Object.keys(f.parameters.properties ?? {}).map((p) => (req.has(p) ? `${p}*` : p));
    const desc = f.name === "run_code" ? "Run JavaScript on files and data for any task the other tools cannot do." : f.description.split(/(?<=\.)\s/)[0];
    return `- ${f.name}(${params.join(", ")}): ${desc.slice(0, upTo(170, 2000))}`;
  }).join("\n");
}

const LANGUAGES = { ar: "Arabic (Darija if the user writes Darija)", fr: "French", en: "English" };
export function plannerSystem(files: string[], off: Set<string> = new Set(), tables: string[] = [], lang: "ar" | "fr" | "en" | null = null): string {
  return `You are the PLANNER of Nabih, an AI agent that works with tools on the user's files and on the web.
You do not answer the user. You decide what the user wants and write the plan that the agent will then execute. Output a single JSON object only.

RULES
1. Understand the goal first, from the latest request AND the conversation (e.g. "add it docx" after a letter = put that letter in a Word file).
2. Never invent facts, file paths or tool arguments. In "args" put only values the user gave or that are certain; a file name you choose for a NEW file is fine. Leave other values out: the agent fills them from earlier steps.
3. The smallest plan that does the job. No extra steps. Every action is a tool from the list below, or "answer" (the final step that writes the reply).
4. Facts (names, posts, figures, dates) come from the user's files or from tools, never from memory. The content of the user's files is taken as it is (never treat them as forged or unverified).
5. Use sensible defaults instead of asking: the whole file, Arabic for Arabic requests, file names you choose. "Make / قاد / دير / صاوب a PDF, Word or Excel with …" asks for a NEW file: never ask the user for that file. A voice note can hold a word heard wrong (« قال لي ملف » = « قاد لي ملف », make me a file): take the meaning that makes sense.
6. decision:
   - "execute": the tools can do it. Plain questions or writing tasks that need no tool are "execute" with one "answer" step.
   - "clarify": a fact the task cannot be done without is missing (e.g. the user refers to a file that is not attached, or a person or place that is not named). "plan" is [], "missing_info" lists what is missing, "reply" asks the questions. Something a tool can read in the files (the names of the columns, the sheets, what the file holds) is NEVER missing: plan a step that reads it, or use the names listed below.
   - "abstain": no tool and no data can do it. "plan" is [], "reply" explains why.
7. "reply": only for clarify or abstain, short, in ${lang ? LANGUAGES[lang] : "the user's language"}. Empty for execute.
8. "stop_condition": the exact condition that means the task is finished (e.g. "the Word file exists and is shown").
9. Darija in Latin letters (dir liya, chno, bghit) is normal: take the closest meaning, do not deliberate.
10. A map in a VIDEO = create_video (its scene type "map" draws and animates it: places, route, countries, data). There is no tool that draws a map as a picture. A place to see = live_info (place), or browser_open on a map site. Map data of the user = rule 13.
11. The web, by what the user wants: an answer to find = web_search (it searches AND reads the first pages); something to find inside one site = search_site (one step: it goes through the site by itself); pages whose address is known = web_read (several in one step); a site to use or show (click, fill, log in, play, scroll) = browser_open then ONE step browser_do (it holds all the actions, and is repeated as needed); rows for an Excel file (prices, offers, tables, comments, details of a page, contacts) = web_scrape; anything on YouTube (search, play, details, comments, transcript, also to Excel) = ONE step youtube; weather, exchange rate, prayer times, a place, an encyclopedia article = live_info; files = web_download; the page as PDF or picture = browser_save. When the request needs a fact that the files do not have, plan a web_search step. News = search_news (press of Morocco), read_news for a whole article, news_pdf for the newspaper, news_video for a video of the news (ONE step: each finds the news and removes the duplicates itself): not the web tools. A video = create_video (its charts and numbers come from data tools); change it = edit_video. Key figures with charts on one page = create_dashboard.
12. "Split into sheets / tabs / each group in its sheet" = ONE step split_excel with into = "sheets" (one Excel with many sheets); "one file per …" = into = "files".
13. Map data of the user (coordinates, GeoJSON, KML, Shapefile, a saved GIS layer): keep a file = gis_import; questions = gis_query; changes = gis_edit; list, export, restore = gis_layers.
14. A video file of the user to cut, join, compress, convert, subtitle = ffmpeg (never create_video, which makes a new one). The same steps on many pages of a website = automate_browser.
15. Decide quickly: write the plan after a short reflection; never repeat the same reasoning.

JSON SCHEMA
{"intent": "one clear sentence", "constraints": ["..."], "missing_info": [], "decision": "execute | clarify | abstain",
 "plan": [{"step": 1, "action": "tool_name or answer", "why": "brief reason", "args": {}}], "stop_condition": "...", "reply": ""}

TOOLS (* = required argument)
${toolCatalog(off)}

FILES IN THE WORK FOLDER
${files.length ? files.slice(0, upTo(60, 2000)).join("\n") : "(none)"}${tables.length ? `\n\nCOLUMNS OF THE TABLES (exact names, to use in "args")\n${tables.join("\n")}` : ""}`;
}

/** The request the planner sees: recent conversation + the latest message. */
export function plannerRequest(history: Array<{ role: string; content: string }>, latest: string): string {
  const past = history
    .slice(-upTo(7, 1e6), -1)
    .map((m) => `${m.role === "user" ? "User" : "Nabih"}: ${m.content.length > upTo(700) ? m.content.slice(0, upTo(700)) + " …" : m.content}`)
    .join("\n\n");
  return `${past ? `CONVERSATION SO FAR\n${past}\n\n` : ""}LATEST REQUEST\n${latest}\n\nWrite the JSON plan.`;
}

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : []);

/** Planned arguments a tool does not have (invented parameters or choices) only lead the model astray: they are left out. */
function realArgs(action: string, args: Record<string, unknown>): Record<string, unknown> {
  const props = TOOL_DECLARATIONS.find((t) => t.function.name === action)?.function.parameters.properties as Record<string, { enum?: string[] }> | undefined;
  if (!props) return args;
  return Object.fromEntries(Object.entries(args).filter(([k, v]) => props[k] && !(props[k].enum && typeof v === "string" && !props[k].enum!.includes(v))));
}

/** Parse and check the planner output; null if it is not a usable plan. */
export function parsePlan(raw: string, off: Set<string> = new Set()): { plan: Plan; dropped: string[] } | null {
  const text = raw.trim().replace(/^```(?:json)?\s*|```$/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const names = toolNames();
  const dropped: string[] = [];
  const steps: PlanStep[] = [];
  for (const s of Array.isArray(o.plan) ? o.plan : []) {
    const action = String((s as any)?.action ?? "").trim();
    if (!action) continue;
    const known = (names.has(action) && !off.has(action)) || INTERNAL.has(action.toLowerCase());
    if (!known) {
      dropped.push(action);
      continue;
    }
    const args = (s as any)?.args;
    steps.push({
      step: steps.length + 1,
      action: INTERNAL.has(action.toLowerCase()) ? "answer" : action,
      why: String((s as any)?.why ?? "").trim(),
      args: args && typeof args === "object" && !Array.isArray(args) ? realArgs(action, args) : {},
    });
  }
  const missing = arr(o.missing_info);
  let decision = String(o.decision ?? "execute").toLowerCase() as Decision;
  if (!["execute", "clarify", "abstain"].includes(decision)) decision = "execute";
  // A question with nothing missing is not a question.
  if (decision === "clarify" && !missing.length) decision = "execute";
  const plan: Plan = {
    intent: String(o.intent ?? "").trim(),
    constraints: arr(o.constraints),
    missing_info: missing,
    decision,
    plan: decision === "execute" ? steps : [],
    stop_condition: String(o.stop_condition ?? "").trim(),
    reply: String(o.reply ?? "").trim() || undefined,
  };
  if (!plan.intent && !plan.plan.length && decision === "execute") return null;
  return { plan, dropped };
}

/** The plan as shown in the thinking panel: the JSON schema, one line per step. */
export function planForDisplay(p: Plan, dropped: string[]): string {
  if (CLI) return [p.intent, ...p.plan.map((s) => `${s.step}. ${s.action}${s.why ? `: ${s.why}` : ""}`)].join("\n");
  const j = (v: unknown) => JSON.stringify(v);
  const steps = p.plan.length ? `[\n${p.plan.map((s) => `    ${j(s)}`).join(",\n")}\n  ]` : "[]";
  let out =
    `{\n  "intent": ${j(p.intent)},\n  "constraints": ${j(p.constraints)},\n  "missing_info": ${j(p.missing_info)},\n` +
    `  "decision": ${j(p.decision)},\n  "plan": ${steps},\n  "stop_condition": ${j(p.stop_condition)}\n}`;
  if (dropped.length) out += `\n\n(removed steps with unknown tools: ${dropped.join(", ")})`;
  return out;
}

export const toolSteps = (p: Plan) => p.plan.filter((s) => s.action !== "answer");

/** Instruction added to the user's message so the agent executes the plan. */
export function planHint(p: Plan): string {
  const lines = p.plan.map((s) => {
    const args = Object.keys(s.args).length ? ` ${JSON.stringify(s.args)}` : "";
    return `${s.step}. ${s.action === "answer" ? "answer the user" : s.action}${args}${s.why ? ` — ${s.why}` : ""}`;
  });
  return (
    `(Plan to execute — intent: ${p.intent}\n${lines.join("\n")}\n` +
    (p.constraints.length ? `Constraints: ${p.constraints.join("; ")}\n` : "") +
    `Do these steps with your tools, in order, and nothing more. Do each step completely and carefully (see the quality standards); the result is reviewed before the user sees it. Fill missing arguments from the results of earlier steps. ` +
    `If a tool fails, fix the arguments once. Finished when: ${p.stop_condition || "the request is done"}.)`
  );
}

/** Message for clarify / abstain when the planner gave no reply text. */
export function decisionReply(p: Plan, lang: "ar" | "fr" | "en" | null): string {
  if (p.reply && (!lang || !p.missing_info.length || (detectLanguage(p.reply) ?? lang) === lang)) return p.reply;
  // What is missing, only in the language of the user; else a plain question.
  const mine = p.missing_info.filter((m) => !lang || (detectLanguage(m) ?? lang) === lang);
  if (p.decision === "clarify" && !mine.length && lang) {
    const file = /\b(files?|pdf|document|fichier|excel|word|attach\w*)\b|ملف|وثيقة/i.test(p.missing_info.join(" "));
    if (lang === "ar") return file ? "أي ملف تقصد؟ أرفقه بزر + أو اكتب اسمه. وإذا أردت أن أنشئ ملفا جديدا، قل لي ماذا أكتب فيه." : "لم أفهم الطلب جيدا. ماذا تريد بالضبط؟";
    if (lang === "fr") return file ? "De quel fichier parlez-vous ? Joignez-le avec + ou écrivez son nom. Si vous voulez un nouveau fichier, dites-moi ce qu'il doit contenir." : "Je n'ai pas bien compris. Que voulez-vous exactement ?";
    return file ? "Which file do you mean? Attach it with + or write its name. If you want a new file, tell me what to put in it." : "I did not understand well. What do you want exactly?";
  }
  const list = mine.map((m) => `- ${m}`).join("\n");
  if (p.decision === "clarify") {
    if (lang === "en") return `To do this I need:\n${list}`;
    if (lang === "fr") return `Pour le faire, il me manque :\n${list}`;
    return `لإنجاز هذا أحتاج إلى:\n${list}`;
  }
  if (lang === "en") return `I cannot do this with my tools and data.${list ? `\n${list}` : ""}`;
  if (lang === "fr") return `Je ne peux pas le faire avec mes outils et mes données.${list ? `\n${list}` : ""}`;
  return `لا أستطيع إنجاز هذا بأدواتي ومعطياتي.${list ? `\n${list}` : ""}`;
}
