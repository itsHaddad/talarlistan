// Screenshots and layout checks of the built site, run on a GitHub runner (node + Playwright).
// Usage: node scripts/shots.mjs <base-url> <out-dir> <path,path,...>
// For each path: 390x844 (phone), 1366x768 and 1920x1080, light and dark. Records console errors,
// failed requests, sideways scroll, text that overflows its box and tap targets under 44 px on the phone.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const [base, out, list] = process.argv.slice(2);
const paths = (list || "/").split(",").map(s => s.trim()).filter(Boolean);
mkdirSync(out, { recursive: true });
const sizes = [
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "1366", width: 1366, height: 768, mobile: false },
  { name: "1920", width: 1920, height: 1080, mobile: false },
];
const report = [];
const browser = await chromium.launch();
for (const scheme of ["light", "dark"]) for (const s of sizes) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.mobile ? 2 : 1, isMobile: s.mobile, hasTouch: s.mobile, colorScheme: scheme, locale: "sv-SE" });
  for (const p of paths) {
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
    page.on("pageerror", e => errors.push("pageerror: " + e.message));
    page.on("requestfailed", r => errors.push("failed: " + r.url()));
    page.on("response", r => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
    const t0 = Date.now();
    await page.goto(base + p, { waitUntil: "networkidle" });
    if (p.startsWith("/sok/")) await page.waitForTimeout(1500);
    const checks = await page.evaluate((mobile) => {
      const doc = document.documentElement;
      const sideways = doc.scrollWidth > window.innerWidth + 1;
      const overflow = [];
      for (const el of document.querySelectorAll("h1,h2,h3,p,a,button,li,span")) {
        if (el.matches(".skip")) continue;
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > window.innerWidth + 1 || r.left < -1)) overflow.push(el.tagName + ": " + (el.textContent || "").trim().slice(0, 40));
      }
      const small = [];
      if (mobile) for (const el of document.querySelectorAll("a,button,input,summary")) {
        if (el.matches(".skip")) continue;
        let r = el.getBoundingClientRect(); const st = getComputedStyle(el);
        const after = getComputedStyle(el, "::after");
        if (after.content !== "none" && after.position === "absolute" && el.offsetParent) r = el.offsetParent.getBoundingClientRect();
        const label = el.tagName === "INPUT" && (el.closest("label") || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)));
        if (label) { const lr = label.getBoundingClientRect(); if (lr.width * lr.height > r.width * r.height) r = lr; }
        if (!r.width || st.visibility === "hidden" || st.display === "none") continue;
        const inline = el.tagName === "A" && st.display === "inline" && el.closest("p,li,.src,.crumbs,.note,.r");
        if (!inline && (r.height < 44 || r.width < 44)) small.push(`${el.tagName} ${Math.round(r.width)}x${Math.round(r.height)} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30)}"`);
      }
      return { sideways, scrollWidth: doc.scrollWidth, overflow: overflow.slice(0, 8), small: small.slice(0, 12), height: doc.scrollHeight };
    }, s.mobile);
    const file = `${out}/${p.replace(/^\/|\/$/g, "").replace(/[^A-Za-z0-9._-]+/g, "_") || "home"}-${s.name}-${scheme}.png`;
    await page.screenshot({ path: file, fullPage: false });
    if (s.name !== "1920") await page.screenshot({ path: file.replace(".png", "-full.png"), fullPage: true });
    report.push({ path: p, size: s.name, scheme, ms: Date.now() - t0, errors, ...checks });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
const bad = report.filter(r => r.errors.length || r.sideways || r.overflow.length || r.small.length);
console.log(`${report.length} views, ${bad.length} with findings`);
for (const r of bad) console.log(`${r.path} ${r.size} ${r.scheme}: ${[...r.errors, r.sideways ? `sideways ${r.scrollWidth}` : "", ...r.overflow.map(o => "overflow " + o), ...r.small.map(o => "small " + o)].filter(Boolean).join(" | ")}`);
