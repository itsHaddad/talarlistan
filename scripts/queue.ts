// Picks recordings to transcribe and writes a batch file for the runner workflow.
// Default: the latest finished council meeting per kommun that is not transcribed yet.
// Usage: bun scripts/queue.ts <name> [--per 1] [--before 2026-12-03] [--only 0380,1983] [--max 40]
import { existsSync } from "node:fs";
import { slugify } from "./lib/text";
import { hlsDuration } from "./lib/quickchannel";
import { getMedia } from "./lib/media";
import { pool } from "./lib/http";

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
const picked: { id: string; page: string }[] = [];
for (const [, rs] of byK) {
  rs.sort((x, y) => y.date.localeCompare(x.date));
  const seenDates = new Set<string>();
  for (const r of rs) {
    if (seenDates.has(r.date)) continue; // a meeting split over two videos: take the first for now
    seenDates.add(r.date);
    const id = `${slugify(r.kommunName)}-${r.date}`;
    if (existsSync(`data/transcripts/${id}.json`)) continue;
    picked.push({ id, page: r.page });
    if (seenDates.size >= per) break;
  }
}
picked.splice(max);

// Split each recording into shards of about SHARD seconds, cut at a chapter start (a new speaker or
// agenda item) near each mark so no sentence is cut in half; otherwise a fixed cut with a short overlap.
const SHARD = Number(opt("shard", "2400"));
const out: { id: string; shard: string; page: string; from: number; minutes: number }[] = [];
let totalSec = 0;
await pool(picked, 6, async p => {
  const m = await getMedia(p.page);
  if (!m?.hls) return;
  const dur = m.duration ?? await hlsDuration(m.hls).catch(() => 0);
  if (!dur) return;
  totalSec += dur;
  const starts = m.chapters.map(c => c.start).filter(s => s > 0 && s < dur);
  const cuts = [0];
  for (let mark = SHARD; mark < dur - SHARD / 3; mark += SHARD) {
    const near = starts.filter(s => Math.abs(s - mark) <= SHARD / 4 && s > cuts.at(-1)! + SHARD / 3).sort((a, b) => Math.abs(a - mark) - Math.abs(b - mark))[0];
    cuts.push(near ?? mark);
  }
  cuts.push(dur);
  for (let i = 0; i < cuts.length - 1; i++) {
    const exact = starts.includes(cuts[i + 1]);
    const len = cuts[i + 1] - cuts[i] + (exact || i === cuts.length - 2 ? 0 : 4);
    out.push({ id: p.id, shard: String(i).padStart(2, "0"), page: p.page, from: Math.round(cuts[i] * 10) / 10, minutes: Math.ceil(len / 6) / 10 });
  }
});
out.sort((a, b) => a.id.localeCompare(b.id) || a.shard.localeCompare(b.shard));
await Bun.write(`queue/${name}.json`, JSON.stringify(out, null, 1) + "\n");
console.log(`queue/${name}.json: ${picked.length} recordings, ${out.length} shards, ${(totalSec / 3600).toFixed(1)} h of audio`);
