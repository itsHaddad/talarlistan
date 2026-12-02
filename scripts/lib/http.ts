// Polite HTTP for kommun sites: curl with a cookie jar per host (several sites sit behind an F5
// challenge that only needs its cookie sent back), a real browser user agent and hard timeouts.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const JARS = join(process.env.TALARLISTAN_TMP ?? tmpdir(), "talarlistan-jars");
mkdirSync(JARS, { recursive: true });

export type Got = { status: number; url: string; body: string; type: string };

export async function get(url: string, opts: { timeout?: number; maxBytes?: number } = {}): Promise<Got> {
  let host = "x";
  try { host = new URL(url).host; } catch { return { status: 0, url, body: "", type: "" }; }
  const jar = join(JARS, host.replace(/[^a-z0-9.-]/gi, "_"));
  const args = [
    "curl", "-sL", "--compressed", "--max-time", String(opts.timeout ?? 25), "--max-redirs", "8",
    "-A", UA, "-H", "Accept-Language: sv-SE,sv;q=0.9,en;q=0.5",
    "-c", jar, "-b", jar, "-w", "\n__META__%{http_code}\t%{content_type}\t%{url_effective}", url,
  ];
  const p = Bun.spawn(args, { stdout: "pipe", stderr: "ignore" });
  const raw = await new Response(p.stdout).text();
  await p.exited;
  const i = raw.lastIndexOf("\n__META__");
  if (i < 0) return { status: 0, url, body: "", type: "" };
  const [code, type, eff] = raw.slice(i + 9).split("\t");
  let body = raw.slice(0, i);
  if (opts.maxBytes && body.length > opts.maxBytes) body = body.slice(0, opts.maxBytes);
  return { status: Number(code) || 0, url: eff || url, body, type: type ?? "" };
}

export async function pool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}
