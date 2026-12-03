/**
 * talarlistan-api: anonymous page counts and pilot sign-ups for Talarlistan. Free tier: a Worker and a D1 database.
 *
 * POST /hit    body {"p": path, "r": referring host, "s": ?ref= source}  -> one counter per (UTC day, path, ref, src, country) goes up.
 * POST /pilot  body {"name", "org", "email", "watch"}                     -> one row in pilot.
 * GET  /stats/<STATS_KEY>                                                -> totals for the mission monitor (no personal data).
 *
 * No IP, user agent, cookie or identifier is stored. The site calls these same-origin through /api/* (vercel.json).
 */
export interface Env { DB: D1Database; STATS_KEY?: string }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api/, "").replace(/\/+$/, "");
    // Totals for the mission monitor (Missions http-json collector). Page views stand in for visitors;
    // our own checks carry ?ref=check and are left out. A channel is a referring site or ?ref= source.
    if (req.method === "GET" && env.STATS_KEY && path === `/stats/${env.STATS_KEY}`) {
      const one = async (sql: string) => ((await env.DB.prepare(sql).first()) as any)?.n ?? 0;
      return json({
        views_total: await one("SELECT COALESCE(SUM(n), 0) AS n FROM hits WHERE src <> 'check'"),
        views_14d: await one("SELECT COALESCE(SUM(n), 0) AS n FROM hits WHERE src <> 'check' AND day >= date('now', '-13 days')"),
        channels: await one("SELECT COUNT(*) AS n FROM (SELECT CASE WHEN src <> '' THEN 'src:' || src ELSE 'ref:' || ref END AS ch FROM hits WHERE src <> 'check' AND (src <> '' OR ref <> '') GROUP BY ch)"),
        pilot_signups: await one("SELECT COUNT(*) AS n FROM pilot"),
      });
    }
    if (req.method !== "POST") return json({ ok: false }, 405);
    const country = clip((req as any).cf?.country, 2);
    let body: any = {};
    try { body = JSON.parse(await req.text()); } catch { return json({ ok: false }, 400); }

    if (path === "/hit") {
      const p = clip(body.p, 200);
      if (!p.startsWith("/")) return json({ ok: false }, 400);
      const day = new Date().toISOString().slice(0, 10);
      await env.DB.prepare("INSERT INTO hits (day, path, ref, src, country, n) VALUES (?1, ?2, ?3, ?4, ?5, 1) ON CONFLICT (day, path, ref, src, country) DO UPDATE SET n = n + 1")
        .bind(day, p, clip(body.r, 80).toLowerCase(), clip(body.s, 40).toLowerCase(), country).run();
      return json({ ok: true });
    }

    if (path === "/pilot") {
      const row = { name: clip(body.name, 120), org: clip(body.org, 160), email: clip(body.email, 200), watch: clip(body.watch, 2000) };
      if (!row.name || !row.org || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email) || !row.watch) return json({ ok: false }, 400);
      await env.DB.prepare("INSERT INTO pilot (at, name, org, email, watch, country) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(new Date().toISOString(), row.name, row.org, row.email, row.watch, country).run();
      return json({ ok: true });
    }
    return json({ ok: false }, 404);
  },
};
