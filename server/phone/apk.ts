/**
 * The phone app, signed on this computer with a key that never leaves it: nobody else can make an update of it.
 * APK Signature Scheme v2: https://source.android.com/docs/security/features/apksigning/v2
 */
import crypto from "node:crypto";
import type { Own } from "./cert.ts";

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const lp = (...p: Buffer[]) => { const b = Buffer.concat(p); return Buffer.concat([u32(b.length), b]); };
const ECDSA_SHA256 = 0x0201, V2 = 0x7109871a, CHUNK = 1 << 20;

export function signApk(apk: Buffer, own: Own): Buffer {
  const end = apk.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error("the phone app is damaged");
  const dir = apk.readUInt32LE(end + 16);
  if (dir + apk.readUInt32LE(end + 12) !== end) throw new Error("the phone app is damaged");
  // The end record points at the start of the signature block, which is where the directory was.
  const chunks: Buffer[] = [];
  for (const part of [apk.subarray(0, dir), apk.subarray(dir, end), apk.subarray(end)])
    for (let i = 0; i < part.length; i += CHUNK) {
      const c = part.subarray(i, i + CHUNK);
      chunks.push(crypto.createHash("sha256").update(Buffer.from([0xa5])).update(u32(c.length)).update(c).digest());
    }
  const digest = crypto.createHash("sha256").update(Buffer.from([0x5a])).update(u32(chunks.length)).update(Buffer.concat(chunks)).digest();
  const key = crypto.createPrivateKey(own.key), pub = crypto.createPublicKey(key).export({ type: "spki", format: "der" });
  const data = Buffer.concat([lp(lp(u32(ECDSA_SHA256), lp(digest))), lp(lp(Buffer.from(own.cert, "base64"))), lp()]);
  const signer = Buffer.concat([lp(data), lp(lp(u32(ECDSA_SHA256), lp(crypto.sign("sha256", data, key)))), lp(pub)]);
  const value = lp(lp(signer)), pair = Buffer.concat([u64(value.length + 4), u32(V2), value]);
  const size = u64(pair.length + 24), block = Buffer.concat([size, pair, size, Buffer.from("APK Sig Block 42")]);
  const tail = Buffer.from(apk.subarray(end));
  tail.writeUInt32LE(dir + block.length, 16);
  return Buffer.concat([apk.subarray(0, dir), block, apk.subarray(dir, end), tail]);
}
