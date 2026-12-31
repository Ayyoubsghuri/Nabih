/**
 * node scripts/build-apk.mjs: makes data/phone/nabih.apk from android/ with the Android tools (ANDROID_HOME) and a JDK.
 * It is not signed here: each computer signs its own copy with its own key (server/phone/apk.ts).
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), src = path.join(root, "android"), win = process.platform === "win32";
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk) throw new Error("ANDROID_HOME is not set");
const newest = (dir) => fs.readdirSync(dir).filter((d) => /^\d+(\.\d+)*$/.test(d)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).pop();
const tools = path.join(sdk, "build-tools", newest(path.join(sdk, "build-tools"))), jar = path.join(sdk, "platforms", "android-35", "android.jar");
const exe = (n) => path.join(tools, win ? `${n}.exe` : n), java = (n) => (process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, "bin", win ? `${n}.exe` : n) : n);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "inherit", "inherit"] });
const all = (dir, end) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => f.endsWith(end)).sort();

const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf-8")), [a, b, c] = version.split(".").map(Number);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nabih-apk-"));
try {
  // ZXing (Apache-2.0) reads the code on the screen.
  const zxing = path.join(tmp, "zxing.jar"), got = Buffer.from(await (await fetch("https://repo1.maven.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar")).arrayBuffer());
  if (crypto.createHash("sha256").update(got).digest("hex") !== "8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82") throw new Error("ZXing is not the file expected");
  fs.writeFileSync(zxing, got);
  const res = path.join(tmp, "res.zip"), base = path.join(tmp, "base.apk"), gen = path.join(tmp, "gen"), cls = path.join(tmp, "classes"), dex = path.join(tmp, "dex");
  const fonts = path.join(tmp, "fonts");
  for (const d of [gen, cls, dex, fonts]) fs.mkdirSync(d);
  fs.copyFileSync(path.join(root, "data", "fonts", "plus-jakarta-sans-latin-var.woff2"), path.join(fonts, "jakarta.woff2"));
  fs.copyFileSync(path.join(root, "data", "fonts", "plus-jakarta-sans-LICENSE.txt"), path.join(fonts, "jakarta-LICENSE.txt"));
  run(exe("aapt2"), ["compile", "--dir", path.join(src, "res"), "-o", res]);
  run(exe("aapt2"), ["link", ...(process.argv.includes("--debug") ? ["--debug-mode"] : []), "-o", base, "-I", jar, "--manifest", path.join(src, "AndroidManifest.xml"), "-A", path.join(src, "assets"), "-A", fonts, "--java", gen, "--min-sdk-version", "29", "--target-sdk-version", "35", "--version-code", String(a * 10000 + b * 100 + c), "--version-name", version, res]);
  run(java("javac"), ["-nowarn", "-Xlint:-options", "-source", "11", "-target", "11", "-encoding", "UTF-8", "-classpath", [jar, zxing].join(path.delimiter), "-d", cls, ...all(path.join(src, "src"), ".java"), ...all(gen, ".java")]);
  // R8 leaves out what is not used of ZXing.
  const keep = path.join(tmp, "keep.txt");
  fs.writeFileSync(keep, "-keep class ma.nabih.app.** { *; }\n-keepattributes *Annotation*,SourceFile,LineNumberTable\n-dontobfuscate\n-dontwarn **\n");
  run(java("java"), ["-cp", path.join(tools, "lib", "d8.jar"), "com.android.tools.r8.R8", "--release", "--min-api", "29", "--lib", jar, "--pg-conf", keep, "--output", dex, zxing, ...all(cls, ".class")]);
  const jarTool = java("jar"), out = path.join(root, "data", "phone", "nabih.apk");
  run(jarTool, ["uf", base, "-C", dex, "classes.dex"]);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  run(exe("zipalign"), ["-f", "-p", "4", base, out]);
  console.log(`${out}: ${Math.round(fs.statSync(out).size / 1024)} KB, version ${version}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
