// The automated half of the design gate (review 2026-12-03, B1). Runs on a GitHub runner: node + Playwright.
// Usage: node scripts/measure.mjs [out-dir]        (after bun scripts/site/build.ts)
//   BASE_URL       measure this deployed site instead of serving dist/ here (default: empty, the local build)
//   EXPECT_COMMIT  the commit build.txt must name (default: GITHUB_SHA, else git HEAD)
// Checks: build stamp; every page type from dist/sitemap.xml at 390, 1366 and 1920 in light and dark, once with
// reduced motion and once at 320 x 640; CLS; LCP and bytes on the wire on a phone profile; an INP stand-in;
// tap targets at 390; text asserts over every built HTML file; console errors and failed requests. First it
// runs the same checks on three pages made to break them, and a detector that misses is a failure too.
// Writes <out>/measure.json and a table to $GITHUB_STEP_SUMMARY. The last summary line is "GATE RUNNER: PASS",
// or "GATE RUNNER: FAIL" followed by the failures, one per line, and the exit code is 1.
// scripts/shots.mjs imports smallTargets from here, so both scripts apply the same tap-target rule.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync, statSync, readdirSync, appendFileSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import zlib from "node:zlib";

// Bytes follow UiStandard line 19: "HTML + CSS + first JS under 120 KB compressed; at most 2 font files under 60 KB;
// ... under 2 MB total before interaction". Fonts and what a page fetches later (search's index) are not first JS.
export const BUDGET = { cls: 0.1, lcpMs: 2500, bytes: 120 * 1024, fontFiles: 2, fontBytes: 60 * 1024, total: 2 * 1024 * 1024, inpMs: 200, tap: 44 };
const SIZES = [
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "1366", width: 1366, height: 768, mobile: false },
  { name: "1920", width: 1920, height: 1080, mobile: false },
];
const NARROW = { name: "320", width: 320, height: 640, mobile: true };
const TALL = { name: "1440x1300", width: 1440, height: 1300, mobile: false };
// Phone profile: 4x slower CPU, 1.6 Mbit/s down, 750 kbit/s up, 150 ms latency (Lighthouse's mobile numbers).
const PHONE = { cpu: 4, latency: 150, down: 1.6e6 / 8, up: 750e3 / 8 };
const WINDOW_MS = 2000; // CLS and the "after load" checks run from load to load + 2 s
const DIST = "dist";

// ---------- small helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kb = n => (n / 1024).toFixed(1) + " KB";
const ms = n => (n == null ? "n/a" : Math.round(n) + " ms");
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const isCommit = s => /^[0-9a-f]{40}$/.test(String(s ?? "").trim());
export const failures = [];
/** One failure: which check, on which page, in which view, and the measured value. */
const fail = (check, page, view, value, detail = "") => failures.push({ check, page, view, value: String(value), detail: String(detail) });

// ---------- a local server that compresses like the CDN ----------
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm", ".png": "image/png", ".jpg": "image/jpeg",
  ".webp": "image/webp", ".avif": "image/avif", ".woff2": "font/woff2", ".ico": "image/x-icon",
};
const COMPRESSIBLE = /^(text\/|application\/(json|xml|javascript)|image\/svg)/;
/** Serves root like Vercel serves dist/: /x/ is /x/index.html, an unknown path is 404.html with status 404, and
 * text is brotli at quality 3 when the browser accepts it (Vercel's live Ystad page is 127 052 bytes, local q3
 * gives 127 052), else gzip 6. Pagefind's own chunks are already gzipped and go out as they are. Each [pattern,
 * headers] rule adds its headers to the paths it matches, so the local run meets vercel.json's CSP. */
export function serveDist(root, rules = []) {
  const cache = new Map();
  const isFile = p => { try { return statSync(p).isFile() ? p : null; } catch { return null; } };
  const server = createServer((req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400).end(); return; }
    if (path.includes("..")) { res.writeHead(400).end(); return; }
    let file = isFile(join(root, path.endsWith("/") ? path + "index.html" : path)) ?? (extname(path) ? null : isFile(join(root, path, "index.html")));
    let status = 200;
    if (!file) { file = join(root, "404.html"); status = 404; }
    const type = MIME[extname(file)] ?? "application/octet-stream";
    const accept = String(req.headers["accept-encoding"] ?? "");
    const enc = !COMPRESSIBLE.test(type) ? "" : /\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : "";
    let body = cache.get(file + "|" + enc);
    if (!body) {
      const raw = readFileSync(file);
      body = enc === "br" ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 3, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
        : enc === "gzip" ? zlib.gzipSync(raw, { level: 6 }) : raw;
      cache.set(file + "|" + enc, body);
    }
    const headers = { "content-type": type, "content-length": body.length, vary: "accept-encoding" };
    if (enc) headers["content-encoding"] = enc;
    for (const [re, hs] of rules) if (re.test(path)) Object.assign(headers, hs);
    res.writeHead(status, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  });
  return new Promise(ok => server.listen(0, "127.0.0.1", () => ok(server)));
}

/** vercel.json's response headers as serveDist rules: "/(.*)" and "/assets/(.*)" become patterns over the path. */
export function vercelHeaders(file = "vercel.json") {
  if (!existsSync(file)) return [];
  const v = JSON.parse(readFileSync(file, "utf8"));
  return (v.headers ?? []).map(h => [
    new RegExp("^" + h.source.split("(.*)").map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$"),
    Object.fromEntries(h.headers.map(x => [x.key.toLowerCase(), x.value])),
  ]);
}

// ---------- 1. build stamp ----------
export async function buildStamp(base) {
  const head = () => { try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; } };
  const given = (process.env.EXPECT_COMMIT ?? "").trim();
  const expected = given || process.env.GITHUB_SHA || head();
  const from = given ? "input expect_commit" : process.env.GITHUB_SHA ? "GITHUB_SHA" : "git HEAD";
  const file = join(DIST, "build.txt");
  const local = existsSync(file) ? readFileSync(file, "utf8").trim() : null;
  const b = { expected, expected_from: from, local, base_url: base || null, live: null, ok: true };
  if (!isCommit(expected)) { b.ok = false; fail("build stamp", "/build.txt", "-", expected ?? "none", "no expected commit (expect_commit, GITHUB_SHA or git HEAD)"); }
  if (!isCommit(local)) { b.ok = false; fail("build stamp", "/build.txt", "local build", local === null ? "missing" : JSON.stringify(local.slice(0, 60)), "dist/build.txt must hold a 40-character commit"); }
  if (base) {
    b.url = base + "/build.txt";
    try {
      const r = await fetch(b.url, { cache: "no-store", redirect: "follow" });
      b.status = r.status;
      const text = (await r.text()).trim();
      b.live = isCommit(text) ? text : text.slice(0, 80);
    } catch (e) { b.error = String(e?.message ?? e); }
    if (b.live !== expected) { b.ok = false; fail("build stamp", b.url, "live", b.live ?? b.error ?? `HTTP ${b.status}`, `expected ${expected} (${from})${b.status && b.status !== 200 ? `, HTTP ${b.status}` : ""}`); }
  } else if (isCommit(local) && local !== expected) {
    b.ok = false; fail("build stamp", "/build.txt", "local build", local, `expected ${expected} (${from})`);
  }
  return b;
}

// ---------- 2. page types, picked from the sitemap by pattern ----------
const KNOWN = [
  ["home", /^\/$/],
  ["bevakning", /^\/bevakning\/$/],
  ["meeting", /^\/kommun\/[^/]+\/\d{4}-\d{2}-\d{2}\/$/],
  ["item", /^\/kommun\/[^/]+\/\d{4}-\d{2}-\d{2}\/[^/]+\/$/],
  ["item part", /^\/kommun\/[^/]+\/\d{4}-\d{2}-\d{2}\/[^/]+\/del-\d+\/$/],
  ["kommun", /^\/kommun\/[^/]+\/$/],
  ["person", /^\/kommun\/[^/]+\/politiker\/[^/]+\/$/],
  ["topic", /^\/amne\/[^/]+\/$/],
  ["amne", /^\/amne\/$/],
  ["kommuner", /^\/kommuner\/$/],
  ["om", /^\/om\/$/],
  ["integritet", /^\/integritet\/$/],
];
const OPTIONAL = new Set(["item", "item part"]); // agenda-item pages, and the later parts of a debate too long for one page
const ORDER = ["home", "bevakning", "meeting", "meeting (median)", "meeting (quiet run)", "meeting (long title)", "item", "item part", "kommun", "person", "topic", "amne", "kommuner", "sok", "om", "integritet", "404"];
const htmlFile = p => { const d = decodeURIComponent(p); return join(DIST, d.endsWith("/") ? d + "index.html" : d); };
const sizeOf = f => { try { return statSync(f).size; } catch { return -1; } };
// A path that fits no known type becomes a type of its own, named by its shape, so new page types get measured.
const shape = p => "/" + p.split("/").filter(Boolean).map((s, i) => (i === 0 ? s : /^\d{4}-\d{2}-\d{2}$/.test(s) ? "<datum>" : "*")).join("/") + "/";

export function pickPages() {
  const xml = readFileSync(join(DIST, "sitemap.xml"), "utf8");
  const paths = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => new URL(m[1].replace(/&amp;/g, "&")).pathname);
  const groups = new Map();
  for (const p of paths) {
    const d = decodeURIComponent(p);
    const type = KNOWN.find(([, re]) => re.test(d))?.[0] ?? "new " + shape(d);
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push({ path: p, html: sizeOf(htmlFile(p)) });
  }
  const pages = [];
  for (const [type, list] of groups) {
    list.sort((a, b) => b.html - a.html || a.path.localeCompare(b.path));
    // The largest page of each type is its worst case for weight, LCP, layout and tap targets.
    pages.push({ type, path: list[0].path, html: list[0].html, of: list.length, pick: list.length > 1 ? "largest" : "only" });
    if (type === "meeting" && list.length > 2) {
      const m = list[Math.floor(list.length / 2)];
      pages.push({ type: "meeting (median)", path: m.path, html: m.html, of: list.length, pick: "median" });
    }
  }
  // Layout outliers among meetings (design review pass 4, B3): the longest run of points without debate, and the longest h1.
  const meets = groups.get("meeting") ?? [];
  const pickBy = (type, why, score) => {
    let best = null;
    for (const p of meets) { const n = score(readFileSync(htmlFile(p.path), "utf8")); if (n > (best?.n ?? 0)) best = { ...p, n }; }
    if (best && !pages.some(x => x.path === best.path)) pages.push({ type, path: best.path, html: best.html, of: meets.length, pick: `${why}: ${best.n}` });
  };
  pickBy("meeting (quiet run)", "the longest run of points without debate", html => { let run = 0, max = 0; for (const m of html.matchAll(/class="row( quiet)?"/g)) { run = m[1] ? run + 1 : 0; max = Math.max(max, run); } return max; });
  pickBy("meeting (long title)", "the longest h1, in characters", html => (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").replace(/<[^>]+>/g, "").length);
  for (const [type] of KNOWN) if (!groups.has(type) && !OPTIONAL.has(type)) fail("page types", type, "sitemap", "missing", "no URL of this type in dist/sitemap.xml");
  // The sitemap leaves out the search page and the 404 page on purpose.
  if (existsSync(join(DIST, "sok", "index.html"))) {
    const q = pages.find(p => p.type === "topic")?.path.split("/")[2] || "budget";
    pages.push({ type: "sok", path: `/sok/?q=${encodeURIComponent(q)}`, html: sizeOf(join(DIST, "sok", "index.html")), of: 1, pick: "with a query, as the home search sends" });
  } else fail("page types", "/sok/", "dist", "missing", "dist/sok/index.html was not built");
  if (existsSync(join(DIST, "404.html"))) pages.push({ type: "404", path: "/finns-inte-matning/", html: sizeOf(join(DIST, "404.html")), of: 1, pick: "an unknown path" });
  else fail("page types", "/404.html", "dist", "missing", "dist/404.html was not built");
  const rank = t => (ORDER.includes(t) ? ORDER.indexOf(t) : ORDER.length);
  pages.sort((a, b) => rank(a.type) - rank(b.type) || a.type.localeCompare(b.type));
  return { pages, counts: Object.fromEntries([...groups].map(([t, l]) => [t, l.length])), meetings: (groups.get("meeting") ?? []).map(p => p.path) };
}

// ---------- 9. text asserts over every built HTML file ----------
const SP = "[\\s\\u00a0\\u202f]";
export const TEXT_ASSERTS = [
  { name: "1 möten", on: "text", re: new RegExp(`(?<!\\d${SP}?)(?<![\\d.,])1${SP}+möten(?!\\p{L})`, "u") },
  { name: "möte transkriberade", on: "text", re: new RegExp(`möte${SP}+transkriberade`, "u") },
  { name: "· 0 inlägg", on: "text", re: new RegExp(`·${SP}*0${SP}+inlägg`, "u") },
  { name: "0 debatter", on: "text", re: new RegExp(`(?<!\\d${SP}?)(?<![\\d.,])0${SP}+debatter`, "u") },
  // "§ 6</span> <span>6 Skattesats": the item number again at the start of its title (heading, contents, procedural line).
  { name: "repeated item number", on: "html", re: /(?:§[\s\u00a0]*|class="num">)(\d+[\w.]*)<\/span>\s*(?:<span[^>]*>)?\1(?!\d)/u },
  // An item the chair did not number ended its breadcrumb in a bare "Punkt" (design review 2026-12-03, pass 2).
  { name: "bare Punkt crumb", on: "html", re: /aria-current="page">Punkt</ },
  // An item published as "Punkt 8": the chair named it only by number (cold user's blocker 16, 3 Dec). Its title comes
  // from the chair's words, or from data/agenda-fixes.json.
  { name: "untitled item", on: "html", re: /<title>Punkt\s+\d+\s|class="title">Punkt\s+\d+</u },
  // Whisper's own tokens printed in a speech ("<|nospeech|> Varsågod Christofer Lundholm."; design review pass 4, B4).
  { name: "speech-recogniser token", on: "text", re: /<\|/u },
];
// What a page must have, by URL (design review 2026-12-03, pass 2, Småverk rule 10).
export const PAGE_ASSERTS = [
  { name: "pilot form without novalidate", test: (url, html) => url === "/bevakning/" && !/<form\b[^>]*\bid="pilot"[^>]*\bnovalidate\b|<form\b[^>]*\bnovalidate\b[^>]*\bid="pilot"/.test(html) },
  { name: "empty topic page without the ranked topics", test: (url, html) => /^\/amne\/[^/]+\/$/.test(url) && html.includes('class="empty"') && !html.includes('class="rank"') },
];
/** Motion timing lives in the duration tokens (--dur-*, --delay-*, --step*), which the reduced-motion guards govern.
 * A literal time anywhere else in the CSS is a duration they miss (design review 2026-12-03, pass 2). */
export function cssTimes(css) {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[\w-]+\s*:[^;}]*/g, " ");
  return [...body.matchAll(/(?<![\w.-])(?:\d*\.)?\d+m?s(?![\w-])/g)].map(m => body.slice(Math.max(0, m.index - 50), m.index + m[0].length + 10).replace(/\s+/g, " ").trim());
}
/** Spacing lives in the scale (--s-1 to --s-9, --section), so the rhythm of every page comes from one place (design
 * review 2026-12-03, pass 3, S1: 38 raw values from .05em to 4.5rem). A rem or px length in a margin, padding or gap
 * declaration is a finding; 0, auto, percentages, tokens and em values under .2em (nudges that scale with the text)
 * are not. The token block itself is custom properties, which this does not read. */
export function cssSpaces(css) {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  const out = [];
  for (const m of body.matchAll(/(?<=[{;]\s*)((?:scroll-)?(?:margin|padding)(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|(?:row-|column-|grid-)?gap)\s*:\s*([^;}]*)/g)) {
    const raw = [...m[2].matchAll(/(?<![\w.-])-?((?:\d*\.)?\d+)(rem|px|em)(?![\w-])/g)].filter(([, n, u]) => +n !== 0 && !(u === "em" && +n < 0.2));
    if (raw.length) out.push(`${m[1]}: ${m[2].trim()}`);
  }
  return out;
}
const toText = html => html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, "\u00a0").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else if (e.name.endsWith(".html")) yield p;
  }
}
/** Residents' names (design review 2026-12-03, pass 3, P1). /integritet/ promises that what the public says is not
 * published, yet a councillor's reply can name the resident who asked ("Om det var svar på din fråga, <namn>?"). On a
 * page that withholds a resident's turn, a capitalised word in the shown speech has to be part of a speaker's name on
 * the page or be in data/names-ok.json, where every place, organisation and person named in passing has been looked at
 * once. A word that starts a sentence counts only before a comma ("<namn>, tack för frågan"). A new word fails until
 * it is redacted (a rule in scripts/build-meetings.ts, or data/redact.json) or, being no resident's name, listed. */
export function residentNames(html, ok) {
  if (!html.includes("Inlägg från allmänheten publiceras inte")) return [];
  const known = new Set(ok);
  for (const m of html.matchAll(/<a class="who"[^>]*>([^<]+)<\/a>|data-pagefind-title="([^",]+)/g)) for (const w of (m[1] ?? m[2]).split(/[\s-]+/)) known.add(w);
  const found = new Map();
  for (const t of html.matchAll(/<div class="turn([^"]*)"[^>]*>([\s\S]*?)<\/div><\/div>/g)) {
    if (/(?:^|\s)hidden(?:\s|$)/.test(t[1])) continue;
    const say = toText(t[2].replace(/^[\s\S]*?<\/h3>/, "").replace(/<summary>[\s\S]*?<\/summary>|<span class="cont">[\s\S]*?<\/span>/g, "").replace(/<\/?(?:p|div|details)\b[^>]*>/g, "\n")).replace(/[ \t\u00a0]+/g, " ");
    for (const m of say.matchAll(/(?<=[^.!?…:\n] )(\p{Lu}\p{Ll}+)|(?<=^|[.!?…:] )(\p{Lu}\p{Ll}+)(?=,)/gmu)) {
      const w = m[1] ?? m[2];
      if (known.has(w) || found.has(w)) continue;
      found.set(w, say.slice(Math.max(0, m.index - 45), m.index + w.length + 25).replace(/\s+/g, " ").trim());
    }
  }
  return [...found].map(([word, context]) => ({ word, context }));
}
const NAMES_OK = "data/names-ok.json";
const RESIDENT = "a resident's name?";
const DEAD_LINK = "link to a speech that is not there";
// Every link to a page of the site has to reach a built page (cold-user round, 2026-12-03: all 25 names in every kommun's
// "Talare" list went to /kommun/undefined/politiker/…, and nothing here looked at links without a #t- anchor).
const DEAD_PAGE = "link to a page that is not there";
// The chair's words at the edge of a turn under a member's name: a hand-over phrase in its first 140 or last 220
// characters (design review pass 4, B7, and the cold-user check, 2026-12-03). Build 0fb79cd had 343 such turns. Cutting
// at sentences, and 28 reviewed cuts in data/chair-cuts.json, leave 6: members' own words in the chair's vocabulary
// ("Jag har begärt ordet.", "Vad kommer hända i den voteringen?"), each listed with its reason in data/chair-edges-ok.json.
// Any turn not on that list fails, and so does an entry that matches nothing.
const CHAIR_EDGE = "the chair's words at the edge of a member's turn";
const CHAIR_EDGES_OK = "data/chair-edges-ok.json";
const CHAIR_WORDS = [/varsågod/i, /har begärt ordet/i, /går ordet (?:vidare )?till/i, /kan vi (?:då )?(?:besluta|anse)/i, /replikskifte/i, /går vi (?:vidare )?till talarlistan/i, /jag finner (?:där |då |därmed |nu )?att/i, /\b(?:ger|lämnar) (?:jag |vi )?(?:över )?ordet (?:först |nu |då |vidare )?till/i, /\bsvarar gör\b/i, /votering/i, /därefter [A-ZÅÄÖ][a-zåäöé]+ [A-ZÅÄÖ]/,
  // The wider grammar (design review pass 5, B7): replik calls, the list running out, adjourning, moving to an item, the decision.
  /replik (?:begärd|begärt) (?:av|från)|(?:har|med) replik på|får replik\b|vilka repliker|begär(?:t|s)? (?:replik|genmäle)/iu,
  /(?:ingen|inga|inget|inte (?:fler|några))(?: fler| mer| ytterligare| nyttigare)?(?: talare)? på talarlistan|näste? (?:man|talare|person) på talarlistan|första (?:person|talare) på talarlistan|går vi vidare på talarlistan/iu,
  /ajourner\p{L}*|bryta för (?:fika|kaffe)|fikan har kommit/iu,
  /(?:^|[.!?¶] )(?:och )?(?:då |nu )?(?:går|gå|tar) (?:vi )?(?:vidare )?(?:till )?(?:punkt|ärende)(?: nummer)? \d+/iu,
  /kan vi (?:då )?(?:med [^.?!]{1,30} )?(?:besluta|anse)|är det (?:då )?fullmäktiges mening|kan (?:då )?fullmäktige (?:också )?(?:besluta|fastställa)|frågar (?:jag )?fullmäktige|debatten (?:är )?(?:därmed )?avslutad|avslutar vi debatten|klubbar vi/iu,
  // The cold user's phrasings (re-check of 2ca0a7c, 2026-12-03).
  /\b[Dd]å får (?:du|\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)?) (?:sin (?:andra |första |tredje |sista )?|en |ingen )?replik/u,
  /\bhar (?:då )?(?:\p{Lu}\p{Ll}+[ ,]+(?:och )?){1,6}begärt ordet/u,
  /kommer ordet att gå till|göra sig redo|nästa anmälda talare|lämnar jag (?:över )?ordet till/iu,
  /talarlistan,? (?:är |var )?tom\b|(?:är|var) talarlistan tom|redo att gå till beslut|kan vi (?:därmed |då )?avsluta (?:överläggningen|debatten)|propositionen godtas/iu,
  /(?:^|[.!?¶] )(?:och )?(?:då )?beslutar (?:då )?(?:kommun)?fullmäktige\b/iu,
  /\bvarsol\b|häng kvar/iu, /(?:^|[.!?] )(?:och )?(?:då )?(?:inget|ingen) (?:mer |fler )?(?:genmäle|replik)\b/iu,
  // Calls the chair's thanks were followed by (design review pass 6, B7).
  /välkomnar (?:vi|jag|du)(?: upp| fram)? \p{Lu}/u, /genmäle (?:är )?begärt/iu, /dags för \p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)+/u];
// Three structural checks next to the phrases (design review pass 6, B7): the turn's own speaker thanked by name in its last
// 160 characters ("… Tack för det Roger Jönsson, Socialdemokraterna. Då välkomnar vi …": 61 turns on 39bcd87); a call to
// its own speaker in the first 200; a named turn of 20 words or fewer that is procedure ("Då är det replikrätt avslutat.").
const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const thanksOwn = first => new RegExp(`(?:^|[.!?¶] )(?:(?:så|och|ja|okej|då),? )?tack(?:ar)?(?: så mycket| för det)*,? ${esc(first)}(?![\\p{L}])`, "iu");
const callOwn = first => new RegExp(`(?:varsågo\\p{L}*|ordet (?:\\p{L}+ ){0,2}till|välkomnar (?:vi|jag|du)(?: upp| fram)?|(?:replik|genmäle) (?:är |har )?(?:begärd|begärt|begärts) (?:av|från)|dags för),? (?:\\p{L}+ ){0,2}?${esc(first)}(?![\\p{L}])`, "iu");
const SHORT_PROCEDURE = /talarlistan|replik|genmäle|nästa punkt|\bpaus\b|justera|ordet går/iu;
// A member's words in the chair's turn (design review pass 5, B8): after the first call in a turn shown as "Ordföranden och
// övrigt", 12 words or more that hold what a member says and the chair does not. True exceptions (a chair who speaks to the
// matter) go on data/chair-edges-ok.json under "chairTurns", with the reason.
const CHAIR_MEMBER = "a member's words in the chair's turn";
const SPEECH_OPENS = /^(?:(?:ja|jo|nej|okej|men),?\s+)?(?:tack\p{L}*,?\s+(?:så mycket,?\s+)?(?:fru |herr )?(?:ordförande|presidi\p{L}*)|(?:fru |herr )?ordförande\b|ärade|presidi|bästa|kära|god (?:kväll|morgon|eftermiddag)|hej)/iu;
const CALL = /varsågo\p{L}*|\bordet\b|begär\p{L}*|replik|genmäle|välkommen (?:fram|upp)/iu;
// Only what a member says of their own: the chair's vote propositions ("Bifall till motionen är nej.") and summaries ("Ida
// Friberg som yrkar bifall till motionen") are the chair's.
const MEMBER_SAYS = /\b(?:jag|vi) (?:yrkar|vill (?:yrka|börja|bara|också|säga)|tycker|anser|menar|föreslår)\b|(?:^|[.!?] )(?:och |så )?yrka(?:r)? (?:bifall|avslag|återremiss)/iu;
// The meeting's opening inside a debate (design review pass 5, B9: Arboga's tertial report opened with the welcome and the
// roll call): a debate page whose first turn opens with it, unless the item is the opening itself.
const OPENING_IN_DEBATE = "the meeting's opening inside a debate";
const MEETING_OPENING = /välkomna? till (?:dagens |kvällens |vårt |detta )?(?:sammanträde|möte)|vi börjar (?:nu )?med upprop/i;
const OPENING_ITEM = /^(?:inledning|hela mötet)$|öppna\p{L}*|upprop|mötets/iu;
/** The text checks over built pages ({ url, html }), the stylesheet and the names list. Also finds the page for the INP
 * stand-in: the largest built page with a "Läs hela inlägget" summary. */
export function textHits(pages, css, namesOk = {}, chairOk = {}, memberOk = {}) {
  const hits = Object.fromEntries([...TEXT_ASSERTS, ...PAGE_ASSERTS, { name: RESIDENT }, { name: DEAD_LINK }, { name: DEAD_PAGE }, { name: CHAIR_EDGE }, { name: CHAIR_MEMBER }, { name: OPENING_IN_DEBATE }].map(a => [a.name, []]));
  const memberSeen = new Set();
  const ids = new Map(), maps = new Map(), links = [], pageLinks = [], edges = [];
  let files = 0, inpPage = null, inpSize = -1;
  for (const { url, html } of pages) {
    files++;
    const text = toText(html);
    if (html.length > inpSize && html.includes("Läs hela inlägget")) { inpPage = url; inpSize = html.length; }
    for (const a of TEXT_ASSERTS) {
      const src = a.on === "html" ? html : text;
      const m = a.re.exec(src);
      if (m) hits[a.name].push({ page: url, context: src.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, " ").trim() });
    }
    for (const a of PAGE_ASSERTS) if (a.test(url, html)) hits[a.name].push({ page: url, context: a.name });
    for (const n of residentNames(html, [...(namesOk.words ?? []), ...(namesOk.pages?.[url] ?? [])])) hits[RESIDENT].push({ page: url, context: `name? ${n.word}, in "${n.context}"` });
    // Every #t- link has to land on its speech: on the page it names, or on the part that page's #items map sends it to
    // (design review 2026-12-03, pass 3, D1: 47 links went nowhere).
    ids.set(url, new Set(Array.from(html.matchAll(/\sid="([^"]+)"/g), m => m[1])));
    const map = /<script type="application\/json" id="items">([\s\S]*?)<\/script>/.exec(html);
    if (map) try { maps.set(url, JSON.parse(map[1])); } catch { hits[DEAD_LINK].push({ page: url, context: "its #items map is not JSON" }); }
    let first = true;
    for (const m of html.matchAll(/<div class="turn([^"]*)"[^>]*data-pagefind-title="([^"]*)"[^>]*>[\s\S]*?<div class="say">([\s\S]*?)<\/div><\/div>/g)) {
      const say = toText(m[3].replace(/<summary>[\s\S]*?<\/summary>/g, " ").replace(/<span class="cont">[^<]*<\/span>/g, "")).replace(/\s+/g, " ").trim();
      if (first && /^\/kommun\/[^/]+\/\d{4}-\d{2}-\d{2}\/[^/]+\/$/.test(url)) {
        const h1 = toText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim();
        const o = MEETING_OPENING.exec(say.slice(0, 400));
        if (o && !OPENING_ITEM.test(h1)) hits[OPENING_IN_DEBATE].push({ page: url, context: `"${h1}" opens with "${say.slice(Math.max(0, o.index - 30), o.index + o[0].length + 30)}"` });
      }
      first = false;
      if (/\bchair\b/.test(m[1])) {
        const ss = say.match(/[^.!?]+[.!?]*/g) ?? [], k = ss.findIndex(x => CALL.test(x)), rest = k < 0 ? "" : ss.slice(k + 1).join(" ").trim();
        const words = (rest.match(/\p{L}+/gu) ?? []).length, mm = MEMBER_SAYS.exec(rest), key = `${url} ${toText(m[2])}`;
        if (words >= 12 && mm) { if (memberOk[key]) memberSeen.add(key); else hits[CHAIR_MEMBER].push({ page: url, context: `${toText(m[2])}: "${ss[k].trim().slice(0, 60)}" then "${rest.slice(Math.max(0, mm.index - 50), mm.index + 60)}"` }); }
      }
      // A turn without a name is a member's statement when it opens like a speech ("Ordförande, ledamöter …").
      if (/\b(?:chair|hidden)\b/.test(m[1]) || (/\bunnamed\b/.test(m[1]) && !SPEECH_OPENS.test(say))) continue;
      const head = say.slice(0, 140), tail = say.slice(-220), re = CHAIR_WORDS.find(r => r.test(head) || r.test(tail));
      const fn = toText(m[2]).split(/[\s,(]/)[0], named = !/\bunnamed\b/.test(m[1]) && fn.length >= 2;
      let why = re ? (re.test(head) ? head.slice(0, 110) + "…" : "…" + tail.slice(-110)) : "";
      if (!why && named && thanksOwn(fn).test(say.slice(-160))) why = "thanks to its own speaker: …" + say.slice(-110);
      if (!why && named && callOwn(fn).test(say.slice(0, 200))) why = "a call to its own speaker: " + say.slice(0, 110) + "…";
      if (!why && named && (say.match(/\p{L}+/gu) ?? []).length <= 20 && SHORT_PROCEDURE.test(say)) why = "a short turn of procedure: " + say;
      if (why) edges.push({ page: url, key: `${url} ${toText(m[2])}`, context: `${toText(m[2])}: ${why}` });
    }
    for (const m of html.matchAll(/<a\b[^>]*?\shref="(\/[^"#?]*)[^"]*"/g)) if (/\/$|\.html$/.test(m[1]) && !m[1].startsWith("/api/")) pageLinks.push({ from: url, path: m[1] });
    for (const m of html.matchAll(/<a\b[^>]*?\shref="([^"]*#t-\d+)"[^>]*>([\s\S]*?)<\/a>/g)) links.push({ from: url, href: m[1], label: toText(m[2]).replace(/\s+/g, " ").trim().slice(0, 50) });
  }
  for (const l of links) {
    const [path0, id] = l.href.split("#");
    if (path0 && !path0.startsWith("/")) continue;
    const path = path0 || l.from;
    if (ids.get(path)?.has(id)) continue;
    const t = Number(id.slice(2)), fw = maps.get(path)?.find(r => t >= r[0] && t < r[1]);
    if (fw && ids.get(fw[2])?.has(id)) continue;
    hits[DEAD_LINK].push({ page: l.from, context: `${l.href} ("${l.label}"): ${!ids.has(path) ? "no such page" : fw ? `the #items map sends it to ${fw[2]}, which has no ${id}` : `no ${id} on that page`}` });
  }
  const deadPages = new Map();
  for (const l of pageLinks) if (!ids.has(l.path)) { if (!deadPages.has(l.path)) deadPages.set(l.path, []); deadPages.get(l.path).push(l.from); }
  for (const [path, from] of deadPages) hits[DEAD_PAGE].push({ page: from[0], context: `${path}: no such page, linked from ${from.length} page${from.length > 1 ? "s" : ""}` });
  const listed = { own: 0, chair: 0, known: 0 }, seen = new Set();
  for (const e of edges) {
    const ok = chairOk[e.key];
    if (ok) { listed[ok.kind] = (listed[ok.kind] ?? 0) + 1; seen.add(e.key); } else hits[CHAIR_EDGE].push({ page: e.page, context: e.context });
  }
  for (const k of Object.keys(memberOk)) if (!memberSeen.has(k)) hits[CHAIR_MEMBER].push({ page: k.slice(0, k.indexOf(" ")), context: `listed in ${CHAIR_EDGES_OK} under chairTurns but no longer found: ${k.slice(k.indexOf(" ") + 1)}` });
  for (const k of Object.keys(chairOk)) if (!seen.has(k)) hits[CHAIR_EDGE].push({ page: k.slice(0, k.indexOf(" ")), context: `listed in ${CHAIR_EDGES_OK} but no longer found: ${k.slice(k.indexOf(" ") + 1)}` });
  hits["time outside the duration tokens"] = css == null ? [] : cssTimes(css).map(context => ({ page: "/assets/style.css", context }));
  hits["space outside the spacing tokens"] = css == null ? [] : cssSpaces(css).map(context => ({ page: "/assets/style.css", context }));
  return { files, hits, inpPage, chairEdges: { found: edges.length, listed } };
}
function* builtPages() {
  for (const f of walk(DIST)) yield { url: "/" + f.slice(DIST.length + 1).replace(/\\/g, "/").replace(/index\.html$/, ""), html: readFileSync(f, "utf8") };
}
/** One "text" failure per check that found something. */
function textReport(hits, show = 3) {
  for (const [name, list] of Object.entries(hits)) {
    if (!list.length) continue;
    // Hits on one page name that page (two plants on /selftest/ordf/ were reported as "2 pages", so the self-test missed both).
    const pages = [...new Set(list.map(h => h.page))];
    const shown = list.slice(0, show).map(h => `${h.page}: "${h.context}"`).join(" | ");
    fail("text", pages.length === 1 ? pages[0] : `${pages.length} pages`, "built HTML", `"${name}" found`, shown + (list.length > show ? ` | and ${list.length - show} more in measure.json` : ""));
  }
}
export function textAsserts() {
  const cssFile = join(DIST, "assets", "style.css");
  const okFile = existsSync(CHAIR_EDGES_OK) ? JSON.parse(readFileSync(CHAIR_EDGES_OK, "utf8")) : {};
  const r = textHits(builtPages(), existsSync(cssFile) ? readFileSync(cssFile, "utf8") : null, existsSync(NAMES_OK) ? JSON.parse(readFileSync(NAMES_OK, "utf8")) : {}, okFile.turns ?? {}, okFile.chairTurns ?? {});
  textReport(r.hits);
  return r;
}

// ---------- in-page code: serialized into the browser, so no references to anything outside ----------
/** Runs before the page's own scripts: layout shifts, LCP, animations, and when load fired. */
export function initProbe() {
  if (window.__m) return;
  const path = el => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      let i = 1;
      for (let s = e.previousElementSibling; s; s = s.previousElementSibling) i++;
      parts.unshift(e.tagName.toLowerCase() + ":nth-child(" + i + ")");
    }
    return parts.join(">");
  };
  const describe = el => {
    if (!el || el.nodeType !== 1) return el && el.nodeType === 3 ? "#text" : String(el);
    const cls = typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    const text = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + cls + (text ? ` "${text}"` : "");
  };
  const state = (el, pseudo) => {
    if (!el) return null;
    const s = getComputedStyle(el, pseudo || null);
    return { opacity: s.opacity, transform: s.transform, translate: s.translate, scale: s.scale, rotate: s.rotate, visibility: s.visibility, clipPath: s.clipPath };
  };
  const anim = a => ({ name: a.animationName || a.transitionProperty || a.id || a.constructor.name, state: a.playState, el: describe(a.effect && a.effect.target) + ((a.effect && a.effect.pseudoElement) || "") });
  const m = (window.__m = { cls: 0, clsChrome: 0, shifts: [], fcp: null, lcp: null, anim: [], animEls: [], loadAt: null, atLoad: [] });
  window.__mh = { path, describe, state, anim };
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (e.name === "first-contentful-paint") m.fcp = Math.round(e.startTime);
    }).observe({ type: "paint", buffered: true });
  } catch (e) { m.fcpError = String(e); }
  // Chrome marks shifts in the 500 ms after a viewport change as "after input", and phone emulation changes the
  // viewport while the page loads, so early shifts at 390 and 320 came out as CLS 0 while the same shifts counted at
  // 1366 (Lighthouse ignores the flag for this reason too). The runner gives no input before it reads CLS, so every
  // shift counts; clsChrome is what the web-vitals library would report from the same entries.
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) {
        m.cls += e.value;
        if (!e.hadRecentInput) m.clsChrome += e.value;
        if (m.shifts.length < 8) m.shifts.push({ t: Math.round(e.startTime), value: +e.value.toFixed(4), flagged: e.hadRecentInput || undefined, nodes: (e.sources || []).slice(0, 3).map(s => describe(s.node)) });
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch (e) { m.clsError = String(e); }
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) m.lcp = { t: Math.round(e.startTime), size: e.size, el: describe(e.element), url: e.url || "" };
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (e) { m.lcpError = String(e); }
  const onAnim = e => {
    m.anim.push({ type: e.type, name: e.animationName || e.propertyName, el: describe(e.target) + (e.pseudoElement || ""), t: Math.round(performance.now()) });
    m.animEls.push({ el: e.target, pseudo: e.pseudoElement || null, name: e.animationName || e.propertyName });
  };
  addEventListener("animationstart", onAnim, true);
  addEventListener("transitionrun", onAnim, true);
  addEventListener("load", () => {
    m.loadAt = performance.now();
    m.atLoad = document.getAnimations().filter(a => a.playState === "running" || a.pending).map(anim);
  });
}

/** Sideways scroll at the given viewport width, and where the overflow starts, outside any scroll box: a box that
 * sticks out while its parent does not, or text wider than its box (a long compound word). A phone browser may
 * widen the layout viewport to fit such a page instead of scrolling, so a wider innerWidth counts too. */
export function sideways(width) {
  const se = document.scrollingElement || document.documentElement;
  const scrollWidth = Math.max(se.scrollWidth, document.body ? document.body.scrollWidth : 0);
  const x0 = scrollX, y0 = scrollY;
  scrollTo(100000, y0);
  const moved = Math.max(scrollX, se.scrollLeft);
  scrollTo(x0, y0);
  const bad = scrollWidth > width + 1 || innerWidth > width + 1 || moved > 0;
  const limit = width + 1;
  const describe = el => (window.__mh ? window.__mh.describe(el) : el.tagName);
  const right = el => el.getBoundingClientRect().right + scrollX;
  const textOut = el => getComputedStyle(el).overflowX === "visible" && el.scrollWidth > el.clientWidth + 1 && el.getBoundingClientRect().left + scrollX + el.scrollWidth > limit;
  const clipped = el => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return true; return false; };
  const culprits = [];
  if (bad) for (const el of document.body.querySelectorAll("*")) {
    // Inside a closed <details> Chrome still lays content out when asked, but it is not drawn and cannot widen the page.
    if (el.checkVisibility && !el.checkVisibility()) continue;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    const p = el.parentElement;
    const box = r.right + scrollX > limit && !(p && p !== document.body && right(p) > limit);
    const text = !box && r.right + scrollX <= limit && textOut(el) && ![...el.children].some(c => right(c) > limit || textOut(c));
    if ((!box && !text) || clipped(el)) continue;
    culprits.push(describe(el) + (box ? ` to ${Math.round(r.right + scrollX)} px` : `: text ${el.scrollWidth} px wide in a ${el.clientWidth} px box`));
    if (culprits.length >= 4) break;
  }
  return { sideways: bad, scrollWidth, innerWidth, moved, zoom: window.visualViewport ? visualViewport.scale : 1, culprits };
}

/** Colours that show which theme is on; the toggle must give the same as the system setting. */
export function palette() {
  const cs = (el, p) => (el ? getComputedStyle(el).getPropertyValue(p) : null);
  const top = document.querySelector("body > header") || document.querySelector("header") || document.body;
  const link = document.querySelector("main a[href]:not(.chip):not(.btn)") || document.querySelector("a[href]");
  return { theme: document.documentElement.dataset.theme || null, scheme: cs(document.documentElement, "color-scheme"), bg: cs(document.body, "background-color"), ink: cs(document.body, "color"), header: cs(top, "background-color"), line: cs(top, "border-bottom-color"), link: cs(link, "color") };
}

/** Links, buttons and inputs under min px in their smaller dimension, unless they sit inside running text: shown
 * inline in a block that also holds at least two words outside any control. A link alone in an li, a div or a
 * line with only a count after it is a target and must be min px. A stretched ::before/::after (inset 0) counts
 * as the box it covers, an input as the bigger of itself and its label, a link broken over lines by its biggest
 * line. Skips what is hidden, off the canvas until focused (the skip link) or 1 px screen-reader text. */
export function smallTargets(min = 44) {
  const CONTROL = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"]';
  const shown = el => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0);
  const words = s => (s.match(/\p{L}+/gu) || []).length;
  const side = d => Math.min(d.w, d.h);
  const name = el => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/)[0] : "");
  const out = [];
  for (const el of document.querySelectorAll(CONTROL)) {
    const st = getComputedStyle(el);
    if (st.display === "none" || st.visibility !== "visible" || st.pointerEvents === "none") continue;
    const rects = [...el.getClientRects()].filter(r => r.width > 0 && r.height > 0);
    if (!rects.length) continue;
    const box = el.getBoundingClientRect();
    if (box.right + scrollX <= 0 || box.bottom + scrollY <= 0 || (box.width <= 1 && box.height <= 1)) continue;
    if (st.display === "inline") {
      // Chrome lays out a closed <details> when asked, so a control in one is measured as it will be once opened;
      // its running text is hidden with it and counts too, if it is laid out (not display: none) (design review pass 3).
      const open = shown(el);
      let block = el.parentElement;
      while (block && /^(inline|contents)$/.test(getComputedStyle(block).display)) block = block.parentElement;
      let n = 0;
      if (block) {
        const tw = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        for (let t = tw.nextNode(); t && n < 2; t = tw.nextNode()) if (!t.parentElement.closest(CONTROL) && (open ? shown(t.parentElement) : t.parentElement.getClientRects().length > 0)) n += words(t.data);
      }
      if (n >= 2) continue;
    }
    let best = { w: 0, h: 0 };
    const take = r => { if (Math.min(r.width, r.height) > side(best)) best = { w: r.width, h: r.height }; };
    rects.forEach(take);
    for (const pseudo of ["::before", "::after"]) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content === "none" || ps.content === "normal" || ps.position !== "absolute") continue;
      if (![ps.top, ps.right, ps.bottom, ps.left].every(v => v === "0px")) continue;
      const cb = st.position !== "static" ? el : el.offsetParent;
      if (cb) take(cb.getBoundingClientRect());
    }
    if (el.matches("input, select, textarea")) {
      const label = el.closest("label") || (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
      if (label) take(label.getBoundingClientRect());
    }
    if (side(best) >= min - 0.05) continue;
    out.push({ el: (el.parentElement ? name(el.parentElement) + " > " : "") + name(el), w: Math.round(best.w * 10) / 10, h: Math.round(best.h * 10) / 10, text: (el.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name") || "").replace(/\s+/g, " ").trim().slice(0, 40) });
  }
  return out;
}
export const fmtTarget = t => `${t.el} ${Math.round(t.w)}x${Math.round(t.h)} "${t.text}"`;
/** UiStandard: no two interactive hit rectangles may overlap (the 2026-09-21 key-wipe bug); WCAG 2.2 2.5.8 counts only
 * the part of a target no other target covers (design review 2026-12-03, pass 3, T1). Compares line fragments, so a
 * link that wraps is not one big box over its neighbours. */
export function overlaps(min = 1) {
  const CONTROL = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
  const els = [...document.querySelectorAll(CONTROL)].filter(el => el.checkVisibility() && !el.closest("[inert]"));
  const frags = els.map(el => [...el.getClientRects()].filter(r => r.width > 1 && r.height > 1));
  const name = el => (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
  const out = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
    let hit = null;
    for (const a of frags[i]) {
      for (const b of frags[j]) {
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > min && y > min) { hit = { x: Math.round(x), y: Math.round(y * 10) / 10 }; break; }
      }
      if (hit) break;
    }
    if (hit) out.push({ a: name(els[i]), b: name(els[j]), ...hit });
  }
  return out;
}
/** UiStandard "No empty side" (A, 2026-12-03; design review pass 3, E1), at 1366 and 1920. Ink is the text, controls,
 * media and data bars in main, measured against the header's container. A sticky element counts down to the end of the
 * block it sticks in, since it stays on screen there. Read in bands of 120 px, a side left empty by more than
 * max(320 px, 30% of the container) for 360 px or more is a finding (Qa.ts's thresholds). */
export function emptySide() {
  const wrap = document.querySelector("header .wrap") || document.querySelector(".wrap");
  if (!wrap) return [];
  const cs = getComputedStyle(wrap), wb = wrap.getBoundingClientRect();
  const cL = wb.left + parseFloat(cs.paddingLeft), cR = wb.right - parseFloat(cs.paddingRight);
  const root = document.querySelector("main") || document.body;
  const sticky = [...root.querySelectorAll("*")].filter(el => el.parentElement && getComputedStyle(el).position === "sticky");
  const ink = [];
  const add = (b, el) => {
    if (!(b.width > 1 && b.right > 0)) return; // right > 0 drops off-canvas text such as a parked skip link
    const s = sticky.find(s => s.contains(el));
    ink.push([b.left, b.right, b.top + scrollY, Math.max(b.bottom, s ? s.parentElement.getBoundingClientRect().bottom : 0) + scrollY]);
  };
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest("[hidden], script, style") || !el.checkVisibility()) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const b of r.getClientRects()) add(b, el);
  }
  for (const el of root.querySelectorAll('input, textarea, button, select, img, svg, canvas, video, [role="img"], [style*="--w"]')) if (el.checkVisibility()) add(el.getBoundingClientRect(), el);
  const H = document.documentElement.scrollHeight, band = 120, minGap = Math.max(320, 0.3 * (cR - cL));
  const runs = []; let cur = null;
  for (let y = 0; y < H; y += band) {
    const inb = ink.filter(r => r[3] > y && r[2] < y + band);
    if (!inb.length) { if (cur) runs.push(cur); cur = null; continue; }
    const gapR = cR - Math.max(...inb.map(r => r[1])), gapL = Math.min(...inb.map(r => r[0])) - cL;
    if (gapR > minGap || gapL > minGap) {
      const side = gapR > minGap ? "right" : "left", g = Math.round(Math.max(gapR, gapL));
      if (cur && cur.side === side) { cur.y1 = y + band; cur.gap = Math.min(cur.gap, g); }
      else { if (cur) runs.push(cur); cur = { side, y0: y, y1: y + band, gap: g }; }
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs.filter(r => r.y1 - r.y0 >= 360);
}

/** The share of the first screen, in percent of its height, where nothing is drawn: no text, field, picture or bar. Lines
 * and boxes within 6 px of each other count as one block (design review pass 5, B10: the empty /sok/ was a field over 70%
 * blank ground at 1920 × 1080). */
export function blankShare() {
  const H = innerHeight, ink = [];
  const add = b => { if (b.width > 1 && b.height > 0 && b.bottom > 0 && b.top < H) ink.push([Math.max(0, b.top - 6), Math.min(H, b.bottom + 6)]); };
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    if (!el || el.closest("[hidden], script, style") || !el.checkVisibility()) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const b of r.getClientRects()) add(b);
  }
  for (const el of document.body.querySelectorAll('input, textarea, button, select, img, svg, canvas, video, [role="img"], [style*="--w"]')) if (el.checkVisibility()) add(el.getBoundingClientRect());
  let blank = 0;
  for (let y = 0; y < H; y += 4) if (!ink.some(([a, b]) => a < y + 4 && b > y)) blank += 4;
  return Math.round(100 * Math.min(blank, H) / H);
}

/** Elements drawn while they carry `hidden`: a display rule in the CSS beats the attribute (design review pass 4, B6: an
 * empty, tinted kommun note under the search field). */
export function hiddenDrawn() {
  return [...document.querySelectorAll("[hidden]")].filter(e => e.checkVisibility()).slice(0, 8).map(e => {
    const b = e.getBoundingClientRect(), cls = typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).join(".") : "";
    return `${e.tagName.toLowerCase()}${cls} ${Math.round(b.width)}x${Math.round(b.height)} "${(e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40)}"`;
  });
}
/** Page ground under the footer: how far its bottom is above the end of the page or of the window, whichever is lower
 * (A, 28 Oct 2026: no empty space at the bottom of a big screen; design review pass 4, B2). Null without a footer. */
export function footerGap() {
  const f = document.querySelector("body > footer, body > .foot");
  if (!f || !f.checkVisibility()) return null;
  return Math.round(Math.max(innerHeight, document.documentElement.scrollHeight) - (f.getBoundingClientRect().bottom + scrollY));
}
/** Columns side by side start level: the first drawn element of the main column and of the column beside it share their
 * top edge (design review pass 4, B5: the contents rail 32 px above the h1). "Drawn" is the first element down the chain of
 * first children that has text of its own, a box (padding, border or fill) or is media or a control. */
export function topEdges(tol = 4) {
  const name = e => e.tagName.toLowerCase() + (typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const first = el => {
    for (let e = el; e; e = [...e.children].find(c => c.checkVisibility())) {
      const cs = getComputedStyle(e);
      if ([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return e;
      if (parseFloat(cs.paddingTop) > 0 || parseFloat(cs.borderTopWidth) > 0 || cs.backgroundColor !== "rgba(0, 0, 0, 0)" || /^(img|svg|canvas|video|input|button|select|textarea)$/.test(e.tagName.toLowerCase())) return e;
    }
    return el;
  };
  const out = [];
  for (const g of document.querySelectorAll(".item-body:not(.solo)")) {
    const kids = [...g.children].filter(c => c.checkVisibility());
    if (kids.length < 2) continue;
    const main = kids[0], right = main.getBoundingClientRect().right;
    const side = kids.find(c => c !== main && c.getBoundingClientRect().left >= right - 1);
    if (!side) continue;
    const a = first(main), b = first(side), dy = Math.round(b.getBoundingClientRect().top - a.getBoundingClientRect().top);
    if (Math.abs(dy) > tol) out.push({ a: name(a), b: name(b), dy });
  }
  return out;
}

/** Full motion: what animates around load, and the state each finite animation ends in. */
export async function motionFinals() {
  const h = window.__mh, m = window.__m;
  const seen = new Map();
  const add = (el, pseudo, name, infinite) => {
    if (!el || el.nodeType !== 1) return;
    const key = h.path(el) + (pseudo || "");
    if (seen.has(key)) { seen.get(key).infinite ||= infinite; return; }
    seen.set(key, { el, path: h.path(el), pseudo: pseudo || null, name, infinite, desc: h.describe(el) + (pseudo || "") });
  };
  const anims = document.getAnimations();
  const endless = a => !!a.effect && a.effect.getComputedTiming().endTime === Infinity;
  for (const a of anims) add(a.effect && a.effect.target, a.effect && a.effect.pseudoElement, a.animationName || a.transitionProperty || a.id || "animation", endless(a));
  for (const e of m.animEls) add(e.el, e.pseudo, e.name, false);
  await Promise.race([Promise.all(anims.filter(a => !endless(a)).map(a => a.finished.catch(() => null))), new Promise(r => setTimeout(r, 5000))]);
  // A long stagger can outlast the wait (Ystad's six-hour debate: 243 bars, some at scaleX 0.998 after 5 s). Jump
  // those to their end, so the recorded state is where full motion ends and not where it happened to be.
  for (const a of anims) if (!endless(a) && a.playState !== "finished") try { a.finish(); } catch { /* not finishable */ }
  return [...seen.values()].map(t => ({ path: t.path, pseudo: t.pseudo, name: t.name, infinite: t.infinite, desc: t.desc, state: t.infinite ? null : h.state(t.el, t.pseudo) }));
}

/** Reduced motion: anything running at or after load, elements not in the state the full-motion view ends in,
 * and text or pictures held invisible at rest (opacity 0, or scaled to nothing). */
export function reducedCheck(finals) {
  const h = window.__mh, m = window.__m;
  const after = m.anim.filter(a => m.loadAt !== null && a.t >= m.loadAt - 1);
  const running = document.getAnimations().filter(a => a.playState === "running" || a.pending).map(h.anim);
  // Compared as drawn, not as written: an animation that ends at scaleX(1) or inset(0 0% 0 0) leaves the same
  // picture as "none", which is where reduced motion rests (the first run on main flagged 243 such bars).
  const zero = s => s.trim().split(/\s+/).every(x => parseFloat(x) === 0);
  const drawn = (k, v) => {
    if (v == null) return v;
    v = String(v).trim();
    if (k === "transform") {
      const mm = /^matrix(3d)?\(([^)]+)\)$/.exec(v);
      if (!mm) return v;
      const n = mm[2].split(",").map(Number), id = mm[1] ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : [1, 0, 0, 1, 0, 0];
      return id.every((x, i) => Math.abs(n[i] - x) < 1e-3) ? "none" : n.map(x => Math.round(x * 1000) / 1000).join(",");
    }
    if (k === "clipPath") {
      const ins = /^inset\((.*)\)$/.exec(v);
      if (!ins) return v;
      const [box, round] = ins[1].split(/\s+round\s+/);
      return zero(box) && (!round || zero(round.replace(/\//g, " "))) ? "none" : v;
    }
    if (k === "translate") return zero(v.replace(/none/, "0")) ? "none" : v;
    if (k === "scale") return v === "none" || v.split(/\s+/).every(x => parseFloat(x) === 1) ? "none" : v;
    if (k === "rotate") return v === "none" || /^0(deg|rad|turn)?$/.test(v) ? "none" : v;
    if (k === "opacity") return String(Math.round(parseFloat(v) * 100) / 100);
    return v;
  };
  const notFinal = [];
  for (const t of finals || []) {
    if (t.infinite || !t.state) continue;
    const el = document.querySelector(t.path);
    if (!el) continue;
    const now = h.state(el, t.pseudo);
    for (const k of Object.keys(t.state)) if (drawn(k, now[k]) !== drawn(k, t.state[k])) { notFinal.push({ el: t.desc, prop: k, now: now[k], final: t.state[k] }); break; }
  }
  const collapsed = v => { const mm = /^matrix\(([^)]+)\)$/.exec(v); if (!mm) return false; const [a, b, c, d] = mm[1].split(",").map(Number); return Math.hypot(a, b) < 0.01 || Math.hypot(c, d) < 0.01; };
  const hidden = [];
  for (const el of document.body.querySelectorAll("*")) {
    const st = getComputedStyle(el);
    if (st.display === "none" || st.visibility !== "visible") continue;
    if (!(parseFloat(st.opacity) <= 0.01 || collapsed(st.transform))) continue;
    if (!(el.textContent || "").trim() && !el.matches("img, svg, canvas, video, [role=img]")) continue;
    if (st.pointerEvents === "none" || el.closest("[aria-hidden=true]")) continue; // hidden on purpose, not mid-animation
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    hidden.push({ el: h.describe(el), opacity: st.opacity, transform: st.transform });
    if (hidden.length >= 5) break;
  }
  return { atLoad: m.atLoad, after, running, notFinal, hidden };
}

// ---------- browser runs ----------
/** 10. Console errors, page errors, failed requests and HTTP errors on one page (the 404 page's own 404 is expected). */
function watch(page, url, expect404) {
  const list = [];
  let on = true;
  const short = u => u.replace(/^https?:\/\/[^/]+/, "");
  page.on("console", m => {
    if (!on || m.type() !== "error") return;
    if (expect404 && /status of 404/.test(m.text()) && (m.location()?.url ?? "") === url) return;
    list.push("console error: " + m.text().replace(/https?:\/\/[^/\s]+/g, "").slice(0, 200));
  });
  page.on("pageerror", e => { if (on) list.push("page error: " + String(e?.message ?? e).slice(0, 200)); });
  page.on("requestfailed", r => { if (on) list.push(`request failed (${r.failure()?.errorText ?? "?"}): ${short(r.url())}`); });
  page.on("response", r => {
    if (!on || r.status() < 400) return;
    if (expect404 && r.status() === 404 && r.request().isNavigationRequest()) return;
    list.push(`HTTP ${r.status()}: ${short(r.url())}`);
  });
  return { list, stop: () => { on = false; } };
}

const contextOptions = v => ({
  viewport: { width: v.width, height: v.height }, deviceScaleFactor: v.mobile ? 2 : 1, isMobile: v.mobile, hasTouch: v.mobile,
  colorScheme: v.scheme ?? "light", reducedMotion: v.reduced ? "reduce" : "no-preference", locale: "sv-SE",
});
const fileSlug = s => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** One page in one view: load, then load + 2 s, then CLS, sideways scroll and what the view asks for. */
async function runView(browser, base, pg, v, out) {
  const ctx = await browser.newContext(contextOptions(v));
  await ctx.addInitScript(initProbe);
  const page = await ctx.newPage();
  const url = base + pg.path;
  const w = watch(page, url, pg.type === "404");
  const r = { view: v.label, width: v.width };
  let step = "load";
  try {
    const resp = await page.goto(url, { waitUntil: "load", timeout: 60000 });
    r.status = resp?.status() ?? null;
    await page.waitForTimeout(WINDOW_MS);
    step = "measure";
    const m = await page.evaluate(() => ({ cls: window.__m.cls, clsChrome: window.__m.clsChrome, shifts: window.__m.shifts, fcp: window.__m.fcp, loadAt: window.__m.loadAt, clsError: window.__m.clsError || null }));
    Object.assign(r, { cls: +m.cls.toFixed(4), clsChrome: +m.clsChrome.toFixed(4), shifts: m.shifts, fcp: m.fcp, loadAt: m.loadAt == null ? null : Math.round(m.loadAt) });
    if (m.clsError) r.clsError = m.clsError;
    Object.assign(r, await page.evaluate(sideways, v.width));
    if (v.tap) { step = "tap targets"; r.small = await page.evaluate(smallTargets, BUDGET.tap); }
    step = "hit areas"; r.overlaps = await page.evaluate(overlaps);
    step = "hidden"; r.hiddenDrawn = await page.evaluate(hiddenDrawn);
    step = "footer"; r.footerGap = await page.evaluate(footerGap);
    step = "top edges"; r.edges = await page.evaluate(topEdges, 4);
    if (v.empty) { step = "empty side"; r.empty = await page.evaluate(emptySide); }
    if (v.motion) { step = "motion"; r.finals = await page.evaluate(motionFinals); }
    if (v.reduced) { step = "reduced motion"; r.reduced = await page.evaluate(reducedCheck, v.finals ?? []); }
    if (v.toggle) {
      step = "theme toggle";
      r.palette = await page.evaluate(palette);
      await page.click("button.theme", { timeout: 5000 });
      await page.waitForTimeout(400);
      r.toggled = await page.evaluate(palette);
      step = "theme toggle, reload";
      await page.reload({ waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(400);
      r.reloaded = await page.evaluate(palette);
    }
  } catch (e) { r.error = `${step}: ${String(e?.message ?? e).split("\n")[0].slice(0, 300)}`; }
  w.stop();
  r.errors = [...new Set(w.list)];
  const red = r.reduced;
  const bad = r.error || r.errors.length || r.cls > BUDGET.cls || r.sideways || r.small?.length || r.overlaps?.length || r.empty?.length || r.hiddenDrawn?.length || r.footerGap > 1 || r.edges?.length
    || (red && (red.atLoad.length || red.after.length || red.running.length || red.notFinal.length || red.hidden.length));
  if (bad) {
    const f = join(out, `fail-${fileSlug(pg.type)}-${fileSlug(v.label)}.png`);
    await page.screenshot({ path: f }).then(() => { r.screenshot = f.slice(out.length + 1); }, () => {});
  }
  await ctx.close();
  return r;
}

/** Every view of one page type, in order: the full-motion 390 view records what the reduced-motion view must match. */
async function runType(browser, base, pg, out) {
  const [s390, s1366, s1920] = SIZES;
  const v = (size, scheme, more = {}) => ({ ...size, scheme, label: `${size.name} ${scheme}`, ...more });
  const plan = [
    v(s390, "light", { tap: true, motion: true }), v(s390, "dark", { tap: true }),
    v(s1366, "light", { toggle: true, empty: true }), v(s1366, "dark", { toggle: true }),
    v(s1920, "light", { empty: true }), v(s1920, "dark"),
  ];
  const views = [];
  for (const p of plan) views.push(await runView(browser, base, pg, p, out));
  views.push(await runView(browser, base, pg, v(s390, "light", { reduced: true, finals: views[0].finals ?? [], label: "390 light, reduced motion" }), out));
  views.push(await runView(browser, base, pg, v(NARROW, "light", { label: "320x640 light" }), out));
  // The shortest page on a tall screen: the footer has to reach the bottom (design review pass 4, B2).
  if (pg.type === "404") views.push(await runView(browser, base, pg, v(TALL, "light", { label: "1440x1300 light" }), out));
  return views;
}

/** The empty side on every meeting page at 1366 and 1920, not only on the picks (design review pass 5, B3: two meetings
 * outside the picks had one). Reduced motion, so the bars stand at their final width. No screenshots. */
async function emptyEverywhere(browser, base, paths) {
  const views = [{ ...SIZES[1], scheme: "light", reduced: true, label: "1366 light" }, { ...SIZES[2], scheme: "light", reduced: true, label: "1920 light" }];
  const found = [];
  await pool(paths, 4, async path => {
    for (const v of views) {
      const ctx = await browser.newContext(contextOptions(v));
      const page = await ctx.newPage();
      try {
        await page.goto(base + path, { waitUntil: "load", timeout: 60000 });
        await page.waitForTimeout(300);
        const runs = await page.evaluate(emptySide);
        if (runs.length) { found.push({ path, view: v.label, runs }); fail("empty side", path, v.label, runs.map(e => `${e.side} ${e.gap} px empty at y ${e.y0}-${e.y1}`).join("; "), "UiStandard \"No empty side\", on every meeting page"); }
      } catch (e) { fail("load", path, v.label, `empty-side pass: ${String(e?.message ?? e).split("\n")[0].slice(0, 200)}`); }
      await ctx.close();
    }
  });
  return found;
}
/** The search page before a query at 1920 × 1080: more than 30% of the first screen without ink fails (design review pass 5,
 * B10; A, 28 Oct 2026: "empty space at the bottom"). */
async function blankRun(browser, base, path) {
  const v = { ...SIZES[2], scheme: "light", label: "1920x1080 light" };
  const ctx = await browser.newContext(contextOptions(v));
  const page = await ctx.newPage();
  const r = { path };
  try {
    await page.goto(base + path, { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(1500);
    r.blank = await page.evaluate(blankShare);
    if (r.blank > 30) fail("blank first screen", path, v.label, `${r.blank}% without ink`, "over 30% of the first screen before a query (design review pass 5, B10)");
  } catch (e) { r.error = String(e?.message ?? e).split("\n")[0].slice(0, 200); fail("load", path, v.label, `blank-screen check: ${r.error}`); }
  await ctx.close();
  return r;
}

/** Network emulation through CDP; newer Chromium also takes the by-rule form. Returns the method that worked. */
async function throttle(cdp) {
  const c = { offline: false, latency: PHONE.latency, downloadThroughput: PHONE.down, uploadThroughput: PHONE.up };
  try { await cdp.send("Network.emulateNetworkConditions", c); return "Network.emulateNetworkConditions"; }
  catch (e) {
    await cdp.send("Network.emulateNetworkConditionsByRule", { offline: false, matchedNetworkConditions: [{ urlPattern: "", latency: c.latency, downloadThroughput: c.downloadThroughput, uploadThroughput: c.uploadThroughput }] });
    return "Network.emulateNetworkConditionsByRule (" + String(e?.message ?? e).slice(0, 80) + ")";
  }
}

/** 5 and 6. One cold load on the phone profile: LCP, CLS, and bytes on the wire per resource type. */
async function phoneRun(browser, base, pg) {
  const ctx = await browser.newContext(contextOptions({ ...SIZES[0], scheme: "light" }));
  await ctx.addInitScript(initProbe);
  const page = await ctx.newPage();
  const url = base + pg.path;
  const w = watch(page, url, pg.type === "404");
  const cdp = await ctx.newCDPSession(page);
  // Requests and bytes come from Playwright's network events: it takes the sizes from Network.loadingFinished's
  // encodedDataLength on every session, the page's web workers included (search runs Pagefind in one, and its index
  // never reached a CDP session of our own on the page). That session's total is kept as a cross-check. A worker is
  // throttled with its page.
  const reqs = new Map(), sized = [];
  let last = Date.now(), pageSession = 0;
  page.on("request", q => {
    last = Date.now();
    if (!q.url().startsWith("data:")) reqs.set(q, { url: q.url(), type: q.resourceType(), done: false });
  });
  page.on("requestfinished", q => {
    last = Date.now();
    const e = reqs.get(q);
    if (!e) return;
    e.done = true;
    sized.push(Promise.all([q.sizes(), q.response()]).then(([s, resp]) => {
      Object.assign(e, { bytes: s.responseHeadersSize + s.responseBodySize, status: resp?.status(), encoding: resp?.headers()["content-encoding"] ?? "" });
    }, err => { e.sizeError = String(err?.message ?? err).split("\n")[0].slice(0, 120); }));
  });
  page.on("requestfailed", q => {
    last = Date.now();
    const e = reqs.get(q);
    if (e) Object.assign(e, { done: true, bytes: 0, failed: q.failure()?.errorText ?? "failed" });
  });
  cdp.on("Network.loadingFinished", e => { pageSession += e.encodedDataLength; });
  const r = {};
  try {
    await cdp.send("Network.enable");
    r.throttle = await throttle(cdp);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: PHONE.cpu });
    await page.goto(url, { waitUntil: "load", timeout: 120000 });
    const loaded = Date.now();
    // Wait for the network to go quiet (search loads its index after load), and at least load + 2 s.
    const busy = () => [...reqs.values()].some(e => !e.done);
    while (Date.now() - loaded < 20000 && (busy() || Date.now() - last < 500)) await sleep(100);
    const left = WINDOW_MS - (Date.now() - loaded);
    if (left > 0) await sleep(left);
    const m = await page.evaluate(() => {
      const n = performance.getEntriesByType("navigation")[0];
      return { lcp: window.__m.lcp, lcpError: window.__m.lcpError || null, cls: window.__m.cls, clsChrome: window.__m.clsChrome, shifts: window.__m.shifts, nav: n ? { ttfb: n.responseStart, responseEnd: n.responseEnd, download: n.responseEnd - n.responseStart, bytes: n.encodedBodySize, load: n.loadEventEnd } : null };
    });
    Object.assign(r, { lcp: m.lcp, cls: +m.cls.toFixed(4), clsChrome: +m.clsChrome.toFixed(4), shifts: m.shifts, nav: m.nav });
    if (m.lcpError) r.lcpError = m.lcpError;
  } catch (e) { r.error = String(e?.message ?? e).split("\n")[0].slice(0, 300); }
  w.stop();
  r.errors = [...new Set(w.list)];
  await Promise.all(sized);
  const list = [...reqs.values()];
  const short = u => u.replace(/^https?:\/\/[^/]+/, "");
  r.requests = list.map(q => ({ url: short(q.url), type: q.type, status: q.status, encoding: q.encoding, bytes: q.bytes ?? null, failed: q.failed, unfinished: !q.done || undefined, sizeError: q.sizeError }));
  r.bytes = list.reduce((n, q) => n + (q.bytes ?? 0), 0);
  r.bytesPageSession = pageSession;
  r.unfinished = list.filter(q => !q.done || q.sizeError).map(q => short(q.url));
  r.byType = {};
  for (const q of list) r.byType[q.type] = (r.byType[q.type] ?? 0) + (q.bytes ?? 0);
  await ctx.close();
  return r;
}

/** 7. INP stand-in: on the phone profile, the time from a click on "Läs hela inlägget" to the next paint, on the
 * longest speech of the largest page that has one. Three opening clicks; the median counts. */
async function inpRun(browser, base, path) {
  const ctx = await browser.newContext(contextOptions({ ...SIZES[0], scheme: "light" }));
  const page = await ctx.newPage();
  const url = base + path;
  const w = watch(page, url, false);
  const r = { path, clicks: [] };
  try {
    await page.goto(url, { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(500);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: PHONE.cpu });
    const pick = await page.evaluate(() => {
      const list = [...document.querySelectorAll("details > summary")].filter(s => s.textContent.includes("Läs hela inlägget"));
      let index = -1, words = -1;
      list.forEach((s, i) => { const n = +(((s.textContent.match(/\(([\d\s\u00a0\u202f]+)\s*ord\)/) || [])[1]) || "0").replace(/\D/g, ""); if (n > words) { words = n; index = i; } });
      return { count: list.length, index, words, label: index >= 0 ? ((list[index].querySelector("span") || list[index]).textContent || "").replace(/\s+/g, " ").trim() : null };
    });
    Object.assign(r, { summaries: pick.count, words: pick.words, label: pick.label });
    if (pick.index < 0) throw new Error("no summary with \"Läs hela inlägget\" on the page");
    const target = page.locator("details > summary", { hasText: "Läs hela inlägget" }).nth(pick.index);
    for (let i = 0; i < 3; i++) {
      await target.scrollIntoViewIfNeeded();
      await target.hover();
      await page.waitForTimeout(300);
      await page.evaluate(() => {
        if (window.__inp && window.__inp.po) window.__inp.po.disconnect();
        const inp = (window.__inp = { entries: [], raf: null, po: null });
        inp.po = new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.interactionId) inp.entries.push({ name: e.name, dur: e.duration, delay: Math.round(e.processingStart - e.startTime), work: Math.round(e.processingEnd - e.processingStart) }); });
        inp.po.observe({ type: "event", durationThreshold: 16 });
        document.addEventListener("click", e => { const t0 = e.timeStamp; requestAnimationFrame(() => setTimeout(() => { inp.raf = performance.now() - t0; }, 0)); }, { capture: true, once: true });
      });
      await target.click();
      await page.waitForFunction(() => window.__inp.raf !== null, null, { timeout: 20000 });
      await page.waitForTimeout(600);
      const c = await page.evaluate(i => ({ entries: window.__inp.entries, raf: window.__inp.raf, open: [...document.querySelectorAll("details > summary")].filter(s => s.textContent.includes("Läs hela inlägget"))[i].parentElement.open }), pick.index);
      const eventTiming = c.entries.length ? Math.max(...c.entries.map(e => e.dur)) : null;
      r.clicks.push({ eventTiming, nextFrame: Math.round(c.raf), value: eventTiming ?? Math.round(c.raf), opened: c.open, entries: c.entries });
      if (!c.open) throw new Error("the click did not open the speech");
      await target.click(); // close it again, not measured
      await page.waitForTimeout(500);
    }
    r.value = median(r.clicks.map(c => c.value));
  } catch (e) { r.error = String(e?.message ?? e).split("\n")[0].slice(0, 300); }
  w.stop();
  r.errors = [...new Set(w.list)];
  await ctx.close();
  return r;
}

/** 8. A form (Småverk rule 10, design review 2026-12-03 pass 2): at 390, an empty submit shows a message under every
 * field, stays on the page and draws none of the browser's own bubbles. */
async function formRun(browser, base, path, sel = "form") {
  const ctx = await browser.newContext(contextOptions({ ...SIZES[0], scheme: "light" }));
  const page = await ctx.newPage();
  const r = { path, sel };
  try {
    // A bubble comes with an "invalid" event outside checkValidity(): the browser's own check on submit, or reportValidity().
    await page.addInitScript(() => {
      window.__bubbles = 0;
      let quiet = 0;
      for (const C of [HTMLFormElement, HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement]) {
        const cv = C.prototype.checkValidity;
        C.prototype.checkValidity = function () { quiet++; try { return cv.call(this); } finally { quiet--; } };
      }
      addEventListener("invalid", () => { if (!quiet) window.__bubbles++; }, true);
    });
    await page.goto(base + path, { waitUntil: "load", timeout: 60000 });
    await page.waitForTimeout(300);
    const form = await page.evaluate(sel => {
      const f = document.querySelector(sel);
      return f && { novalidate: f.noValidate, fields: f.querySelectorAll("input[name]:not([type=hidden]), textarea[name], select[name]").length };
    }, sel);
    if (!form) throw new Error(`no ${sel} on the page`);
    Object.assign(r, form);
    const href = page.url();
    let left = 0;
    page.on("request", q => { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) left++; });
    const button = page.locator(`${sel} [type=submit]`).first();
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await page.waitForTimeout(800);
    await page.waitForLoadState("load").catch(() => {});
    r.left = left > 0 || page.url() !== href;
    Object.assign(r, await page.evaluate(sel => ({
      bubbles: window.__bubbles ?? 0,
      shown: [...document.querySelectorAll(`${sel} .err`)].filter(e => e.textContent.trim() && e.getClientRects().length).length,
    }), sel));
  } catch (e) { r.error = String(e?.message ?? e).split("\n")[0].slice(0, 300); }
  await ctx.close();
  const view = "390 light, empty submit";
  if (r.error) fail("form", path, view, "not measured", r.error);
  else {
    if (!r.novalidate) fail("form", path, view, "no novalidate", "the browser checks the form itself, with its own bubbles");
    if (r.bubbles) fail("form", path, view, `${r.bubbles} browser bubble${r.bubbles > 1 ? "s" : ""}`, "invalid events outside checkValidity(): the browser's own check, or reportValidity()");
    if (r.left) fail("form", path, view, "left the page", "an empty submit navigated away");
    if (!(r.shown >= r.fields)) fail("form", path, view, `messages under ${r.shown} of ${r.fields} fields`, "after an empty submit, each field needs a visible message");
  }
  return r;
}

/** Clearing a search clears what it showed (design review pass 4, B6): after "Rensa" the kommun note for Ånge is gone. */
async function clearRun(browser, base, path) {
  const ctx = await browser.newContext(contextOptions({ ...SIZES[0], scheme: "light" }));
  const page = await ctx.newPage();
  const r = { path };
  try {
    await page.goto(base + path + "?q=" + encodeURIComponent("Ånge"), { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(() => document.querySelector(".kommun-note")?.checkVisibility(), null, { timeout: 10000 });
    r.before = await page.evaluate(() => document.querySelector(".kommun-note").textContent.replace(/\s+/g, " ").trim().slice(0, 80));
    await page.locator(".pagefind-ui__search-clear").first().click({ timeout: 5000 });
    await page.waitForTimeout(500);
    r.after = await page.evaluate(() => !!document.querySelector(".kommun-note")?.checkVisibility());
  } catch (e) { r.error = String(e?.message ?? e).split("\n")[0].slice(0, 300); }
  await ctx.close();
  const view = "390 light, ?q=Ånge, then Rensa";
  if (r.error) fail("search clear", path, view, "not measured", r.error);
  else if (r.after) fail("search clear", path, view, "the kommun note is still drawn", `"${r.before}" stays after Rensa`);
  return r;
}

/** Runs fn over items, n at a time. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const k = next++; out[k] = await fn(items[k], k); } }));
  return out;
}

// ---------- verdict ----------
const PHONE_VIEW = "phone: 390, 4x CPU, 1.6 Mbit/s, 150 ms";
const PALETTE_KEYS = ["scheme", "bg", "ink", "header", "line", "link"];

/** The budget, the share Chrome would have left out (see initProbe), and each shift: when, how much, which elements. */
const clsDetail = r => [
  `budget ${BUDGET.cls}`,
  r.clsChrome != null && r.cls - r.clsChrome > 0.0005 ? `${(r.cls - r.clsChrome).toFixed(3)} of it Chrome flags as after input though the runner gave none, so web-vitals would report ${r.clsChrome.toFixed(3)}` : "",
  ...(r.shifts ?? []).map(s => `${s.value} at ${s.t} ms${s.flagged ? " (flagged)" : ""}: ${s.nodes.join(", ")}`),
].filter(Boolean).join("; ");

/** What one view of one page found. */
function judgeView(pg, v) {
  if (v.error) fail("load", pg.path, v.view, v.error);
  if (pg.type === "404" && v.status != null && v.status !== 404) fail("load", pg.path, v.view, `HTTP ${v.status} for an unknown path`, "expected 404 with the 404 page");
  for (const e of v.errors) fail("console and requests", pg.path, v.view, e);
  if (v.clsError) fail("CLS", pg.path, v.view, "not measured", v.clsError);
  if (v.cls > BUDGET.cls) fail("CLS", pg.path, v.view, v.cls.toFixed(3), clsDetail(v));
  if (v.sideways) fail("sideways scroll", pg.path, v.view, `${v.scrollWidth} px wide in a ${v.width} px viewport`, (v.culprits ?? []).join("; "));
  if (v.small?.length) fail("tap targets", pg.path, v.view, `${v.small.length} under ${BUDGET.tap} px`, v.small.slice(0, 4).map(fmtTarget).join("; ") + (v.small.length > 4 ? `; and ${v.small.length - 4} more in measure.json` : ""));
  if (v.overlaps?.length) fail("hit areas overlap", pg.path, v.view, `${v.overlaps.length} pairs`, v.overlaps.slice(0, 4).map(o => `"${o.a}" and "${o.b}" share ${o.x}x${o.y} px`).join("; ") + (v.overlaps.length > 4 ? `; and ${v.overlaps.length - 4} more in measure.json` : ""));
  if (v.hiddenDrawn?.length) fail("hidden but drawn", pg.path, v.view, `${v.hiddenDrawn.length} element${v.hiddenDrawn.length > 1 ? "s" : ""}`, v.hiddenDrawn.join("; ") + ": painted though it carries hidden");
  if (v.footerGap > 1) fail("ground under the footer", pg.path, v.view, `${v.footerGap} px`, "the footer stops above the bottom of the window (A, 28 Oct 2026)");
  if (v.edges?.length) fail("top edges", pg.path, v.view, v.edges.map(e => `${e.b} ${e.dy > 0 ? "+" : ""}${e.dy} px from ${e.a}`).join("; "), "columns side by side start level, within 4 px");
  if (v.empty?.length) fail("empty side", pg.path, v.view, v.empty.map(e => `${e.side} ${e.gap} px empty at y ${e.y0}-${e.y1}`).join("; "), "UiStandard \"No empty side\": over max(320 px, 30% of the container) for 360 px or more");
  const red = v.reduced;
  if (red) {
    const moving = [...red.atLoad, ...red.running, ...red.after];
    if (moving.length) fail("reduced motion", pg.path, v.view, `${moving.length} animations at or after load`, [...new Set(moving.map(a => `${a.name} on ${a.el}`))].slice(0, 4).join("; "));
    if (red.notFinal.length) fail("reduced motion", pg.path, v.view, `${red.notFinal.length} elements not in their final state`, red.notFinal.slice(0, 4).map(n => `${n.el}: ${n.prop} ${n.now}, full motion ends at ${n.final}`).join("; "));
    if (red.hidden.length) fail("reduced motion", pg.path, v.view, `${red.hidden.length} elements invisible at rest`, red.hidden.map(n => `${n.el} (opacity ${n.opacity}, transform ${n.transform})`).join("; "));
  }
}
function judge(pages, matrix, phone, inp) {
  pages.forEach((pg, i) => {
    const views = matrix[i];
    for (const v of views) judgeView(pg, v);
    // 3. The data-theme toggle must give the colours of the system setting, and keep them after a reload.
    const at = Object.fromEntries(views.map(v => [v.view, v]));
    const L = at["1366 light"], D = at["1366 dark"];
    for (const [from, to, want] of [[L, D, "dark"], [D, L, "light"]]) {
      if (!from?.palette || !to?.palette) continue;
      for (const [when, got] of [["after the click", from.toggled], ["after a reload", from.reloaded]]) {
        if (!got) continue;
        const diff = PALETTE_KEYS.filter(k => got[k] !== to.palette[k]).map(k => `${k} ${got[k]}, system ${want} ${to.palette[k]}`);
        if (got.theme !== want || diff.length) fail("theme toggle", pg.path, from.view, `data-theme ${got.theme ?? "unset"} ${when}`, got.theme !== want ? `expected data-theme ${want}` : diff.join("; "));
      }
    }
    // 4, 5 and 6 on the phone profile.
    const runs = phone[i], p = runs[0];
    if (p.error) fail("load", pg.path, PHONE_VIEW, p.error);
    for (const e of p.errors) fail("console and requests", pg.path, PHONE_VIEW, e);
    const lcps = runs.map(r => r.lcp?.t).filter(t => t != null);
    const lcp = lcps.length ? median(lcps) : null;
    if (lcp == null) fail("LCP", pg.path, PHONE_VIEW, "not measured", p.lcpError ?? "no largest-contentful-paint entry");
    else if (lcp > BUDGET.lcpMs) fail("LCP", pg.path, PHONE_VIEW, `${(lcp / 1000).toFixed(2)} s`, `budget ${BUDGET.lcpMs / 1000} s; median of ${lcps.map(t => (t / 1000).toFixed(2)).join(", ")} s; element ${p.lcp?.el}`);
    const by = p.byType, core = (by.document ?? 0) + (by.stylesheet ?? 0) + (by.script ?? 0);
    const fonts = p.requests.filter(q => q.type === "font" && !q.failed), fontBytes = fonts.reduce((n, q) => n + (q.bytes ?? 0), 0);
    const breakdown = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${kb(n)}`).join(", ");
    if (core > BUDGET.bytes) fail("bytes", pg.path, PHONE_VIEW, `${kb(core)} of HTML, CSS and JS`, `budget ${kb(BUDGET.bytes)} (UiStandard 19); ${breakdown}`);
    if (fonts.length > BUDGET.fontFiles || fontBytes >= BUDGET.fontBytes) fail("bytes", pg.path, PHONE_VIEW, `${fonts.length} font files, ${kb(fontBytes)}`, `budget ${BUDGET.fontFiles} files under ${kb(BUDGET.fontBytes)} (UiStandard 19)`);
    if (p.bytes > BUDGET.total) fail("bytes", pg.path, PHONE_VIEW, `${kb(p.bytes)} in all`, `budget ${kb(BUDGET.total)} before interaction (UiStandard 19); ${breakdown}`);
    if (p.unfinished?.length) fail("bytes", pg.path, PHONE_VIEW, `${p.unfinished.length} requests not counted`, `still loading, or without a size, 20 s after load: ${p.unfinished.slice(0, 4).join(", ")}`);
    if (p.cls > BUDGET.cls) fail("CLS", pg.path, PHONE_VIEW, p.cls.toFixed(3), clsDetail(p));
    // The runner checks its own throttle: Chromium adds the latency while the body is read, so the document cannot
    // be complete before it, and a large document cannot arrive faster than the profile's bandwidth.
    const nav = p.nav;
    if (nav && nav.responseEnd < PHONE.latency * 0.9) fail("phone profile", pg.path, PHONE_VIEW, `document complete after ${Math.round(nav.responseEnd)} ms`, `the ${PHONE.latency} ms latency was not applied (${p.throttle})`);
    if (nav && nav.bytes >= 32 * 1024 && nav.bytes / Math.max(nav.download, 1) * 1000 > PHONE.down * 1.3) fail("phone profile", pg.path, PHONE_VIEW, `${kb(nav.bytes)} in ${Math.round(nav.download)} ms`, `faster than ${PHONE.down * 8 / 1e6} Mbit/s: the bandwidth limit was not applied (${p.throttle})`);
  });
  const view = "390 light, 4x CPU";
  if (!inp) fail("INP stand-in", "-", view, "not measured", "no built page has a \"Läs hela inlägget\" summary");
  else {
    if (inp.error) fail("INP stand-in", inp.path, view, "not measured", inp.error);
    for (const e of inp.errors) fail("console and requests", inp.path, view, e);
    if (inp.value != null && inp.value > BUDGET.inpMs) fail("INP stand-in", inp.path, view, `${inp.value} ms`, `budget ${BUDGET.inpMs} ms; median of ${inp.clicks.map(c => c.value).join(", ")} ms on "${inp.label}"`);
  }
}

const CHECK_ORDER = ["runner self-test", "build stamp", "page types", "load", "console and requests", "text", "CLS", "LCP", "bytes", "INP stand-in", "form", "tap targets", "hit areas overlap", "empty side", "blank first screen", "top edges", "ground under the footer", "hidden but drawn", "search clear", "sideways scroll", "reduced motion", "theme toggle", "phone profile"];
/** The same finding in several views becomes one line that names them all. */
function grouped() {
  const map = new Map();
  for (const f of failures) {
    const key = [f.check, f.page, f.value, f.detail].join("\u0000");
    if (!map.has(key)) map.set(key, { check: f.check, page: f.page, views: [], value: f.value, detail: f.detail });
    if (!map.get(key).views.includes(f.view)) map.get(key).views.push(f.view);
  }
  return [...map.values()].sort((a, b) => CHECK_ORDER.indexOf(a.check) - CHECK_ORDER.indexOf(b.check));
}
const failLine = g => `${g.check}: ${g.page} [${g.views.join(", ")}] ${g.value}${g.detail ? ` (${g.detail})` : ""}`;

function tableRows(pages, matrix, phone, inp) {
  return pages.map((pg, i) => {
    const views = matrix[i], runs = phone[i], p = runs[0];
    const lcps = runs.map(r => r.lcp?.t).filter(t => t != null);
    const cls = [...views.map(v => ({ v: v.cls, at: v.view })), { v: p.cls, at: "phone" }].filter(x => x.v != null).sort((a, b) => b.v - a.v)[0];
    return {
      type: pg.type, path: pg.path, html: pg.html, of: pg.of, pick: pg.pick, bytes: p.bytes, byType: p.byType,
      lcp: lcps.length ? median(lcps) : null, lcps, cls: cls?.v ?? null, clsAt: cls?.at ?? "",
      taps: Math.max(0, ...views.map(v => v.small?.length ?? 0)), sideways: views.filter(v => v.sideways).map(v => v.view),
      errors: new Set([...views.flatMap(v => v.errors), ...p.errors]).size, inp: inp && inp.path === pg.path ? inp.value : null,
    };
  });
}

function markdown(report, rows, groups) {
  const c = s => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const sha = s => (isCommit(s) ? s.slice(0, 12) : c(s ?? "none"));
  const b = report.build;
  const L = [`## Gate runner: ${groups.length ? `FAIL, ${groups.length} findings` : "PASS"}`, ""];
  L.push(`Measured ${report.served} in ${report.browser}. Budgets: CLS ${BUDGET.cls}, LCP ${BUDGET.lcpMs / 1000} s and ${kb(BUDGET.bytes)} on the phone profile (390 px, 4x CPU, 1.6 Mbit/s, 150 ms), INP stand-in ${BUDGET.inpMs} ms, tap targets ${BUDGET.tap} px at 390.`, "");
  const st = report.selftest;
  if (st) L.push(`**Runner self-test:** ${st.caught} of ${st.of} planted faults caught, ${st.false_alarms.length} false alarms${[...st.missed, ...st.false_alarms].map(m => "; " + c(m)).join("")}.`, "");
  L.push(`**Build stamp:** dist/build.txt \`${sha(b.local)}\`, expected \`${sha(b.expected)}\` (${b.expected_from})${b.base_url ? `, live ${c(b.url)} \`${sha(b.live ?? b.error)}\`` : ""}: ${b.ok ? "ok" : "FAIL"}.`, "");
  L.push("| Page type | Path | HTML | On the wire | LCP | CLS, worst view | INP | Taps under 44 px | Sideways | Errors |", "|---|---|--:|--:|--:|--:|--:|--:|---|--:|");
  for (const r of rows) {
    const flag = (bad, s) => (bad ? `**${s}**` : s);
    const note = r.of > 1 ? `${r.pick} of ${r.of}` : r.pick === "only" ? "" : r.pick;
    const label = r.of > 1 && r.type.endsWith(`(${r.pick})`) ? r.type.replace(/\)$/, ` of ${r.of})`) : r.type + (note ? ` (${note})` : "");
    L.push(`| ${c(label)} | \`${c(r.path)}\` | ${kb(r.html)} | ${flag(r.bytes > BUDGET.bytes, kb(r.bytes))} | ${flag(r.lcp == null || r.lcp > BUDGET.lcpMs, r.lcp == null ? "n/a" : (r.lcp / 1000).toFixed(2) + " s")} | ${flag(r.cls > BUDGET.cls, r.cls == null ? "n/a" : r.cls.toFixed(3))} ${c(r.clsAt)} | ${r.inp == null ? "" : flag(r.inp > BUDGET.inpMs, r.inp + " ms")} | ${flag(r.taps > 0, r.taps)} | ${r.sideways.length ? "**" + c(r.sideways.join(", ")) + "**" : "none"} | ${flag(r.errors > 0, r.errors)} |`);
  }
  const inp = report.inp;
  if (inp) L.push("", `**INP stand-in:** ${inp.value == null ? "not measured" : inp.value + " ms"} on \`${c(inp.path)}\`, "${c(inp.label)}", clicks ${inp.clicks.map(k => `${k.value} ms${k.eventTiming == null ? " (next frame)" : ""}`).join(", ")}${inp.error ? `; ${c(inp.error)}` : ""}.`);
  const types = [...new Set(rows.flatMap(r => Object.keys(r.byType)))].sort();
  L.push("", "### Bytes on the wire by resource type (phone run, compressed, headers included)", "", `| Page type | ${types.join(" | ")} | total |`, `|---|${types.map(() => "--:").join("|")}|--:|`);
  for (const r of rows) L.push(`| ${c(r.type)} | ${types.map(t => (r.byType[t] ? kb(r.byType[t]) : "")).join(" | ")} | ${kb(r.bytes)} |`);
  L.push("", `### Text asserts over ${report.text.files} built HTML files`, "", "| Assert | Pages | First hit |", "|---|--:|---|");
  for (const [name, hits] of Object.entries(report.text.hits)) L.push(`| \`${c(name)}\` | ${hits.length} | ${hits[0] ? `\`${c(hits[0].page)}\`: ${c(hits[0].context)}` : ""} |`);
  L.push("", groups.length ? `### Failures (${groups.length})` : "### No failures", "");
  for (const g of groups) L.push(`- **${c(g.check)}** \`${c(g.page)}\` (${c(g.views.join(", "))}): ${c(g.value)}${g.detail ? `. ${c(g.detail)}` : ""}`);
  L.push("", groups.length ? "GATE RUNNER: FAIL" : "GATE RUNNER: PASS");
  return L.join("\n");
}

// ---------- self-test: every detector must catch a page made to break its rule ----------
const BAD_PAGE = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Självtest</title>
<style>
body { margin: 0; font: 16px/1.5 sans-serif; }
.wide { width: 500px; height: 10px; background: #ccc; }
.bar { height: 20px; background: teal; transform: scaleX(0); transform-origin: left; }
@media (prefers-reduced-motion: no-preference) { .bar { animation: grow .3s ease-out forwards; } }
@keyframes grow { to { transform: scaleX(1); } }
.spin { display: inline-block; animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.reveal { opacity: 0; }
footer li a { font-size: 14px; }
.okgrow, .okclip { display: block; height: 10px; background: teal; transform-origin: left; }
@media (prefers-reduced-motion: no-preference) { .okgrow { transform: scaleX(0); animation: okgrow .3s ease-out forwards; } .okclip { clip-path: inset(0 100% 0 0); animation: okclip .3s ease-out forwards; } }
@keyframes okgrow { to { transform: scaleX(1); } }
@keyframes okclip { to { clip-path: inset(0 0% 0 0); } }
</style></head><body>
<header><button class="theme" type="button" aria-label="Tema" style="width:48px;height:48px">T</button></header>
<main><div id="shift"></div><h1>Självtest</h1><div class="bar"></div><span class="spin">*</span><span class="okgrow"></span><span class="okclip"></span>
<p class="reveal">Den här texten syns aldrig.</p>
<p hidden style="display:block;background:#dde">Dold men ritad</p><p hidden>Riktigt dold</p>
<p>Läs mer i <a href="#villkor">villkoren</a> innan du börjar.</p>
<details><summary style="min-height:44px">Mer</summary><span class="closedwide" style="display:block;white-space:nowrap">En rad i en stängd details som aldrig bryts och är bredare än telefonen</span><p>Läs i <a href="#dold">den dolda texten</a> innan du börjar.</p><ul><li><a href="#gomd" style="font-size:14px">Gömd länk</a></li></ul><p><a href="#skymd" style="font-size:14px">Skymd länk</a><span style="display:none">text som aldrig visas här alls</span></p></details>
<div style="margin:48px 0"><a href="#o1" style="display:inline-block;padding:20px 0;margin:-20px 0">Ett överlapp</a><br><a href="#o2" style="display:inline-block;padding:20px 0;margin:-20px 0">Två överlapp</a></div>
<nav style="display:flex;gap:8px;margin:48px 0"><a href="#k1" style="display:inline-flex;align-items:center;min-height:44px">Kant ett</a><a href="#k2" style="display:inline-flex;align-items:center;min-height:44px">Kant två</a></nav>
<div class="wide"></div><img src="/finns-inte.png" alt=""></main>
<footer><ul><li><a href="#om">Om sajten</a></li></ul></footer>
<script>console.error("självtest"); setTimeout(function () { document.getElementById("shift").style.height = "400px"; }, 300);</script>
</body></html>`;
// 675 KB that does not compress before the only heading, and a click handler that blocks for 300 ms.
const heavyPage = filler => `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tung</title></head><body>
<div hidden>${filler}</div><h1 style="font-size:64px">Sist</h1>
<details><summary><span class="open">Läs hela inlägget (100 ord)</span></summary><p>Text.</p></details>
<script>document.querySelector("summary").addEventListener("click", function () { var t = performance.now(); while (performance.now() - t < 300) {} });</script>
</body></html>`;
// [check, page, what the finding must say, what was planted, the view it must be found in (any if left out)]
const SELFTEST_EXPECT = [
  ["CLS", "/bad/", /./, "a 400 px block pushed in at the top after load, at 1366", /^1366 light$/],
  ["CLS", "/bad/", /./, "the same block at 390", /^390 light$/],
  ["CLS", "/bad/", /./, "the same block on the phone profile", /^phone/],
  ["sideways scroll", "/bad/", /div\.wide/, "a 500 px box at 320", /^320x640/],
  ["tap targets", "/bad/", /Om sajten/, "a 14 px link alone in an li"],
  ["tap targets", "/bad/", /Gömd länk/, "the same link inside a closed details"],
  ["console and requests", "/bad/", /självtest/, "console.error"],
  ["console and requests", "/bad/", /finns-inte\.png/, "a missing image"],
  ["reduced motion", "/bad/", /animations at or after load/, "an endless spinner"],
  ["reduced motion", "/bad/", /not in their final state/, "a bar that only grows when motion is welcome"],
  ["reduced motion", "/bad/", /invisible at rest/, "text held at opacity 0"],
  ["theme toggle", "/bad/", /./, "a toggle that does nothing"],
  ["LCP", "/heavy/", /./, "a heading after 675 KB"],
  ["bytes", "/heavy/", /./, "675 KB on the wire"],
  ["INP stand-in", "/heavy/", /./, "a 300 ms click handler"],
  ["bytes", "/worker/", /in all.*fetch 21\d\d\.\d KB/, "2.1 MB fetched by a web worker, over the 2 MB total", /^phone/],
  ["bytes", "/fonts/", /3 font files/, "three font files of 25 KB"],
  ["form", "/form-bubble/", /no novalidate/, "a form without novalidate"],
  ["form", "/form-bubble/", /browser bubble/, "the browser's own bubbles on an empty submit"],
  ["form", "/form-leave/", /left the page/, "an empty submit that leaves the page"],
  ["form", "/form-leave/", /under 0 of 2 fields/, "an empty submit with no messages"],
  ["tap targets", "/bad/", /Skymd länk/, "a link in a closed details whose only text beside it is display: none"],
  ["hit areas overlap", "/bad/", /Ett överlapp/, "two links whose padding reaches over each other"],
  ["empty side", "/empty/", /right \d+ px empty/, "a 44rem column in a 74rem container", /^1366 light$/],
  ["empty side", "/empty/", /right \d+ px empty/, "the same column, in the pass over every meeting page at 1920", /^1920 light$/],
  ["blank first screen", "/blank/", /% without ink/, "a search field over a screen of blank ground", /^1920x1080/],
  ["hidden but drawn", "/bad/", /Dold men ritad/, "a paragraph drawn while it carries hidden"],
  ["ground under the footer", "/kort/", /\d+ px/, "a short page whose footer stops high", /^1366 light$/],
  ["top edges", "/kanter/", /-32 px from h1/, "a rail 32 px above the h1 beside it", /^1366 light$/],
  ["search clear", "/rensa/", /still drawn/, "a kommun note that outlives Rensa"],
  ["text", "/selftest/fraga/", /name\? Gunnel,/, "a resident's name in the reply after a withheld turn"],
  ["text", "/selftest/fraga/", /#t-30 /, "a link to a speech that is not on its page"],
  ["text", "/selftest/ordf/", /går ordet till nästa talare/, "the chair's hand-over at the end of a member's turn"],
  ["text", "/selftest/tack/", /Anna Svensson \(M\).*Tack för det Anna Svensson/, "the chair thanking the member by name, then calling the next (design review pass 6, B7)"],
  ["text", "/selftest/tack/", /Per Olsson \(S\).*replikrätt avslutat/, "a short member turn that is the chair's procedure (design review pass 6, B7)"],
  ["text", "/selftest/ordf/", /speech-recogniser token.*nospeech/, "a speech-recogniser token in the chair's words"],
  ["text", "/selftest/ordf/", /Replik begärd av Anna Berg/, "the chair's replik call at the end of a member's turn, in the wider grammar"],
  ["text", "/selftest/ordf/", /member's words in the chair's turn.*Jag yrkar bifall/, "a member's speech after the chair's call, in the chair's turn"],
  ["text", "/kommun/selftest/2026-01-01/3-budget/", /meeting's opening inside a debate/, "the welcome and the roll call opening a debate"],
  ["text", "/kommun/selftest/2026-01-01/8-punkt-8/", /untitled item/, "an agenda item published as \"Punkt 8\""],
  ["text", "/selftest/fraga/", /\/kommun\/undefined\/politiker\/x\/: no such page/, "a link to a page that does not exist"],
  ["text", "/assets/style.css", /margin: 1\.25rem 0/, "a margin of 1.25rem outside the spacing tokens"],
  ["console and requests", "/csp/", /Content Security Policy/, "an inline script against the CSP the page is served with", /^1366 light$/],
];
const SELFTEST_MUST_NOT = [
  ["tap targets", "/bad/", /villkoren/, "a link inside running text"],
  ["tap targets", "/bad/", /dolda texten/, "a link inside running text in a closed details"],
  ["sideways scroll", "/bad/", /closedwide/, "a wide line inside a closed details, named as the cause"],
  ["reduced motion", "/bad/", /okgrow|okclip/, "bars that rest at none and grow to scaleX(1) or inset(0) with full motion"],
  ["phone profile", "/heavy/", /./, "the phone profile's own check on a throttled load"],
  ["bytes", "/worker/", /not counted/, "a worker's requests left out of the count"],
  ["bytes", "/worker/", /of HTML, CSS and JS/, "a worker's fetches counted as first JS"],
  ["form", "/form-good/", /./, "a form with novalidate and a message under each field"],
  ["hit areas overlap", "/bad/", /Kant/, "two 44 px links side by side in a row"],
  ["empty side", "/columns/", /./, "two full columns"],
  ["blank first screen", "/columns/", /./, "two full columns of text on the first screen"],
  ["hidden but drawn", "/bad/", /Riktigt dold/, "a hidden paragraph that is not drawn"],
  ["ground under the footer", "/kort-ok/", /./, "a short page whose footer fills the window"],
  ["top edges", "/kanter-ok/", /./, "a rail level with the h1 beside it"],
  ["search clear", "/rensa-ok/", /./, "a kommun note that Rensa hides"],
  ["text", "/selftest/fraga/", /name\? (?:Susanne|Andersson|Kalix|Tack|Om),/, "a speaker's own name, a listed place, and words that start a sentence"],
  ["text", "/selftest/fraga/", /#t-(?:20|45) /, "a link to a speech on its page, and one the #items map sends on to the next part"],
  ["text", "/selftest/fraga/", /selftest\/lang\/: no such page|bevaka=x/, "a link to a page that exists, with a query and a hash"],
  ["text", "/assets/style.css", /padding: var|gap: \.1em|--s-|hover/, "token spacing, an em nudge, the token block, and a selector called gap"],
  ["text", "/selftest/ordf/", /ajournerar oss i tio/, "the chair's own proposal before its call"],
  ["text", "/kommun/selftest/2026-01-01/1-motets-oppnande/", /./, "the welcome in the item that is the opening"],
];
// A 44rem column of text in a 74rem container, and the same container in two full columns.
const wrapPage = (title, body) => `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body { margin: 0; font: 17px/1.6 sans-serif; } .wrap { max-width: 74rem; margin: 0 auto; padding: 0 1.5rem; } .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 3rem; } p { margin: 0 0 1rem; }</style></head>
<body><header><div class="wrap"><b>${title}</b></div></header><main class="wrap">${body}</main></body></html>`;
const para = `<p>${"Det här stycket är långt nog att fylla en rad i en spalt på skrivbordet och lite till, så att sidan blir hög. ".repeat(4)}</p>`;
const EMPTY_PAGES = { empty: wrapPage("Tom sida", `<div style="max-width:44rem">${para.repeat(12)}</div>`), columns: wrapPage("Två spalter", `<div class="cols"><div>${para.repeat(6)}</div><div>${para.repeat(6)}</div></div>`) };
// A short page whose footer stops high, and one whose footer fills the window; a rail 32 px above the h1 beside it, and one level with it.
const shortPage = (title, fill) => `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body { margin: 0; font: 17px/1.6 sans-serif; ${fill ? "min-height: 100svh; display: flex; flex-direction: column;" : ""} } footer { background: #eee; padding: 1rem; ${fill ? "flex: 1 0 auto;" : ""} }</style></head>
<body><header><b>${title}</b></header><main><p>En kort sida.</p></main><footer>Sidfot</footer></body></html>`;
const railPage = (title, railTop) => wrapPage(title, `<div class="item-body" style="display:grid;grid-template-columns:minmax(0,1fr) 16rem;column-gap:3rem"><div><h1 style="margin:80px 0 0">${title}</h1>${para}</div><aside style="margin-top:${railTop}px;padding:4px 12px"><b>På sidan</b></aside></div>`);
Object.assign(EMPTY_PAGES, { kort: shortPage("Kort sida", false), "kort-ok": shortPage("Kort sida som fyller", true), kanter: railPage("Kanter", 48), "kanter-ok": railPage("Kanter i linje", 80) });
// A search whose "Rensa" leaves the kommun note standing, and one whose "Rensa" hides it.
const clearPage = hides => `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Rensa</title></head><body><main><form class="pagefind-ui__form"><input class="pagefind-ui__search-input" aria-label="Sök" value="Ånge"><button type="button" class="pagefind-ui__search-clear" style="min-height:44px">Rensa</button><p class="kommun-note">Ånge är inte med än.</p></form></main>
<script>document.querySelector(".pagefind-ui__search-clear").addEventListener("click", function () { document.querySelector(".pagefind-ui__search-input").value = "";${hides ? " document.querySelector(\".kommun-note\").hidden = true;" : ""} });</script></body></html>`;
const CLEAR_PAGES = { rensa: clearPage(false), "rensa-ok": clearPage(true) };
// A search field over a window's height of nothing.
const BLANK_PAGE = wrapPage("Sök", `<h1>Sök i debatterna</h1><input aria-label="Sök" style="width:30rem;min-height:44px"><div style="min-height:100svh"></div>`);
// A withheld turn and a reply that names the resident; links to a speech on its page, to one that is not there, and to
// one a debate's first part sends on to its second.
// A raw margin among token spacing, an em nudge, the token block, and a selector that happens to be called gap.
const PLANT_CSS = `:root { --s-2: .5rem; --s-4: 1rem; } .a { margin: 1.25rem 0; padding: var(--s-2) calc(var(--s-4) * -1); gap: .1em; } .gap:hover { color: teal; }`;
export const TEXT_PLANTS = [
  { url: "/kommun/selftest/2026-01-01/8-punkt-8/", html: `<title>Punkt 8 – Självtests kommunfullmäktige 1 januari 2026</title><main><h1>Punkt 8</h1><ol class="agenda"><li><a class="row" href="#"><span class="num">§ 8</span><span class="title">Punkt 8</span></a></li></ol></main>` },
  { url: "/selftest/fraga/", html: `<main><div class="turn hidden" id="t-10"><h3>Allmänheten</h3><div class="say"><p>Inlägg från allmänheten publiceras inte.</p></div></div><div class="turn" data-party="S" id="t-20" data-pagefind-title="Susanne Andersson (S), 0:20"><h3><a class="who" href="/selftest/lang/">Susanne Andersson</a></h3><div class="say"><p>Tack för frågan. Om det var svar på din fråga, Gunnel? Det sa också Susanne Andersson, och Kalix växer.</p></div></div><a href="/selftest/fraga/#t-20">finns</a> <a href="/selftest/fraga/#t-30">saknas</a> <a href="/selftest/lang/#t-45">vidare</a> <a href="/kommun/undefined/politiker/x/">trasig</a> <a href="/selftest/lang/?bevaka=x#pilot">fråga</a></main>` },
  { url: "/selftest/lang/", html: `<main><script type="application/json" id="items">[[40,90,"/selftest/lang/del-2/"]]</script></main>` },
  { url: "/selftest/lang/del-2/", html: `<main><div class="turn" id="t-45"></div></main>` },
  { url: "/selftest/tack/", html: `<main><div class="turn" data-party="M" id="t-60" data-pagefind-title="Anna Svensson (M), 1:00"><h3>Anna Svensson</h3><div class="say"><p>Vi har läst förslaget noga och ser att det håller över hela perioden. Jag yrkar bifall. Tack för det Anna Svensson, Moderaterna. Då välkomnar vi Per Olsson.</p></div></div><div class="turn" data-party="S" id="t-70" data-pagefind-title="Per Olsson (S), 1:10"><h3>Per Olsson</h3><div class="say"><p>Då är det replikrätt avslutat.</p></div></div></main>` },
  { url: "/selftest/ordf/", html: `<main><div class="turn chair" id="t-48" data-pagefind-title="Ordföranden och övrigt, 0:48"><h3>Ordföranden och övrigt</h3><div class="say"><p>&lt;|nospeech|&gt; Varsågod Per.</p></div></div><div class="turn" data-party="M" id="t-50" data-pagefind-title="Per Svensson (M), 0:50"><h3><a class="who" href="/selftest/lang/">Per Svensson</a></h3><div class="say"><p>Vi yrkar bifall till förslaget. Tack. Då går ordet till nästa talare. Varsågod!</p></div></div><div class="turn chair" id="t-52" data-pagefind-title="Ordföranden och övrigt, 0:52"><h3>Ordföranden och övrigt</h3><div class="say"><p>Varsågod Per. Tack ordförande. Jag yrkar bifall till förslaget om nya cykelbanor i centrum och på landsbygden.</p></div></div><div class="turn" data-party="S" id="t-54" data-pagefind-title="Eva Ek (S), 0:54"><h3><a class="who" href="/selftest/lang/">Eva Ek</a></h3><div class="say"><p>Det här är en bra satsning för hela kommunen och vi står bakom den. Tack. Replik begärd av Anna Berg, Moderaterna.</p></div></div><div class="turn chair" id="t-56" data-pagefind-title="Ordföranden och övrigt, 0:56"><h3>Ordföranden och övrigt</h3><div class="say"><p>Jag föreslår att vi ajournerar oss i tio minuter och att vi sedan går vidare. Varsågod Per.</p></div></div></main>` },
  { url: "/kommun/selftest/2026-01-01/3-budget/", html: `<main><h1>Budget 2027</h1><div class="turn unnamed" id="t-0" data-pagefind-title="Talare utan namn, 0:00"><h3>Talare utan namn</h3><div class="say"><p>God kväll allihopa och välkomna till vårt sammanträde i kommunfullmäktige. Vi börjar med upprop.</p></div></div></main>` },
  { url: "/kommun/selftest/2026-01-01/1-motets-oppnande/", html: `<main><h1>Mötets öppnande</h1><div class="turn unnamed" id="t-0" data-pagefind-title="Talare utan namn, 0:00"><h3>Talare utan namn</h3><div class="say"><p>God kväll allihopa och välkomna till vårt sammanträde i kommunfullmäktige. Vi börjar med upprop.</p></div></div></main>` },
];
// Three forms with two required fields: one left to the browser's bubbles, one that leaves the page on an empty
// submit, and one done right (novalidate, a message under each field, no navigation).
const formPage = (title, attrs, script = "") => `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body>
<h1>${title}</h1><form ${attrs} action="?skickat=1"><label>A <input name="a" required></label><p class="err"></p><label>B <input name="b" required></label><p class="err"></p><button type="submit" style="min-height:44px">Skicka</button></form>${script}
</body></html>`;
const FORM_PAGES = {
  "form-bubble": formPage("Bubblor", ""),
  "form-leave": formPage("Lämnar sidan", "novalidate"),
  "form-good": formPage("Rätt", "novalidate", `<script>document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); document.querySelectorAll(".err").forEach(function (p) { p.textContent = "Fyll i fältet."; }); });</script>`),
};
// A small page whose web worker fetches 2.1 MB that does not compress, as search does with its index (over the 2 MB total).
const WORKER_PAGE = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Arbetare</title></head><body>
<h1>Arbetare</h1><script>new Worker("/worker.js").onmessage = function (e) { document.title = "Hämtat " + e.data; };</script>
</body></html>`;
// Three fonts of 25 KB, one over the file limit and 75 KB over the size limit. They do not decode; only bytes count.
const FONTS_PAGE = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Typsnitt</title>
<style>@font-face { font-family: a; src: url(/a.woff2) format("woff2"); } @font-face { font-family: b; src: url(/b.woff2) format("woff2"); } @font-face { font-family: c; src: url(/c.woff2) format("woff2"); }</style></head><body>
<h1>Typsnitt</h1><p style="font-family:a">A</p><p style="font-family:b">B</p><p style="font-family:c">C</p>
</body></html>`;
const WORKER_JS = `fetch("/blob.bin").then(function (r) { return r.arrayBuffer(); }).then(function (b) { postMessage(b.byteLength); });\n`;

async function selfTest(browser, out) {
  const dir = join(out, "selftest"); // screenshots of the planted faults
  const site = mkdtempSync(join(tmpdir(), "measure-selftest-"));
  mkdirSync(dir, { recursive: true });
  const CSP_PAGE = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CSP</title></head><body><h1>CSP</h1><script>document.title = "körd";</script></body></html>`;
  for (const d of ["bad", "heavy", "worker", "fonts", "csp", "blank", ...Object.keys(FORM_PAGES), ...Object.keys(EMPTY_PAGES), ...Object.keys(CLEAR_PAGES)]) mkdirSync(join(site, d));
  for (const [d, html] of Object.entries({ ...FORM_PAGES, ...EMPTY_PAGES, ...CLEAR_PAGES, csp: CSP_PAGE, blank: BLANK_PAGE })) writeFileSync(join(site, d, "index.html"), html);
  writeFileSync(join(site, "bad", "index.html"), BAD_PAGE);
  writeFileSync(join(site, "heavy", "index.html"), heavyPage(randomBytes(675 * 1024).toString("base64")));
  writeFileSync(join(site, "worker", "index.html"), WORKER_PAGE);
  writeFileSync(join(site, "worker.js"), WORKER_JS);
  writeFileSync(join(site, "blob.bin"), randomBytes(2150 * 1024));
  writeFileSync(join(site, "fonts", "index.html"), FONTS_PAGE);
  for (const n of ["a", "b", "c"]) writeFileSync(join(site, n + ".woff2"), randomBytes(25 * 1024));
  writeFileSync(join(site, "404.html"), "<!doctype html><title>404</title>");
  const server = await serveDist(site, [[/^\/csp\//, { "content-security-policy": "script-src 'self'" }]]);
  const base = `http://127.0.0.1:${server.address().port}`;
  const pages = [{ type: "self-test", path: "/bad/" }, { type: "self-test heavy", path: "/heavy/" }, { type: "self-test worker", path: "/worker/" }, { type: "self-test fonts", path: "/fonts/" }];
  const start = failures.length;
  textReport(textHits(TEXT_PLANTS, PLANT_CSS, { words: ["Kalix"] }).hits, Infinity);
  try {
    const matrix = [await runType(browser, base, pages[0], dir), [], [], []];
    const phone = [];
    for (const pg of pages) {
      const runs = [await phoneRun(browser, base, pg)];
      if (runs[0].lcp?.t > BUDGET.lcpMs) for (let k = 0; k < 2; k++) runs.push(await phoneRun(browser, base, pg));
      phone.push(runs);
    }
    judge(pages, matrix, phone, await inpRun(browser, base, "/heavy/"));
    for (const d of Object.keys(FORM_PAGES)) await formRun(browser, base, `/${d}/`);
    for (const d of Object.keys(CLEAR_PAGES)) await clearRun(browser, base, `/${d}/`);
    for (const d of [...Object.keys(EMPTY_PAGES), "csp"]) {
      const pg = { type: "self-test", path: `/${d}/` };
      judgeView(pg, await runView(browser, base, pg, { ...SIZES[1], scheme: "light", label: "1366 light", empty: true }, dir));
    }
    await emptyEverywhere(browser, base, ["/empty/", "/columns/"]);
    for (const d of ["blank", "columns"]) await blankRun(browser, base, `/${d}/`);
  } finally { server.close(); }
  const found = failures.splice(start);
  const hit = ([check, page, re, , view]) => found.some(f => f.check === check && f.page === page && (!view || view.test(f.view)) && re.test(f.value + " " + f.detail));
  const missed = SELFTEST_EXPECT.filter(e => !hit(e)).map(e => `${e[0]} missed ${e[3]}`);
  const false_alarms = SELFTEST_MUST_NOT.filter(hit).map(e => `${e[0]} fired on ${e[3]}`);
  for (const m of missed) fail("runner self-test", "selftest", "-", "detector missed", m);
  for (const m of false_alarms) fail("runner self-test", "selftest", "-", "false alarm", m);
  return { caught: SELFTEST_EXPECT.length - missed.length, of: SELFTEST_EXPECT.length, missed, false_alarms, found };
}

// ---------- main ----------
async function main() {
  const out = resolve(process.argv[2] || "measure");
  mkdirSync(out, { recursive: true });
  const base0 = (process.env.BASE_URL ?? "").trim().replace(/\/+$/, "");
  const report = { started: new Date().toISOString(), base_url: base0 || null, budgets: BUDGET, phone_profile: PHONE, window_ms: WINDOW_MS };
  report.build = await buildStamp(base0);
  console.log(`build stamp: dist/build.txt ${report.build.local}, expected ${report.build.expected} (${report.build.expected_from})${base0 ? `, live ${report.build.live ?? report.build.error}` : ""}`);
  const { pages, counts, meetings } = pickPages();
  report.counts = counts;
  console.log(`page types: ${pages.map(p => `${p.type} ${p.path}`).join(", ")}`);
  const text = textAsserts();
  report.text = { files: text.files, hits: text.hits };
  console.log(`text asserts: ${text.files} HTML files, ${Object.values(text.hits).reduce((n, l) => n + l.length, 0)} hits; the chair's words at the edge of ${text.chairEdges.found} member turns, on the reviewed list: ${Object.entries(text.chairEdges.listed).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ") || "none"}`);

  let server = null, base = base0;
  if (!base0) { server = await serveDist(DIST, vercelHeaders()); base = `http://127.0.0.1:${server.address().port}`; }
  report.served = base0 || "the local build (dist/), served with brotli quality 3 like Vercel";
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  report.browser = "Chromium " + browser.version();
  let matrix, phone = [], inp = null;
  try {
    const s0 = Date.now();
    report.selftest = await selfTest(browser, out);
    console.log(`runner self-test: ${report.selftest.caught} of ${report.selftest.of} planted faults caught, ${report.selftest.false_alarms.length} false alarms, in ${Math.round((Date.now() - s0) / 1000)} s${[...report.selftest.missed, ...report.selftest.false_alarms].map(m => "; " + m).join("")}`);
    const t0 = Date.now();
    matrix = await pool(pages, 4, async pg => {
      const views = await runType(browser, base, pg, out);
      console.log(`${pg.type} ${pg.path}: ${views.length} views, worst CLS ${Math.max(0, ...views.map(v => v.cls ?? 0)).toFixed(3)}, taps under 44 px ${Math.max(0, ...views.map(v => v.small?.length ?? 0))}, sideways in ${views.filter(v => v.sideways).length}, errors ${new Set(views.flatMap(v => v.errors)).size}${views.some(v => v.error) ? ", " + views.find(v => v.error).error : ""}`);
      return views;
    });
    console.log(`views done in ${Math.round((Date.now() - t0) / 1000)} s`);
    const e0 = Date.now(), rest = meetings.filter(p => !pages.some(x => x.path === p));
    report.emptyEverywhere = await emptyEverywhere(browser, base, rest);
    console.log(`empty side on every meeting page: ${rest.length} more pages at 1366 and 1920, ${report.emptyEverywhere.length} views with an empty side, in ${Math.round((Date.now() - e0) / 1000)} s`);
    if (pages.some(p => p.type === "sok")) {
      const b = (report.blank = await blankRun(browser, base, "/sok/"));
      console.log(`blank first screen /sok/ at 1920x1080 before a query: ${b.blank ?? "n/a"}% without ink${b.error ? ", " + b.error : ""}`);
    }
    // Timing runs one at a time, with nothing else on the CPU. A page over the LCP budget gets two more runs.
    for (const pg of pages) {
      const runs = [await phoneRun(browser, base, pg)];
      if (runs[0].lcp?.t > BUDGET.lcpMs) for (let k = 0; k < 2; k++) runs.push(await phoneRun(browser, base, pg));
      phone.push(runs);
      console.log(`phone ${pg.type} ${pg.path}: LCP ${runs.map(r => ms(r.lcp?.t)).join(", ")}, ${kb(runs[0].bytes)} on the wire (${runs[0].requests.length} requests; the page's own CDP session saw ${kb(runs[0].bytesPageSession)}), CLS ${runs[0].cls ?? "n/a"}, document complete at ${ms(runs[0].nav?.responseEnd)}${runs[0].error ? ", " + runs[0].error : ""}`);
    }
    if (text.inpPage) {
      inp = await inpRun(browser, base, text.inpPage);
      console.log(`INP stand-in ${inp.path}: clicks ${inp.clicks.map(k => ms(k.value)).join(", ")}, median ${ms(inp.value)}${inp.error ? ", " + inp.error : ""}`);
    }
    if (pages.some(p => p.type === "sok")) {
      const c = (report.clear = await clearRun(browser, base, "/sok/"));
      console.log(`search clear /sok/?q=Ånge: the note read "${c.before ?? ""}", drawn after Rensa ${c.after ?? "n/a"}${c.error ? ", " + c.error : ""}`);
    }
    if (pages.some(p => p.type === "bevakning")) {
      const f = (report.form = await formRun(browser, base, "/bevakning/", "#pilot"));
      console.log(`form /bevakning/: novalidate ${f.novalidate}, messages under ${f.shown} of ${f.fields} fields, browser bubbles ${f.bubbles}, left the page ${f.left}${f.error ? ", " + f.error : ""}`);
    }
  } finally {
    await browser.close();
    server?.close();
  }
  judge(pages, matrix, phone, inp);
  const groups = grouped();
  const rows = tableRows(pages, matrix, phone, inp);
  Object.assign(report, { result: groups.length ? "FAIL" : "PASS", failures: groups, rows, inp, pages: pages.map((pg, i) => ({ ...pg, views: matrix[i], phone: phone[i] })), finished: new Date().toISOString() });
  writeFileSync(join(out, "measure.json"), JSON.stringify(report, null, 1));
  const md = markdown(report, rows, groups);
  writeFileSync(join(out, "summary.md"), md + "\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
  console.log("");
  for (const r of rows) console.log(`${r.type.padEnd(17)} ${r.path.padEnd(44)} wire ${kb(r.bytes).padStart(9)}  LCP ${(r.lcp == null ? "n/a" : (r.lcp / 1000).toFixed(2) + " s").padStart(7)}  CLS ${(r.cls ?? 0).toFixed(3)}  taps ${String(r.taps).padStart(3)}  sideways ${r.sideways.length}  errors ${r.errors}`);
  console.log("");
  console.log(groups.length ? "GATE RUNNER: FAIL" : "GATE RUNNER: PASS");
  for (const g of groups) console.log("- " + failLine(g));
  return groups.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => process.exit(code), e => {
    console.error(e?.stack ?? e);
    console.log("GATE RUNNER: FAIL");
    console.log(`- runner: ${String(e?.message ?? e).split("\n")[0]}`);
    process.exit(1);
  });
}
