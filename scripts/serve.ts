// Serves dist/ for a local look: bun scripts/serve.ts [port]
const root = "dist";
const port = Number(process.argv[2] ?? 4410);
Bun.serve({ port, hostname: "0.0.0.0", async fetch(req) {
  let p = decodeURIComponent(new URL(req.url).pathname);
  if (p.endsWith("/")) p += "index.html";
  let f = Bun.file(root + p);
  if (!(await f.exists()) && !p.includes(".")) f = Bun.file(root + p + "/index.html");
  if (await f.exists()) return new Response(f);
  return new Response(Bun.file(root + "/404.html"), { status: 404, headers: { "content-type": "text/html; charset=utf-8" } });
} });
console.log(`serving ${root} on http://localhost:${port}`);
