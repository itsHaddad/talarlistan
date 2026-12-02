// Finds where each kommun publishes its council (kommunfullmäktige) videos.
// For every kommun site: sitemap URLs and a two-level crawl from the home page pick candidate pages
// about the council and its webcasts; each candidate is searched for known video platforms.
// Light HTTP only. Usage: bun scripts/discover.ts [--only 0114,1980] [--concurrency 10]
import { get, pool } from "./lib/http";

type Kommun = { code: string; name: string; website: string | null };
type Found = { code: string; name: string; website: string; platforms: Record<string, string[]>; pages: string[]; fetched: number; errors: number; sitemap: boolean };

const PLATFORMS: [string, RegExp][] = [
  ["quickchannel", /https?:\/\/(?:play\.quickchannel\.com\/[^\s"'<>\\)]+|[a-z0-9-]+\.quickchannel\.com\/[^\s"'<>\\)]*|qcnl\.tv\/[^\s"'<>\\)]+)/gi],
  ["screen9", /https?:\/\/[a-z0-9.-]*screen9\.(?:com|tv|net)\/[^\s"'<>\\)]+/gi],
  ["youtube", /https?:\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:embed\/[\w-]+|watch\?v=[\w-]+|channel\/[\w-]+|@[\w.%-]+|c\/[\w.%-]+|user\/[\w.-]+|playlist\?list=[\w-]+|live\/[\w-]+)|youtu\.be\/[\w-]+)/gi],
  ["vimeo", /https?:\/\/(?:player\.)?vimeo\.com\/(?:video\/|event\/|showcase\/|channels\/)?[\w\/-]+/gi],
  ["solidtango", /https?:\/\/[a-z0-9.-]*solidtango\.com\/[^\s"'<>\\)]+/gi],
  ["mediaflow", /https?:\/\/[a-z0-9.-]*mediaflow(?:pro)?\.(?:com|se)\/[^\s"'<>\\)]+/gi],
  ["kaltura", /https?:\/\/[a-z0-9.-]*kaltura\.com\/[^\s"'<>\\)]+/gi],
  ["ilos", /https?:\/\/[a-z0-9.-]*ilosvideos\.com\/[^\s"'<>\\)]+/gi],
  ["streamio", /https?:\/\/[a-z0-9.-]*streamio\.(?:com|se)\/[^\s"'<>\\)]+/gi],
  ["twentythree", /https?:\/\/[a-z0-9.-]*(?:23video\.com|twentythree\.(?:net|com))\/[^\s"'<>\\)]+/gi],
  ["bambuser", /https?:\/\/[a-z0-9.-]*bambuser\.com\/[^\s"'<>\\)]+/gi],
  ["dreambroker", /https?:\/\/[a-z0-9.-]*dreambroker\.com\/[^\s"'<>\\)]+/gi],
  ["vbrick", /https?:\/\/[a-z0-9.-]*vbrick\.com\/[^\s"'<>\\)]+/gi],
  ["livearena", /https?:\/\/[a-z0-9.-]*livearena\.com\/[^\s"'<>\\)]+/gi],
  ["ustream", /https?:\/\/[a-z0-9.-]*(?:ustream\.tv|video\.ibm\.com)\/[^\s"'<>\\)]+/gi],
  ["facebook", /https?:\/\/(?:www\.)?facebook\.com\/[^\s"'<>\\)]*\/(?:videos|live)[^\s"'<>\\)]*/gi],
  ["netpublicator", /https?:\/\/[a-z0-9.-]*netpublicator\.com\/[^\s"'<>\\)]+/gi],
  ["meetingsplus", /https?:\/\/[a-z0-9.-]*\/(?:MeetingsPlus|meetingsplus)[^\s"'<>\\)]*/gi],
  ["sitevision-video", /https?:\/\/[a-z0-9.-]*(?:kfplay|webbtv|webb-tv|play)\.[a-z0-9.-]+\.se\/[^\s"'<>\\)]*/gi],
];

const COUNCIL = /fullm[aä]ktige|fullmaktige|kf-?m[oö]te/i;
const WEBCAST = /webb-?tv|webbs[aä]nd|s[aä]ndning|direkts[aä]nd|livesand|play|titta|se-och-|film|video|inspelade|webcast/i;
const NAV = /politik|demokrati|fullm|beslut|kommun-och|kommunen|styrning|organisation/i;

function abs(base: string, href: string): string | null {
  try { const u = new URL(href.replace(/&amp;/g, "&"), base); u.hash = ""; return u.href; } catch { return null; }
}
function links(base: string, html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) { const u = abs(base, m[1]); if (u) out.add(u); }
  return [...out];
}
function sameSite(a: string, b: string): boolean {
  try { const ha = new URL(a).hostname.replace(/^www\./, ""), hb = new URL(b).hostname.replace(/^www\./, ""); return ha === hb || ha.endsWith("." + hb) || hb.endsWith("." + ha); } catch { return false; }
}
function score(u: string, text = ""): number {
  const s = decodeURIComponent(u) + " " + text;
  return (COUNCIL.test(s) ? 2 : 0) + (WEBCAST.test(s) ? 2 : 0) + (NAV.test(s) ? 1 : 0) - (/\.(pdf|docx?|xlsx?|jpe?g|png|zip)(\?|$)/i.test(u) ? 9 : 0) - (/\/(nyheter|news|press|arkiv\/nyhet)/i.test(u) ? 1 : 0);
}

async function sitemapUrls(site: string): Promise<string[]> {
  const origin = new URL(site).origin;
  const robots = await get(origin + "/robots.txt", { timeout: 15 });
  const maps = new Set<string>([...robots.body.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(m => m[1]));
  if (!maps.size) { maps.add(origin + "/sitemap.xml"); maps.add(origin + "/sitemap_index.xml"); }
  const urls: string[] = [];
  const queue = [...maps].slice(0, 4);
  let fetched = 0;
  while (queue.length && fetched < 25 && urls.length < 60000) {
    const m = queue.shift()!; fetched++;
    if (/\.gz(\?|$)/.test(m)) continue;
    const r = await get(m, { timeout: 25, maxBytes: 30_000_000 });
    if (r.status !== 200 || !/<(urlset|sitemapindex)/i.test(r.body.slice(0, 3000))) continue;
    const locs = [...r.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(x => x[1].replace(/&amp;/g, "&"));
    if (/<sitemapindex/i.test(r.body.slice(0, 3000))) {
      // Prefer child sitemaps that look like pages over images/news/attachments.
      locs.sort((a, b) => (/(page|sida|content|default)/i.test(b) ? 1 : 0) - (/(page|sida|content|default)/i.test(a) ? 1 : 0));
      queue.push(...locs.filter(l => !/(image|bild|news|nyhet|media|file|attachment)/i.test(l)).slice(0, 20));
    } else urls.push(...locs);
  }
  return urls;
}

function findPlatforms(html: string, into: Record<string, Set<string>>) {
  for (const [name, re] of PLATFORMS) for (const m of html.matchAll(re)) {
    const u = m[0].replace(/&amp;/g, "&").replace(/[.,;]+$/, "");
    (into[name] ??= new Set()).add(u);
  }
}

async function discover(k: Kommun): Promise<Found> {
  const site = k.website!.replace(/^http:\/\//, "https://");
  const found: Record<string, Set<string>> = {};
  const pages: string[] = [];
  let fetched = 0, errors = 0;
  const seen = new Set<string>();
  const visit = async (u: string) => {
    if (seen.has(u) || fetched >= 16) return "";
    seen.add(u); fetched++;
    const r = await get(u, { timeout: 25, maxBytes: 4_000_000 });
    if (r.status !== 200 || !/html/i.test(r.type)) { errors++; return ""; }
    const before = Object.values(found).reduce((n, s) => n + s.size, 0);
    findPlatforms(r.body, found);
    if (Object.values(found).reduce((n, s) => n + s.size, 0) > before) pages.push(r.url);
    return r.body;
  };

  // 1. Sitemap candidates.
  let sm: string[] = [];
  try { sm = await sitemapUrls(site); } catch { /* no sitemap */ }
  const cands = sm.filter(u => sameSite(u, site) && COUNCIL.test(decodeURIComponent(u)))
    .sort((a, b) => score(b) - score(a)).slice(0, 6);

  // 2. Home page and two levels of likely links.
  const home = await visit(site);
  const level1 = links(site, home).filter(u => sameSite(u, site)).sort((a, b) => score(b) - score(a)).filter(u => score(u) >= 1).slice(0, 4);
  for (const u of cands) await visit(u);
  for (const u of level1) {
    const html = await visit(u);
    const level2 = links(u, html).filter(x => sameSite(x, site) && score(x) >= 3).sort((a, b) => score(b) - score(a)).slice(0, 3);
    for (const x of level2) await visit(x);
  }
  // 3. If the council page was found but no player, follow its webcast-looking links once more.
  if (!Object.keys(found).filter(p => p !== "netpublicator" && p !== "meetingsplus").length) {
    for (const u of [...seen].filter(x => COUNCIL.test(decodeURIComponent(x))).slice(0, 2)) {
      const r = await get(u, { timeout: 20, maxBytes: 4_000_000 });
      const more = links(u, r.body).filter(x => WEBCAST.test(decodeURIComponent(x)) && score(x) >= 2).slice(0, 3);
      for (const x of more) await visit(x);
    }
  }
  return {
    code: k.code, name: k.name, website: site, sitemap: sm.length > 0, fetched, errors, pages,
    platforms: Object.fromEntries(Object.entries(found).map(([p, s]) => [p, [...s].slice(0, 40)])),
  };
}

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;
const conc = args.includes("--concurrency") ? Number(args[args.indexOf("--concurrency") + 1]) : 10;
const all: Kommun[] = JSON.parse(await Bun.file("data/kommuner.json").text());
const todo = all.filter(k => k.website && (!only || only.includes(k.code)));
let done = 0;
const results = await pool(todo, conc, async k => {
  const t0 = Date.now();
  let r: Found;
  try { r = await discover(k); } catch (e) { r = { code: k.code, name: k.name, website: k.website!, platforms: {}, pages: [], fetched: 0, errors: 1, sitemap: false }; }
  done++;
  if (done % 10 === 0 || only) console.error(`${done}/${todo.length} ${k.name}: ${Object.keys(r.platforms).join(",") || "-"} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  return r;
});
const out = only ? "data/raw/discovery-sample.json" : "data/discovery.json";
await Bun.write(out, JSON.stringify(results, null, 1));
const count: Record<string, number> = {};
for (const r of results) for (const p of Object.keys(r.platforms)) count[p] = (count[p] ?? 0) + 1;
console.log(JSON.stringify({ kommuner: results.length, withVideo: results.filter(r => Object.keys(r.platforms).some(p => !["netpublicator", "meetingsplus"].includes(p))).length, count }));
