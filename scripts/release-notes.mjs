/** The text of the release page: what this version has (its part of CHANGELOG.md), then .github/release-notes.md. Nothing of the versions before. */
import fs from "node:fs";
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf-8").replace(/\r\n/g, "\n");
const version = process.argv[2] || JSON.parse(read("package.json")).version;
const part = read("CHANGELOG.md").split(/^(?=## )/m).find((p) => p.startsWith(`## ${version} `) || p.startsWith(`## ${version}\n`));
if (!part) console.error(`CHANGELOG.md says nothing of ${version}`);
process.stdout.write(read(".github/release-notes.md").replace("{{NEW}}", () => (part ?? "").replace(/^.*\n/, "").trim()).replaceAll("{{VERSION}}", version));
