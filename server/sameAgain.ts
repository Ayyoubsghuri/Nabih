/** "Do the same for EA12345": the work of the request before, on another thing. It needs the tools that did it. */
const SAME = /\b(?:do|make|try|find|search|check)?\s*(?:it |that )?(?:the )?same\b(?! (?:file|page|window|time|size|colou?r)\b)|\b(?:also|and|now|again) (?:for|with)\b|\b(?:what|how) about\b|\bsame thing\b|\b(?:la )?m[êe]me chose\b|\bpareil\b|\b(?:et|aussi|maintenant) pour\b|نفس (?:الشيء|الشي|العمل|الحاجة)|بحال(?:ها|و)|كذلك ل|حتى ل/i;
export const sameAgain = (ask: string) => ask.length < 160 && SAME.test(ask);
export const sameNote = (before: string) => `\n\n(They want the work of their request before, "${before.slice(0, 600)}", done again for what they name now. Call the same tools at once, on the same file or window as then; do not only say what you will do.)`;

/** "I will read the file again.": said and not done. */
const WILL = /(?:\b(?:I will|I'll|I am going to|I'm going to|let me|je vais|laisse[- ]moi|laissez[- ]moi)\b(?! (?:know|be (?:glad|happy)|not\b|wait|stop))|(?<!\p{L})(?:سأ\p{L}{2,}|سوف|غادي ن\p{L}+|دعني))[^\n]{0,300}$/iu;
export const onlySays = (text: string) => {
  const last = text.trim().split(/\n+/).pop() ?? "";
  return text.length < 600 && !/[?؟]\s*$/.test(last) && !/\b(?:if you|once you|when you|si vous|si tu)\b|إذا|ملي/i.test(last) && WILL.test(last);
};
/** A file it means to read is not a file it says it made. */
export const withoutPlans = (text: string) => text.split(/(?<=[.!؟?:])\s+|\n+/).filter((s) => !/\b(?:I will|I'll|let me|I am going to|je vais)\b|سأ|سوف/i.test(s) && !/\b(?:read|open|look(?:ed|ing)? (?:in|at|for)|search(?:ed|ing)?|found in|lire|ouvrir|cherch\w*)\b[^.]{0,60}\.(?:docx|xlsx|csv|pdf)\b(?!.*\b(?:created|saved|made|cr[ée]{2}|enregistr\w*)\b)/i.test(s)).join("\n");
