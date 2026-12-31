import http from "http";
import https from "https";
import { Readable } from "stream";

/** fetch() gives up after 5 minutes without an answer: a big model that reads a long request, or thinks for long, needs more. */
export function patientPost(url: string, body: string, signal: AbortSignal, headers: Record<string, string> = {}): Promise<Response> {
  return new Promise((done, fail) => {
    const req = (url.startsWith("https:") ? https : http).request(url, { method: "POST", signal, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), ...headers } }, (r) => {
      const wait = r.headers["retry-after"], type = r.headers["content-type"];
      done(new Response(Readable.toWeb(r) as ReadableStream, { status: r.statusCode ?? 500, statusText: r.statusMessage, headers: { ...(wait ? { "retry-after": wait } : {}), ...(type ? { "content-type": type } : {}) } }));
    });
    req.on("error", fail);
    req.end(body);
  });
}
