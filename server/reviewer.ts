/**
 * Review phase: after the agent says it is done, the model checks the real results (file contents,
 * tool outputs) against the plan, the facts and the quality standards. If something is wrong the
 * agent gets precise fixes and works again; the user sees the answer only after the review.
 */
import fs from "fs";
import path from "path";
import { CLI, WORK, rel } from "./config.ts";
import { upTo } from "./room.ts";
import { loadFrame, read_document } from "./files.ts";
import type { Plan } from "./planner.ts";

/** What a good job looks like; given to the agent before it works and to the reviewer after. */
export const QUALITY_STANDARDS = `QUALITY STANDARDS (a complete, professional job, not a quick draft)
- What the user asked for comes before everything below: a length, a form, a number of lines or slides, something they do not want.
- Administrative letter (رسالة إدارية / lettre administrative): header (المملكة المغربية / the organisation / the sender's service), place and date (... في ...), "من ... إلى السيد ..." with the exact names and posts, الموضوع / Objet, the official salutation (سلام تام بوجود مولانا الإمام المؤيد بالله، وبعد؛ — or "Monsieur le Directeur,"), 3 to 5 real paragraphs (context, the request and its reasons, what exactly is asked, thanks), the closing formula (وتفضلوا بقبول فائق عبارات التقدير والاحترام — Veuillez agréer, Monsieur le Directeur, l'expression de ma haute considération), signature (name and post). No placeholders like [Your Name] when the name is known; no invented amounts or dates: write around unknown details.
- Report: title, introduction, sections with headings, the data as a table, analysis, conclusion or recommendations. Numbers only from tools.
- Spreadsheet: one clear header row, every expected row, numbers stored as numbers, a total row when a sum makes sense, no empty columns (a column that is empty in the user's own file stays as it is).
- Chart: a title, units, data from tools.
- Final answer: what was done, the key results (numbers), the files created. Never claim something that was not done.`;

export interface ToolLogEntry {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  text: string;
  files: string[];
  /** The tool opened its files again: they are right. */
  proven?: boolean;
}

export interface Review {
  /** Every thing the user asked for, one by one. */
  asked?: Array<{ part: string; done: boolean; note: string }>;
  verdict: "pass" | "fix";
  checks: Array<{ check: string; ok: boolean; note: string }>;
  fixes: string[];
}

export const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    asked: {
      type: "array",
      items: { type: "object", properties: { part: { type: "string" }, note: { type: "string" }, done: { type: "boolean" } }, required: ["part", "note", "done"] },
    },
    verdict: { type: "string", enum: ["pass", "fix"] },
    checks: {
      type: "array",
      items: {
        type: "object",
        properties: { check: { type: "string" }, ok: { type: "boolean" }, note: { type: "string" } },
        required: ["check", "ok", "note"],
      },
    },
    fixes: { type: "array", items: { type: "string" } },
  },
  required: ["asked", "verdict", "checks", "fixes"],
};

const wordCount = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

/** The real content of the files the agent produced, as the reviewer will read it. */
export async function inspectFiles(paths: string[], log: ToolLogEntry[] = [], short = false): Promise<{ text: string; auto: string[] }> {
  const parts: string[] = [];
  const auto: string[] = [];
  // The columns of the user's file: one that is empty there, or in the first lines only, is not a mistake.
  const made = new Set(paths.map((p) => path.resolve(p)));
  const own = new Set<string>();
  for (const f of new Set(log.flatMap((t) => Object.values(t.args).flat()).filter((v): v is string => typeof v === "string" && /\.(xlsx?|xlsm|csv)$/i.test(v)))) try {
    if (!made.has(path.resolve(WORK, f))) loadFrame(f).columns.forEach((c) => own.add(c));
  } catch { /* a name for a new file */ }
  for (const p of [...new Set(paths)].slice(-upTo(5, 30))) {
    const r = rel(p);
    if (!fs.existsSync(p)) {
      auto.push(`${r}: the file does not exist`);
      continue;
    }
    const ext = path.extname(p).toLowerCase();
    // The user's own files, unpacked, made smaller, turned or joined: nothing was written, and a scan has no text to count.
    const from = log.find((t) => t.ok && /^(pdf_tools|zip_files|compress_files|images)$/.test(t.name) && t.files.some((f) => path.resolve(WORK, f) === path.resolve(p)));
    if (from) {
      const said = `${from.name} says: ${from.text.slice(0, 1200)}\n(These are the user's own files, complete. A scanned page is a picture without text: this is normal, not an empty file. Do not judge how long they are.)`;
      if (!parts.includes(said)) parts.push(said);
      continue;
    }
    try {
      if (ext === ".docx" || ext === ".pdf" || ext === ".md" || ext === ".txt") {
        const doc = await read_document({ path: r, max_chars: upTo(5000, 100_000) });
        const words = wordCount(doc.text);
        parts.push(`FILE ${r} (${words} words):\n${doc.text}`);
        if (words < 90 && !CLI && !short) auto.push(`${r} has only ${words} words: too short for a complete document`);
        if (/\[(your|votre|اسم|name|nom)[^\]]*\]|\.\.\.\s*$|xxx/i.test(doc.text)) auto.push(`${r} still contains a placeholder`);
      } else if ([".xlsx", ".xls", ".csv"].includes(ext)) {
        const f = loadFrame(r);
        const empty = f.columns.filter((c) => !own.has(c) && f.rows.every((row) => row[c] === null || row[c] === ""));
        const sample = f.rows.slice(0, upTo(8, 300)).map((row) => f.columns.map((c) => String(row[c] ?? "")).join(" | ")).join("\n");
        parts.push(`FILE ${r}: ${f.rows.length} rows; columns: ${f.columns.join(" | ")}\n${sample}${f.rows.length > upTo(8, 300) ? "\n..." : ""}`);
        if (!f.rows.length) auto.push(`${r} has no data rows`);
        if (empty.length) auto.push(`${r}: no value at all in the column${empty.length > 1 ? "s" : ""} ${empty.join(", ")}: fill or delete, do not add a column`);
        // The other sheets too: "a sheet for each month" is not seen in the first one.
        for (const s of f.sheets.filter((x) => x !== f.sheet).slice(0, upTo(12, 60))) try {
          const o = loadFrame(r, s);
          parts.push(`  sheet "${s}": ${o.rows.length} rows; columns: ${o.columns.join(" | ")}${o.rows[0] ? `\n  first row: ${o.columns.map((c) => String(o.rows[0][c] ?? "")).join(" | ").slice(0, 300)}` : ""}`);
        } catch { /* an empty sheet */ }
        if (f.sheets.length > 1) parts.push(`  (${f.sheets.length} sheets: ${f.sheets.slice(0, 40).join(", ")}; the first lines above are of "${f.sheet}")`);
      } else if (ext === ".pptx") {
        const doc = await read_document({ path: r, max_chars: upTo(6000, 100_000) });
        parts.push(/^ERROR/.test(doc.text) ? `FILE ${r}: a presentation` : `FILE ${r}:\n${doc.text}`);
      } else {
        parts.push(`FILE ${r}: ${(fs.statSync(p).size / 1024).toFixed(1)} KB (${ext.slice(1)})`);
      }
    } catch (err) {
      auto.push(`${r}: cannot be read (${err instanceof Error ? err.message : String(err)})`);
    }
  }
  return { text: parts.join("\n\n"), auto };
}

/** Tools whose result is right as soon as they succeed: their numbers come from Nabih's own data, not from the model. */
const SURE = /^(gis_|make_chart|edit_video|news_video|news_pdf|search_news|open_|browser_|youtube|weather|current_|drive_|split_excel|acronym|evaluate_|find_files|file_outline|search_files|read_|list_|extract_tables|convert_file|filter_excel|group_stats|describe_excel|memory)/;

/** Nothing the model could have written badly: its own quick check is enough, no second reading by the model. */
export function sureResult(log: ToolLogEntry[]): boolean {
  const last = log[log.length - 1];
  return Boolean(last?.ok && log.length <= 6 && log.every((t) => SURE.test(t.name) && !t.args.values));
}

/** Every tool checked its own work, the last word is a success, and nothing is left that only a reader could see. */
export function allProven(log: ToolLogEntry[]): boolean {
  const last = log[log.length - 1];
  return Boolean(last?.ok && log.some((t) => t.proven) && log.every((t, i) => t.proven || (SURE.test(t.name) && t.ok) || log.slice(i + 1).some((n) => n.proven && (!t.ok || t.files.some((f) => n.files.includes(f))))));
}

/** The last complete JSON object with this key written in a text. */
export function jsonIn(text: string, key: string): string | null {
  for (let a = text.lastIndexOf("{"); a >= 0; a = a ? text.lastIndexOf("{", a - 1) : -1) {
    let depth = 0, quoted = false;
    for (let i = a; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === "\\") i++; else if (c === '"') quoted = false; continue; }
      if (c === '"') quoted = true;
      else if (c === "{") depth++;
      else if (c === "}" && !--depth) {
        const s = text.slice(a, i + 1);
        try { if (key in JSON.parse(s)) return s; } catch { /* not this one */ }
        break;
      }
    }
  }
  return null;
}

export function reviewerSystem(): string {
  return `You are the REVIEWER of Nabih, an AI agent. The agent says it has finished a task.
Check the work strictly and honestly against what the user asked. Judge the REAL results below (file contents, tool outputs), not the agent's claims.

First go through the request and list in "asked" EVERY thing the user asked for, one by one, small details too (each action, each number, language, order, color, name, what they do not want). For each one: where you see it done in the results (note), then done true or false. Not done, or done in another way than asked: false. Something you cannot see from here (a color, a style, a sound) that a tool reports as done: true. Something that cannot be done and that the answer says plainly: true.

Check:
1. Goal: the user's intent is fully done, every constraint respected (format, language, sender and recipient, file type).
2. Facts: names, posts and numbers match the tool results, the user's files and the verified facts. Nothing invented (no made-up amounts, dates or people). Facts taken from the user's files are correct: the answer must not call the user's documents fake, forged or unverified.
3. Quality: the result meets the standards below; it is complete and professional, not a short draft.
4. Answer: in the user's language, states what was done and does not claim anything that was not done.
5. Files: the expected files exist and contain the right content.

Be fair: a needless correction is as bad as a missed mistake.
- The tool results are the truth. They are often shown only in part ("[cut here]"): something you do not see there is NOT an error and NOT invented. Say "invented" only when it contradicts what you see.
- A sum, share, rank or comparison worked out from the tool's numbers is right, not invented.
- Wording, style, order, or something you would only prefer is not a problem: pass.

verdict "pass" when the user has what was asked. "fix" only for a real mistake the user would complain about, with precise fixes the agent can do with its tools (e.g. "rewrite lettre.docx with write_report: add the subject line, the salutation and two paragraphs explaining the reasons"). Do not ask for things the user did not want. Output one JSON object only:
{"asked": [{"part": "...", "note": "...", "done": true}], "verdict": "pass | fix", "checks": [{"check": "...", "ok": true, "note": "..."}], "fixes": ["..."]}

${QUALITY_STANDARDS}`;
}

export function reviewRequest(o: { question: string; plan: Plan | null; facts: string[]; log: ToolLogEntry[]; answer: string; files: string; auto: string[]; parts?: string[] }): string {
  const plan = o.plan
    ? `PLAN\nintent: ${o.plan.intent}\nconstraints: ${o.plan.constraints.join("; ") || "-"}\nstop condition: ${o.plan.stop_condition || "-"}\n\n`
    : "";
  const tools = o.log.length
    ? o.log.map((t, i) => `${i + 1}. ${t.name} ${JSON.stringify(t.args).slice(0, upTo(300, 20_000))} -> ${t.ok ? "ok" : "FAILED"}: ${t.text.length > upTo(3000, 60_000) ? `${t.text.slice(0, upTo(3000, 60_000))} [cut here]` : t.text}`).join("\n")
    : "(no tool was used)";
  return (
    `USER REQUEST\n${o.question}\n\n${o.parts?.length ? `ITS PARTS, IN THE USER'S WORDS (check each one)\n${o.parts.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n\n` : ""}${plan}` +
    (o.facts.length ? `VERIFIED FACTS\n${o.facts.join("\n")}\n\n` : "") +
    `TOOLS USED\n${tools}\n\n` +
    (o.files ? `FILES PRODUCED (real content)\n${o.files}\n\n` : "") +
    (o.auto.length ? `AUTOMATIC CHECKS (problems found)\n- ${o.auto.join("\n- ")}\n\n` : "") +
    `AGENT'S FINAL ANSWER\n${o.answer || "(empty)"}\n\nWrite the JSON review.`
  );
}

export function parseReview(raw: string): Review | null {
  const t = raw.trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(t.slice(a, b + 1));
    const checks = (Array.isArray(o.checks) ? o.checks : []).map((c: any) => ({
      check: String(c?.check ?? "").trim(),
      ok: c?.ok === true || c?.ok === "true",
      note: String(c?.note ?? "").trim(),
    }));
    const fixes = (Array.isArray(o.fixes) ? o.fixes : []).map((f: unknown) => String(f ?? "").trim()).filter(Boolean);
    const asked = (Array.isArray(o.asked) ? o.asked : []).map((a: any) => ({ part: String(a?.part ?? "").trim(), done: !(a?.done === false || a?.done === "false"), note: String(a?.note ?? "").trim() })).filter((a: { part: string }) => a.part);
    // What was asked for and is not there comes first.
    fixes.unshift(...asked.filter((a: { done: boolean }) => !a.done).map((a: { part: string; note: string }) => `asked for and not done: ${a.part}${a.note ? ` (${a.note})` : ""}`));
    let verdict: Review["verdict"] = asked.some((a: { done: boolean }) => !a.done) ? "fix" : String(o.verdict).toLowerCase() === "fix" ? "fix" : "pass";
    // A failed check or a listed fix means the work is not done, whatever the verdict says.
    if (fixes.length && (checks.some((c: { ok: boolean }) => !c.ok) || verdict === "fix")) verdict = "fix";
    if (verdict === "fix" && !fixes.length) {
      const failed = checks.filter((c: { ok: boolean }) => !c.ok).map((c: { check: string; note: string }) => `${c.check}: ${c.note}`);
      if (!failed.length) verdict = "pass";
      else fixes.push(...failed);
    }
    return { asked, verdict, checks, fixes };
  } catch {
    return null;
  }
}

export function reviewForDisplay(r: Review, auto: string[]): string {
  const lines = [...(r.asked ?? []).map((a) => ({ check: a.part, ok: a.done, note: a.note })), ...r.checks].map((c) => `  ${c.ok ? "✓" : "✗"} ${c.check}${c.note ? ` — ${c.note}` : ""}`);
  return (
    (auto.length ? `automatic checks:\n${auto.map((a) => `  ✗ ${a}`).join("\n")}\n` : "") +
    (CLI ? "" : `{\n  "verdict": ${JSON.stringify(r.verdict)},\n  "checks": [\n${r.checks.map((c) => `    ${JSON.stringify(c)}`).join(",\n")}\n  ],\n  "fixes": ${JSON.stringify(r.fixes)}\n}`) +
    (lines.length ? `\n\n${lines.join("\n")}` : "")
  );
}

/** Message that sends the agent back to work. */
export function fixMessage(r: Review): string {
  return (
    `(Review: the work is not finished yet. Fix these problems with your tools:\n- ${r.fixes.join("\n- ")}\n` +
    `If a file you made must change, write it again under its own name; never write over the user's own files. Keep what is already right. If one of them cannot be done, say so plainly in the answer. Then give the final answer. This is an automatic check, not a message of the user.)`
  );
}

/** Paths (absolute) of the files listed in a tool log. */
export const producedFiles = (log: ToolLogEntry[]) => log.flatMap((t) => t.files.map((f) => path.join(WORK, f)));
