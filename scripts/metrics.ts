// Reads the live counters in D1 and records them as mission metrics.
// Usage: bun scripts/metrics.ts [--dry]
// Page views stand in for visitors: the site stores no identifiers, so unique visitors cannot be counted.
// Our own checks carry ?ref=check and are left out.
import { join } from "node:path";

const dry = process.argv.includes("--dry");
const MISSION = join(process.env.HOME ?? "", ".claude/skills/Missions/Tools/Mission.ts");
const MISSIONS_DIR = join(process.env.HOME ?? "", "projects/missions");

function d1(sql: string): any[] {
  const p = Bun.spawnSync(["bunx", "wrangler", "d1", "execute", "talarlistan", "--remote", "--json", "--command", sql], { cwd: "worker", stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString().slice(-400));
  return JSON.parse(p.stdout.toString())[0]?.results ?? [];
}

const own = "src <> 'check'";
const total = d1(`SELECT COALESCE(SUM(n), 0) AS n FROM hits WHERE ${own}`)[0].n;
const last14 = d1(`SELECT COALESCE(SUM(n), 0) AS n FROM hits WHERE ${own} AND day >= date('now', '-13 days')`)[0].n;
// A channel is a referring site or a ?ref= source that sent at least one view; direct visits are not a channel.
const channels = d1(`SELECT COUNT(*) AS n FROM (SELECT CASE WHEN src <> '' THEN 'src:' || src ELSE 'ref:' || ref END AS ch FROM hits WHERE ${own} AND (src <> '' OR ref <> '') GROUP BY ch)`)[0].n;
const signups = d1(`SELECT COUNT(*) AS n FROM pilot`)[0].n;

const metrics: [string, number][] = [
  ["web.visitors_total", total],
  ["web.visitors_14d", last14],
  ["web.channels_with_traffic", channels],
  ["b2b.pilot_signups", signups],
];
for (const [k, v] of metrics) {
  console.log(`${k} = ${v}`);
  if (dry) continue;
  const p = Bun.spawnSync(["bun", MISSION, "metric", "talarlistan", k, String(v), "--source", "d1"], { cwd: MISSIONS_DIR, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) console.error(`  not recorded: ${p.stderr.toString().trim().slice(-200)}`);
}
