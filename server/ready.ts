/** Loads the chosen model of this computer before the first question. Nothing is asked of it, and an error is of no matter: the question loads it as before. */
import { NUM_CTX, OLLAMA_HOST } from "./config.ts";
import { loadLlama } from "./llama.ts";
import { resolveModel } from "./models.ts";

export async function loadAhead(wanted?: unknown): Promise<boolean> {
  try {
    if (!/^https?:\/\/(127\.|localhost|\[::1\])/i.test(OLLAMA_HOST)) return false;
    const m = await resolveModel(typeof wanted === "string" ? wanted : "");
    if (m.provider) return false;
    if (await loadLlama(m.name)) return true;
    const held = await fetch(`${OLLAMA_HOST}/api/ps`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json()) as { models?: unknown[] };
    // Ollama is at work already, with this model or for another program: nothing is moved.
    if (held.models?.length) return false;
    // The same room as a question asks for: with another one Ollama would load it again.
    const r = await fetch(`${OLLAMA_HOST}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: m.name, keep_alive: "30m", stream: false, options: { num_ctx: NUM_CTX } }) });
    await r.text();
    return r.ok;
  } catch {
    return false;
  }
}
