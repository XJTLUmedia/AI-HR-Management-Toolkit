import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;

// Be conservative: public IPv4 only. Never try an alternative private address.
export function isPublicIPv4(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

export function validatePublicUrl(input: string): URL {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.port || url.hostname.startsWith("[") || url.hostname.endsWith(".") ||
      !url.hostname.includes(".")) {
    throw new Error("Use a public HTTP(S) page with no credentials or nonstandard port.");
  }
  if (isIP(url.hostname) && !isPublicIPv4(url.hostname)) {
    throw new Error("Private or reserved network destinations are not allowed.");
  }
  return url;
}

type Resolver = (hostname: string) => Promise<{ address: string; family: number }[]>;
const dnsResolver: Resolver = (hostname) => lookup(hostname, { family: 4, all: true });

export async function resolvePublicIPv4(url: URL, resolve: Resolver = dnsResolver): Promise<string> {
  if (isIP(url.hostname) === 4) {
    if (!isPublicIPv4(url.hostname)) throw new Error("Private or reserved network destinations are not allowed.");
    return url.hostname;
  }
  const results = await resolve(url.hostname);
  if (!results.length || results.some(r => r.family !== 4 || !isPublicIPv4(r.address))) {
    throw new Error("URL does not resolve exclusively to permitted public IPv4 addresses.");
  }
  return results[0].address;
}

export async function fetchPublicHtml(input: string): Promise<{ html: string; url: URL }> {
  let url = validatePublicUrl(input);
  const deadline = Date.now() + TIMEOUT_MS;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("URL import timed out.");
    // A DNS timeout also consumes the common time budget. DNS is never re-run at connect time.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const address = await Promise.race([
      resolvePublicIPv4(url),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("URL import timed out.")), remaining); }),
    ]).finally(() => clearTimeout(timer));
    const result = await new Promise<{ html?: string; location?: string }>((resolve, reject) => {
      const request = url.protocol === "https:" ? httpsRequest : httpRequest;
      const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
      const req = request(url, {
        method: "GET", agent: false, family: 4, signal,
        // Pin the validated address. Keep the original hostname for Host and TLS certificate checks.
        lookup: (_hostname, _options, callback) => callback(null, address, 4),
        headers: { "User-Agent": "ResumeParser/1.0", "Accept": "text/html,application/xhtml+xml", "Accept-Encoding": "identity" },
      }, response => {
        const status = response.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          response.destroy(); resolve({ location: response.headers.location }); return;
        }
        const contentType = response.headers["content-type"] ?? "";
        if (status < 200 || status >= 300 || !/^(text\/html|application\/xhtml\+xml|text\/plain)(?:;|$)/i.test(contentType) ||
            Number(response.headers["content-length"] ?? 0) > MAX_BYTES) {
          response.destroy(); reject(new Error("URL must return a successful HTML or text page under 2 MB.")); return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) { response.destroy(new Error("URL response exceeds 2 MB.")); return; }
          chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () => resolve({ html: Buffer.concat(chunks).toString("utf8") }));
      });
      req.on("error", reject);
      req.end();
    });
    if (result.location !== undefined) {
      if (redirects === MAX_REDIRECTS) throw new Error("Too many URL redirects.");
      url = validatePublicUrl(new URL(result.location, url).href);
      continue;
    }
    return { html: result.html ?? "", url };
  }
  throw new Error("URL import failed.");
}
