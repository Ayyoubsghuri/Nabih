/**
 * The fine-tuned model sometimes narrates its instructions, e.g.
 * "السؤال عن الميزانية. أجيب عنه مباشرة دون أن أذكر أي شركة أو نموذج ذكائي."
 * Sentences matching META are removed from the streamed answer.
 */
const META = new RegExp(
  [
    // Arabic
    "^(ال)?سؤال (المستخدم )?(عن|حول|يتعلق)",
    "^المستخدم (يسأل|يريد|سأل)",
    "أجيب(ه|ها)? ?(عنه|عليه|عنها|عليها)? ?مباشرة",
    "دون (أن )?(أذكر|ذكر|الإشارة)",
    "لا (أذكر|يجب أن أذكر) (أي )?(شركة|نموذج|OpenAI|GPT)",
    "(حسب|وفق|بناء على) (التعليمات|تعليماتي)",
    "^(أذكر|اذكر) الاسم الكامل من الجدول",
    "ولا (أنسب|انسب) له أي منصب",
    "^لا (أذكر|اذكر) أي (شركة|نموذج)",
    // French
    "^la question (porte|concerne)",
    "^l'utilisateur (demande|veut)",
    "sans (mentionner|citer) (aucune|la|le|d')",
    "je (vais )?r[ée]ponds? directement",
    // English
    "^the (user|question) (is )?(ask|about|wants)",
    "without mentioning",
    "i (will|'ll|should) answer (directly|in)",
    "according to (my|the) (instructions|rules)",
  ].join("|"),
  "i"
);

const SENTENCE_END = /[.!?؟\n]/;

const dedupeKey = (s: string) => s.replace(/[\s.!?؟،,:;*_#>-]+/g, " ").trim().toLowerCase();

/**
 * Streams the answer sentence by sentence and drops meta-commentary about the instructions
 * (anywhere in the answer) and sentences that repeat an earlier one word for word.
 * Markdown tables, headings and short fragments always pass.
 */
export class LeadFilter {
  private buffer = "";
  private seen = new Set<string>();
  private dropped = 0;
  private started = false;

  /** Feed a streamed chunk; returns the text that can be shown now. */
  push(chunk: string): string {
    return this.trimStart(this.next(chunk));
  }

  /** No leading blank space left behind by a dropped first sentence. */
  private trimStart(out: string): string {
    if (this.started) return out;
    out = out.replace(/^\s+/, "");
    if (out) this.started = true;
    return out;
  }

  private next(chunk: string): string {
    this.buffer += chunk;
    let out = "";
    while (true) {
      const m = SENTENCE_END.exec(this.buffer);
      if (!m) {
        // A very long run without punctuation (e.g. a code block line): let it through.
        if (this.buffer.length > 400) {
          out += this.buffer;
          this.buffer = "";
        }
        return out;
      }
      const piece = this.buffer.slice(0, m.index + 1);
      this.buffer = this.buffer.slice(m.index + 1);
      out += this.keep(piece) ? piece : piece.match(/\n$/) ? "\n" : "";
    }
  }

  /** End of the answer: returns whatever is still held back. */
  flush(): string {
    const rest = this.buffer;
    this.buffer = "";
    return rest.trim() && this.keep(rest) ? this.trimStart(rest) : "";
  }

  /** `tools` = their names, when the answer must not teach them to the user (`browser_do` with {"do":"pause"}). */
  constructor(private tools?: Set<string>) {}

  private keep(piece: string): boolean {
    const sentence = piece.trim();
    if (this.tools && (/^(you|i) can use (these |the |my |some )?tools?\b/i.test(sentence) || [...sentence.matchAll(/`?\b([a-z]+(?:_[a-z]+)+)\b`?\s*(?::|with|using|avec|مع|ب)?\s*`\{\s*"/g)].some((m) => this.tools!.has(m[1])))) return false;
    if (!sentence || sentence.length >= 300 || /^[|#`]/.test(sentence)) return true;
    if (this.dropped < 6 && META.test(sentence.replace(/^[-*\d.)\s]+/, ""))) {
      this.dropped++;
      return false;
    }
    const key = dedupeKey(sentence);
    if (key.length > 25) {
      if (this.seen.has(key)) return false;
      this.seen.add(key);
    }
    return true;
  }
}

/** Language of the user's message, used to tell the model which language to answer in. */
export function detectLanguage(text: string): "ar" | "fr" | "en" | null {
  const t = text.replace(/\[[^\]]*\]/g, " ").trim(); // ignore attachment notes
  if (!t) return null;
  const arabic = (t.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latin = (t.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
  if (arabic >= latin) return arabic ? "ar" : null;
  // Darija full of French or English words is still Darija ("صيفط ليا le document ف WhatsApp").
  const words = t.split(/\s+/).filter((w) => /[\p{L}]/u.test(w));
  const ar = words.filter((w) => /[\u0600-\u06FF]/.test(w)).length;
  if (ar >= 3 && (ar >= words.length * 0.4 || /^[\u0600-\u06FF]/.test(words[0]))) return "ar";
  const lower = ` ${t.toLowerCase()} `;
  const fr = (lower.match(/[éèêàçùôî]|\b(le|la|les|des|du|de|est|une|un|quel|quelle|quels|combien|pourquoi|comment|qui|où|et|pour|avec|sur|dans|commune|fais|donne|moi)\b/g) ?? []).length;
  const en = (lower.match(/\b(the|is|are|what|who|which|how|many|much|why|where|of|and|for|with|in|on|give|me|show|make|please|province)\b/g) ?? []).length;
  return fr > en ? "fr" : "en";
}

export const LANGUAGE_RULE: Record<"ar" | "fr" | "en", string> = {
  ar: "رسالة المستخدم الأخيرة بالعربية أو الدارجة: أجب بنفس اللغة (بالدارجة إذا كتب بالدارجة).",
  fr: "Le dernier message de l'utilisateur est en français : réponds entièrement en français (noms propres arabes autorisés).",
  en: "The user's last message is in English: answer entirely in English (Arabic proper names are fine, with a transliteration).",
};
