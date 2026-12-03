// Small HTML helpers and the page shell.
export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const SITE = {
  name: "Talarlistan",
  url: process.env.SITE_URL ?? "https://talarlistan.vercel.app",
  // Same-origin /api on Vercel (vercel.json rewrites it to the Worker); none in a local build.
  api: process.env.SITE_API ?? (process.env.VERCEL ? "/api" : ""),
  tagline: "Vad som sägs i Sveriges kommunfullmäktige",
};

// The eight parties in the Riksdag get their colour (style.css, .p[data-party]); local parties share one grey.
export const NATIONAL = ["V", "S", "MP", "C", "L", "KD", "M", "SD"] as const;
// Everyday names; Valmyndigheten's registered names ("Arbetarepartiet-Socialdemokraterna") stay in title attributes.
export const PARTY_NAMES: Record<string, string> = {
  V: "Vänsterpartiet", S: "Socialdemokraterna", MP: "Miljöpartiet", C: "Centerpartiet", L: "Liberalerna", KD: "Kristdemokraterna", M: "Moderaterna", SD: "Sverigedemokraterna",
};
export const partyKey = (p: string | null) => (p && (NATIONAL as readonly string[]).includes(p.toUpperCase()) ? p.toUpperCase() : "x");
export const partyName = (p: string | null, registered?: string | null) => (p && PARTY_NAMES[p.toUpperCase()]) || registered || p || "";
export const party = (p: string | null, name?: string | null) =>
  p ? `<span class="p" data-party="${partyKey(p)}" title="${esc(partyName(p, name))}">${esc(p)}</span>` : "";

const LOGO = `<svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true"><rect x="2" y="4" width="28" height="20" rx="6" fill="currentColor" opacity=".12"/><path d="M8 11h16M8 16h11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M10 24l-2 5 7-5" fill="currentColor" opacity=".12"/></svg>`;
const SUN = `<svg class="sun" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`;
const MOON = `<svg class="moon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/></svg>`;

// The one inline script: the chosen theme before first paint, and the browser bar's colour with it. An address with a
// query hides /sok/'s start panel, and on /sok/ starts the search engine and fetches the first five hits while the rest of
// the page loads; Pagefind's UI then finds the engine running and the hits cached, as both import the same module.
// Its SHA-256 is in the Content-Security-Policy (vercel.json); build.ts checks they match.
export const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t){document.documentElement.dataset.theme=t;document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=t==="dark"?"#101216":"#f7f6f2"})}var q=new URLSearchParams(location.search).get("q");if(q){document.documentElement.classList.add("has-q");if(location.pathname==="/sok/")import("/pagefind/pagefind.js").then(function(p){return p.search(q)}).then(function(r){return Promise.all(r.results.slice(0,5).map(function(x){return x.data()}))}).catch(function(){})}}catch(e){}`;

export type PageOpts = {
  path: string; title: string; description: string; body: string; section?: string;
  jsonld?: object; noindex?: boolean; head?: string; scripts?: string;
};

// The footer's status line, set once by build.ts from the data ("Uppdaterad 3 december 2026 · 31 kommuner · …").
let status = "";
export const setStatus = (s: string) => { status = s; };

export function page(o: PageOpts): string {
  const full = o.path === "/" ? `${SITE.name}: ${SITE.tagline}` : `${o.title} | ${SITE.name}`;
  const nav = [["/kommuner/", "Kommuner"], ["/amne/", "Ämnen"], ["/sok/", "Sök"], ["/om/", "Om"]]
    .map(([h, l]) => `<a href="${h}"${o.section === h ? ' aria-current="page"' : ""}>${l}</a>`).join("");
  return `<!doctype html>
<html lang="sv">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${SITE.url}${o.path}">
${o.noindex ? '<meta name="robots" content="noindex">' : ""}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE.name}">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.description)}">
<meta property="og:url" content="${SITE.url}${o.path}">
<meta property="og:locale" content="sv_SE">
<meta name="theme-color" content="#f7f6f2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#101216" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/talarlistan-serif-650.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/style.css?v=${BUILD}">
<script>${THEME_SCRIPT}</script>
${o.head ?? ""}
${o.jsonld ? `<script type="application/ld+json">${JSON.stringify(o.jsonld).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body${SITE.api ? ` data-api="${esc(SITE.api)}"` : ""}>
<a class="skip" href="#main">Till innehållet</a>
<header class="top"><div class="wrap">
<a class="brand" href="/">${LOGO}<span>${SITE.name}</span></a>
<nav class="nav" aria-label="Huvudmeny">${nav}</nav>
<button class="theme" type="button" aria-label="Byt mellan ljust och mörkt läge" title="Ljust eller mörkt">${SUN}${MOON}</button>
</div></header>
<main id="main">${o.body}</main>
<footer class="foot"><div class="wrap">
<div class="foot-grid">
<div class="foot-about"><a class="brand" href="/">${LOGO}<span>${SITE.name}</span></a><p>${esc(SITE.tagline)}, maskinellt utskrivet från kommunernas inspelningar.</p></div>
<nav aria-label="Om Talarlistan"><ul><li><a href="/om/">Om och metod</a></li><li><a href="/bevakning/">Bevakning</a></li><li><a href="/moten/">Alla möten</a></li><li><a href="/integritet/">Integritet och rättelser</a></li></ul></nav>
</div>
${status ? `<p class="status">${status}</p>` : ""}
</div></footer>
<script src="/assets/app.js?v=${BUILD}" defer></script>
${o.scripts ?? ""}
</body>
</html>
`;
}

export const BUILD = Date.now().toString(36);
