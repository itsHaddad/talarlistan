// Tells Bing, Yandex, Seznam and Naver (IndexNow) about every page in the live sitemap. Run once after a
// deploy that adds or changes pages, and only when the site is meant to be found (no X-Robots-Tag: noindex).
// The key file is site/assets/<key>.txt, served at the site root by a rewrite in vercel.json.
// Usage: bun scripts/indexnow.ts [--dry]
const KEY = "8b6476923e34e6f1b903a725880020cd";
const SITE = process.env.SITE_URL ?? "https://talarlistan.vercel.app";
const host = new URL(SITE).host;

const head = await fetch(SITE + "/", { method: "HEAD" });
if (/noindex/i.test(head.headers.get("x-robots-tag") ?? "")) { console.error("The live site still sends X-Robots-Tag: noindex. Remove it and deploy first."); process.exit(1); }
const keyFile = await fetch(`${SITE}/${KEY}.txt`);
if (!keyFile.ok || (await keyFile.text()).trim() !== KEY) { console.error(`The key file ${SITE}/${KEY}.txt is not live.`); process.exit(1); }

const xml = await (await fetch(SITE + "/sitemap.xml")).text();
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).filter(u => new URL(u).host === host);
console.log(`${urls.length} URLs in the sitemap`);
if (process.argv.includes("--dry")) process.exit(0);
for (let i = 0; i < urls.length; i += 10000) {
  const r = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST", headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls.slice(i, i + 10000) }),
  });
  console.log(`IndexNow: HTTP ${r.status} for ${Math.min(10000, urls.length - i)} URLs`);
  if (r.status >= 300) process.exit(1);
}
