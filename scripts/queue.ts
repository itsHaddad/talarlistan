// Picks recordings to transcribe and writes a batch file for the runner workflow.
// Default: the latest finished council meeting per kommun that is not transcribed yet.
// Usage: bun scripts/queue.ts <name> [--per 1] [--before 2026-12-03] [--only 0380,1983] [--max 40]
import { existsSync } from "node:fs";
import { slugify } from "./lib/text";

const a = process.argv.slice(2);
const opt = (k: string, d: string) => (a.includes("--" + k) ? a[a.indexOf("--" + k) + 1] : d);
const name = a[0] && !a[0].startsWith("--") ? a[0] : `batch-${new Date().toISOString().slice(0, 10)}`;
const per = Number(opt("per", "1"));
const before = opt("before", new Date(Date.now() + 864e5).toISOString().slice(0, 10));
const only = a.includes("--only") ? opt("only", "").split(",") : null;
const max = Number(opt("max", "60"));

const recs = JSON.parse(await Bun.file("data/recordings.json").text()) as any[];
const byK = new Map<string, any[]>();
for (const r of recs) {
  if (!r.council || !r.date || !r.hls || r.live || r.date >= before) continue;
  if (only && !only.includes(r.kommun)) continue;
  byK.set(r.kommun, [...(byK.get(r.kommun) ?? []), r]);
}
const out: { id: string; page: string }[] = [];
for (const [, rs] of byK) {
  rs.sort((x, y) => y.date.localeCompare(x.date));
  const seenDates = new Set<string>();
  for (const r of rs) {
    if (seenDates.has(r.date)) continue; // a meeting split over two videos: take the first for now
    seenDates.add(r.date);
    const id = `${slugify(r.kommunName)}-${r.date}`;
    if (existsSync(`data/transcripts/${id}.json`)) continue;
    out.push({ id, page: r.page });
    if (seenDates.size >= per) break;
  }
}
out.splice(max);
await Bun.write(`queue/${name}.json`, JSON.stringify(out, null, 1) + "\n");
console.log(`queue/${name}.json: ${out.length} recordings`);
