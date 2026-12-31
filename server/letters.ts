/** Moroccan administrative letters: the official layout around the text, the sender and the recipient given. */
const MONTHS_MA = ["يناير", "فبراير", "مارس", "أبريل", "ماي", "يونيو", "يوليوز", "غشت", "شتنبر", "أكتوبر", "نونبر", "دجنبر"];
export const todayMa = (d = new Date()) => `${d.getDate()} ${MONTHS_MA[d.getMonth()]} ${d.getFullYear()}`;

export interface LetterArgs {
  /** Post of the sender, with the name if it is known. */
  sender: string;
  recipient: string;
  subject: string;
  body: string;
  /** Lines at the top of the letter, under "المملكة المغربية": the organisation, the service. */
  header?: string[] | string;
  reference?: string;
  attachments?: string[] | string;
  date?: string;
  city?: string;
  copy_to?: string[] | string;
}

const list = (v?: string[] | string) => (Array.isArray(v) ? v : String(v ?? "").split(/\n|؛|;/)).map((s) => String(s).trim()).filter(Boolean);

/** Builds the Markdown of an administrative letter. */
export function buildLetter(a: LetterArgs): string {
  const sender = String(a.sender ?? "").trim();
  const recipient = String(a.recipient ?? "").trim();
  const body = String(a.body ?? "")
    .trim()
    .replace(/^(سلام تام بوجود مولانا الإمام[^\n]*\n+)?(?:وبعد(?:\s*[،؛,:]\s*|\s*\n+))?/, "")
    .replace(/\n+(والسلام\.?|وتفضلوا بقبول[^\n]*)\s*$/, "");
  const lines: string[] = [];
  for (const h of ["المملكة المغربية", ...list(a.header).filter((x) => x !== "المملكة المغربية")]) lines.push(`**${h}**`);
  const date = a.date?.trim() || todayMa(), city = a.city?.trim();
  lines.push("", city ? `${city} في ${date}` : `في ${date}`, "");
  lines.push(`**من ${sender}**`);
  lines.push(`**إلى ${recipient}**`, "");
  lines.push(`**الموضوع:** ${String(a.subject ?? "").trim()}`);
  if (a.reference?.trim()) lines.push(`**المرجع:** ${a.reference.trim()}`);
  const att = list(a.attachments);
  if (att.length) lines.push(`**المرفقات:** ${att.join("، ")}`);
  lines.push("", "سلام تام بوجود مولانا الإمام المؤيد بالله،", "وبعد،", "");
  lines.push(body, "");
  lines.push("وتفضلوا بقبول فائق عبارات التقدير والاحترام.", "", "والسلام.", "");
  lines.push(`**${sender}**`);
  const cc = list(a.copy_to);
  if (cc.length) lines.push("", "**نسخة إلى:**", ...cc.map((c) => `- ${c}`));
  return lines.join("\n");
}

export function wordCount(s: string) {
  return s.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
}
