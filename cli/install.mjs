/**
 * Makes "nabih" a command of Windows for this user (no administrator needed): a small nabih.cmd in the WindowsApps folder,
 * which is in the PATH of every Windows 10 / 11 user. The installer runs it, and the app again at each start (the app may have moved).
 *   node install.mjs            add        node install.mjs --remove   remove
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "rem Nabih in a terminal";

export function install({ remove = false } = {}) {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) return null;
  const node = path.join(ROOT, "bin", "node", "node.exe");
  const dir = path.join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps");
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf-8") : "");
  // Never touch a command of the same name that is not ours.
  const files = ["nabih.cmd"].map((f) => path.join(dir, f)).filter((f) => !read(f) || read(f).includes(MARK));
  if (!files.length) return null;
  if (remove) {
    // The scheduled requests would call a program that is gone.
    try {
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-ScheduledTask -TaskPath '\\Nabih\\' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false"], { windowsHide: true, timeout: 30000, stdio: "ignore" });
    } catch {
      /* none */
    }
    for (const f of files) fs.rmSync(f, { force: true });
    return files[0];
  }
  if (!fs.existsSync(node)) return null;
  // The path goes through %LOCALAPPDATA% when it can: a user name in Arabic or with accents would be garbled in a .cmd file.
  const local = process.env.LOCALAPPDATA.toLowerCase();
  const root = ROOT.toLowerCase().startsWith(`${local}\\`) ? `%LOCALAPPDATA%${ROOT.slice(local.length)}` : ROOT.replace(/%/g, "%%");
  const text = ["@echo off", MARK, "chcp 65001 >nul", "setlocal", `set "NABIH_APP=${root}"`, 'if not exist "%NABIH_APP%\\bin\\node\\node.exe" (', "  echo Nabih was moved or removed. Start the Nabih app once, or install it again.", "  exit /b 1", ")", '"%NABIH_APP%\\bin\\node\\node.exe" "%NABIH_APP%\\cli\\nabih.mjs" %*', ""].join("\r\n");
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) if (text !== read(f)) fs.writeFileSync(f, text);
  // Some editions of Windows do not have this folder in the PATH.
  const has = (p) => String(p ?? "").toLowerCase().split(";").some((x) => x.trim().replace(/\\+$/, "").replace(/%localappdata%/g, local).replace(/%userprofile%/g, String(process.env.USERPROFILE).toLowerCase()) === dir.toLowerCase());
  if (!has(process.env.PATH ?? process.env.Path)) {
    const ps = "$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$true);$p=[string]$k.GetValue('Path','','DoNotExpandEnvironmentNames');if(-not (($p -split ';') -contains $env:NABIH_DIR)){$k.SetValue('Path',($p.TrimEnd(';')+';'+$env:NABIH_DIR).TrimStart(';'),'ExpandString')}";
    try {
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 20000, env: { ...process.env, NABIH_DIR: dir } });
    } catch {
      /* the command still works from its own folder */
    }
  }
  return files[0];
}

/** The scheduled requests made when the app was in another folder call its programs where they are now. */
export function moveTasks() {
  if (process.platform !== "win32") return;
  const ps = "foreach($t in @(Get-ScheduledTask -TaskPath '\\Nabih\\' -ErrorAction SilentlyContinue)){$a=$t.Actions[0];$e=([string]$a.Execute).Trim('\"');if($e.EndsWith('\\bin\\node\\node.exe') -and -not (Test-Path -LiteralPath $e)){$old=$e.Substring(0,$e.Length-18);$a.Execute=$env:NABIH_APP+'\\bin\\node\\node.exe';$a.Arguments=$a.Arguments.Replace($old,$env:NABIH_APP);Set-ScheduledTask -InputObject $t | Out-Null}}";
  try {
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 40000, stdio: "ignore", env: { ...process.env, NABIH_APP: ROOT } });
  } catch {
    /* they can be made again */
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const remove = process.argv.includes("--remove");
  console.log(install({ remove }) ?? "nothing to do");
  if (!remove) moveTasks();
}
