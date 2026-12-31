/** A certificate made by this computer for itself. The phone keeps its fingerprint and refuses any other computer. */
import crypto from "node:crypto";

const der = (tag: number, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts), n = body.length;
  const len = n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
  return Buffer.concat([Buffer.from([tag, ...len]), body]);
};
const seq = (...p: Buffer[]) => der(0x30, ...p);
const OID = { ecdsaSha256: "06082a8648ce3d040302", commonName: "0603550403" };
const hex = (s: string) => Buffer.from(s, "hex");

export interface Own { key: string; cert: string }

/** A new key (P-256) and its certificate, signed by itself. */
export function makeOwn(name: string): Own {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const who = seq(der(0x31, seq(hex(OID.commonName), der(0x0c, Buffer.from(name)))));
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const alg = seq(hex(OID.ecdsaSha256)), time = (t: string) => der(0x18, Buffer.from(t));
  const tbs = seq(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, serial), alg, who, seq(time("20250101000000Z"), time("20601231235959Z")), who, publicKey.export({ type: "spki", format: "der" }));
  const cert = seq(tbs, alg, der(0x03, Buffer.from([0]), crypto.sign("sha256", tbs, privateKey)));
  return { key: privateKey.export({ type: "pkcs8", format: "pem" }) as string, cert: cert.toString("base64") };
}
export const pemOf = (o: Own) => `-----BEGIN CERTIFICATE-----\n${o.cert.replace(/(.{64})/g, "$1\n").trim()}\n-----END CERTIFICATE-----\n`;
export const printOf = (o: Own) => crypto.createHash("sha256").update(Buffer.from(o.cert, "base64")).digest("base64url");
