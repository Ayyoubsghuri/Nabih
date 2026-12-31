/**
 * Finds Ollama and starts it if it is not running. Shared by the desktop app, the terminal and the server.
 * No model is downloaded here: the user installs the ones they want (ollama pull <name>), adds a GGUF file, or uses an API key.
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const OLLAMA_URL = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434")
  .replace(/^(?!https?:\/\/)/, "http://")
  .replace(/\/+$/, "")
  .replace("://0.0.0.0", "://127.0.0.1");
export const OLLAMA_DOWNLOAD = "https://ollama.com/download";

/** Path of the ollama executable, or null. Looks in PATH and the usual install folders. */
export function findOllama() {
  const candidates = ["ollama"];
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    candidates.push(
      path.join(local, "Programs", "Ollama", "ollama.exe"),
      path.join(process.env.ProgramFiles || "C:\\Program Files", "Ollama", "ollama.exe")
    );
  } else if (process.platform === "darwin") {
    candidates.push("/usr/local/bin/ollama", "/opt/homebrew/bin/ollama", "/Applications/Ollama.app/Contents/Resources/ollama");
  } else {
    candidates.push("/usr/local/bin/ollama", "/usr/bin/ollama");
  }
  for (const c of candidates) {
    const r = spawnSync(c, ["--version"], { encoding: "utf-8", windowsHide: true });
    if (!r.error && r.status === 0) return c;
  }
  return null;
}

export async function ollamaUp() {
  try {
    const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(2500) });
    return r.ok;
  } catch {
    return false;
  }
}

/**
 * An Ollama started by Nabih 1.10.1 or older goes on after the update, without a console: every model it loads opens a black window.
 * It is stopped here, once per start of Windows, and started again hidden. The Ollama app, or one started by the user, is left alone.
 */
export async function stopOldOllama() {
  if (process.platform !== "win32") return false;
  const mark = path.join(os.homedir(), ".nabih-ollama");
  const boot = Math.round((Date.now() / 1000 - os.uptime()) / 60);
  try {
    if (Math.abs(Number(fs.readFileSync(mark, "utf-8")) - boot) <= 3) return false;
  } catch {
    /* not looked at yet */
  }
  const said = await new Promise((done) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
$all = Get-CimInstance Win32_Process
foreach ($p in $all | Where-Object { $_.Name -eq 'ollama.exe' -and $_.CommandLine -match '\\bserve\\b' }) {
  $console = $all | Where-Object { $_.ParentProcessId -eq $p.ProcessId -and $_.Name -match '^(conhost|OpenConsole)' }
  $parent = $all | Where-Object { $_.ProcessId -eq $p.ParentProcessId -and $_.CreationDate -le $p.CreationDate }
  if (-not $console -and (-not $parent -or $parent.Name -match '^(Nabih|electron|node)')) {
    $all | Where-Object { $_.ParentProcessId -eq $p.ProcessId -and $_.Name -match '^(ollama|llama)' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    'stopped'
  }
}`], { windowsHide: true, timeout: 20000 }, (err, text) => done(err ? null : String(text))));
  if (said === null) return false;
  try {
    fs.writeFileSync(mark, String(boot));
  } catch {
    /* looked at again next time */
  }
  return /stopped/.test(said);
}

/** Start `ollama serve` in the background if Ollama is installed but not running. */
/** @param {string | null} ollama @param {(text: string) => void} [log] */
export async function ensureOllamaRunning(ollama, log = () => {}) {
  if ((await ollamaUp()) && !(ollama && (await stopOldOllama()))) return true;
  if (!ollama) return false;
  log("Ollama is not running: starting it in the background…");
  // The conversation at half its size in memory: more of the model fits on the graphics card. What the user set goes first.
  const lean = { OLLAMA_FLASH_ATTENTION: "1", OLLAMA_KV_CACHE_TYPE: "q8_0", ...process.env };
  // On Windows a detached program has no console: each program Ollama starts would then open (and close) a black window.
  // Started this way it has a hidden one that they share. Its number is kept: Nabih closes what it started (server/letGo.ts).
  const child = process.platform === "win32"
    ? spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(Start-Process -FilePath $env:NABIH_OLLAMA -ArgumentList serve -WindowStyle Hidden -PassThru).Id"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, env: { ...lean, NABIH_OLLAMA: ollama } })
    : spawn(ollama, ["serve"], { detached: true, stdio: "ignore", windowsHide: true, env: lean });
  child.on("error", () => {});
  if (process.platform === "win32") child.stdout.on("data", (d) => { const id = Number(String(d).trim()); if (id) globalThis.nabihOllama = id; }), child.stdout.unref?.();
  else globalThis.nabihOllama = child.pid;
  child.unref();
  for (let i = 0; i < 30; i++) {
    if (await ollamaUp()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}
