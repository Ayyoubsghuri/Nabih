/** Writes a file that starts like a GGUF model, for the test of adding a model: node scripts/fake-gguf.mjs <file> */
import fs from "node:fs";

const text = (s) => Buffer.concat([(() => { const n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(Buffer.byteLength(s))); return n; })(), Buffer.from(s)]);
const head = Buffer.alloc(24);
head.write("GGUF");
head.writeUInt32LE(3, 4);
head.writeBigUInt64LE(1n, 16);
fs.writeFileSync(process.argv[2], Buffer.concat([head, text("general.architecture"), Buffer.from([8, 0, 0, 0]), text("llama"), Buffer.alloc(6e6, 7)]));
