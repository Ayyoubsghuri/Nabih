/**
 * The API keys of the user (Claude, ChatGPT, Grok). They stay on this computer, in one file of the user's folder that only the
 * user can read. They are outside the work folder, and the page, the model and the commands it runs never see them.
 */
import fs from "fs";
import os from "os";
import path from "path";

export type ProviderId = "claude" | "openai" | "xai";
export const KEY_VARS: Record<ProviderId, string> = { claude: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", xai: "XAI_API_KEY" };
export const KEYS_FILE = path.resolve(process.env.NABIH_KEYS_FILE || path.join(os.homedir(), ".nabih-keys.json"));

function saved(): Record<string, string | undefined> {
  try {
    const o = JSON.parse(fs.readFileSync(KEYS_FILE, "utf-8"));
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

/** The key saved in Nabih first, else the one of the environment. */
export function keyOf(id: ProviderId): { key: string; from: "saved" | "env" } | null {
  const mine = saved()[id];
  if (typeof mine === "string" && mine) return { key: mine, from: "saved" };
  const env = process.env[KEY_VARS[id]]?.trim();
  return env ? { key: env, from: "env" } : null;
}

/** The key of a program or an online service ("app:mailchimp"), and the sign-in made in the browser ("sign:notion"). */
export const appKey = (name: string) => saved()[`app:${name}`] || null;
export const signIn = (name: string) => saved()[`sign:${name}`] || null;
/** The mailboxes of the user, with their passwords (server/mail.ts). */
export const mailKeys = () => Object.entries(saved()).flatMap(([k, v]) => (k.startsWith("mail:") && v ? [v] : []));
export const savedKeys = () => Object.keys(saved()).filter((k) => /^(app|sign):/.test(k));

export function saveKey(id: ProviderId | `app:${string}` | `sign:${string}` | `mail:${string}`, key: string | null): void {
  const all = saved();
  if (key) all[id] = key;
  else delete all[id];
  if (!Object.keys(all).length) return fs.rmSync(KEYS_FILE, { force: true });
  // Written beside, then moved: the file is never open to others, and never half written.
  const next = `${KEYS_FILE}.${process.pid}.tmp`;
  fs.rmSync(next, { force: true });
  fs.writeFileSync(next, JSON.stringify(all), { mode: 0o600, flag: "wx" });
  fs.renameSync(next, KEYS_FILE);
}

/** The environment for the programs started for the model: without the keys. */
export const withoutKeys = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(ANTHROPIC|OPENAI|XAI)_/i.test(k)));
