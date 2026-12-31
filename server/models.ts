/**
 * The models the user can choose: those of Ollama on this computer, and those of Claude, ChatGPT and Grok with their own key
 * (providers.ts). None is imposed: without a choice, the first model of this computer is used.
 * Capabilities come from /api/show, so the agent can adapt: no tools → plain chat,
 * thinking levels only for gpt-oss models, true/false for other thinking models.
 */
import { MODEL, OLLAMA_HOST } from "./config.ts";
import type { ProviderId } from "./keys.ts";
import { apiInfo, apiModel } from "./providers.ts";

export interface ModelInfo {
  name: string;
  label: string;
  size: number;
  family: string;
  parameterSize: string;
  quantization: string;
  /** null when Ollama did not say (older versions). */
  tools: boolean | null;
  thinking: boolean | null;
  vision: boolean | null;
  isDefault: boolean;
  /** Used through an API: what is sent to it leaves the computer. Absent for a local model. */
  provider?: ProviderId;
  /** The year of a model that its provider has replaced since, and the name of a newer one of the same key. */
  older?: { year: number; newer: string };
}

interface ShowInfo {
  capabilities?: string[];
  details?: { family?: string; parameter_size?: string; quantization_level?: string };
}

const showCache = new Map<string, ShowInfo>();

async function show(name: string, digest: string): Promise<ShowInfo> {
  const key = `${name}@${digest}`;
  const hit = showCache.get(key);
  if (hit) return hit;
  try {
    const r = await fetch(`${OLLAMA_HOST}/api/show`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: name }),
      signal: AbortSignal.timeout(5000),
    });
    const info = r.ok ? ((await r.json()) as ShowInfo) : {};
    showCache.set(key, info);
    return info;
  } catch {
    return {};
  }
}

const bare = (n: string) => n.replace(/:latest$/, "");
/** The name to show: without the address of the site it came from. */
const shown = (n: string) => bare(n).replace(/^(huggingface\.co|hf\.co)\/[^/]+\//, "").replace(/^.*:(.+)\.gguf$/i, "$1").replace(/:gguf$/i, "");
const isDefaultModel = (n: string) => Boolean(MODEL) && bare(n) === bare(MODEL);
/** Said when there is nothing to answer with. */
export const NO_MODEL = "Choose a model first: one of this computer (Ollama), or Claude, ChatGPT or Grok with your API key. Settings, AI models (in cmd: /model). / اختر نموذجا أولا من الإعدادات.";

export async function listModels(): Promise<ModelInfo[]> {
  const r = await fetch(`${OLLAMA_HOST}/api/tags`, { signal: AbortSignal.timeout(4000) });
  const tags = (await r.json()) as { models?: Array<{ name: string; size?: number; digest?: string; details?: ShowInfo["details"] }> };
  const list = await Promise.all(
    (tags.models ?? []).map(async (m) => {
      const s = await show(m.name, m.digest ?? "");
      const caps = Array.isArray(s.capabilities) ? s.capabilities : null;
      const d = { ...(m.details ?? {}), ...(s.details ?? {}) };
      return {
        caps,
        info: {
          name: m.name,
          label: shown(m.name),
          size: m.size ?? 0,
          family: String(d.family ?? ""),
          parameterSize: String(d.parameter_size ?? ""),
          quantization: String(d.quantization_level ?? ""),
          tools: caps ? caps.includes("tools") : null,
          thinking: caps ? caps.includes("thinking") : null,
          vision: caps ? caps.includes("vision") : null,
          isDefault: isDefaultModel(m.name),
        } satisfies ModelInfo,
      };
    })
  );
  return list
    .filter((x) => !x.caps || x.caps.includes("completion")) // embedding-only models cannot chat
    .map((x) => x.info)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

const fallback = (name: string): ModelInfo => ({
  name,
  label: shown(name),
  size: 0,
  family: "",
  parameterSize: "",
  quantization: "",
  tools: null,
  thinking: null,
  vision: null,
  isDefault: isDefaultModel(name),
});

/** The model of the conversation, for the tools that show a picture to it. */
export const inUse: { name?: string } = {};

/**
 * The model to use: the one the user picked, else the one of the settings file, else the first of this computer.
 * An API model is used only when it was chosen: files never leave the computer because Ollama happens to be closed.
 */
export async function resolveModel(requested?: string): Promise<ModelInfo> {
  const want = String(requested ?? "").trim() || MODEL;
  if (apiModel(want)) return await apiInfo(want);
  let models: ModelInfo[] = [];
  try {
    models = await listModels();
  } catch {
    if (want) return fallback(want);
    throw new Error(NO_MODEL);
  }
  const pick = (n: string) => (n ? models.find((m) => m.name === n || bare(m.name) === bare(n)) : undefined);
  const found = pick(want) ?? pick(MODEL) ?? models[0];
  if (found) return found;
  if (want) return fallback(want);
  throw new Error(NO_MODEL);
}

export const isGptOss = (m: ModelInfo) => /gpt-?oss/i.test(m.family + " " + m.name);

/** The "think" option for this model: levels for gpt-oss, true for other thinking models. */
export function thinkFor(m: ModelInfo, level: string): string | boolean | undefined {
  if (m.thinking === false) return undefined;
  if (m.provider) return level;
  if (isGptOss(m)) return level;
  if (m.thinking === true) return level !== "low";
  return level; // unknown: try it, the agent retries without it if the model refuses
}
