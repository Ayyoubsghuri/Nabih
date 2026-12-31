/** The browser of the computer that programs can drive: Edge (always there on Windows), Chrome, Chromium. */
import fs from "node:fs";
import path from "node:path";
import { WIN } from "./toolkit.ts";

export function localBrowser(): string | null {
  if (process.env.NABIH_BROWSER) return process.env.NABIH_BROWSER;
  const roots = WIN ? [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.ProgramW6432, process.env.LOCALAPPDATA] : (process.env.PATH ?? "").split(path.delimiter);
  const names = WIN
    ? ["Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe", "Chromium/Application/chrome.exe", "BraveSoftware/Brave-Browser/Application/brave.exe"]
    : ["google-chrome", "google-chrome-stable", "microsoft-edge", "chromium", "chromium-browser"];
  for (const n of names) for (const r of roots) if (r && fs.existsSync(path.join(r, n))) return path.join(r, n);
  return null;
}
