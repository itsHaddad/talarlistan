// Downloads a transcribe run's artifacts and merges each recording's shards into one transcript.
// Usage: bun scripts/fetch-transcripts.ts <run-id> [<run-id> ...]
// Writes data/transcripts/<id>.json (whisper-style { transcription: [...] } on the full timeline)
// and data/transcripts/<id>.meta.json. A recording is merged only when every shard is present.
import { mkdirSync, readdirSync, readFileSync, existsSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const REPO = "itsHaddad/talarlistan";
const runs = process.argv.slice(2);
if (!runs.length) throw new Error("usage: fetch-transcripts.ts <run-id> ...");
const dir = mkdtempSync(join(process.env.TALARLISTAN_TMP ?? tmpdir(), "tl-run-"));
for (const run of runs) {
  const p = Bun.spawnSync(["gh", "run", "download", run, "-R", REPO, "-D", join(dir, run)], { stderr: "pipe" });
  if (p.exitCode !== 0) console.error(`run ${run}: ${p.stderr.toString().trim()}`);
}

type Shard = { meta: any; segs: any[] };
const byId = new Map<string, Shard[]>();
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
for (const f of walk(dir).filter(f => f.endsWith(".meta.json"))) {
  const meta = JSON.parse(readFileSync(f, "utf8"));
  const wf = f.replace(/\.meta\.json$/, ".json");
  if (!existsSync(wf)) continue;
  const w = JSON.parse(readFileSync(wf, "utf8"));
  const segs = (w.transcription ?? []).map((s: any) => ({ ...s, offsets: { from: s.offsets.from + meta.from * 1000, to: s.offsets.to + meta.from * 1000 } }));
  byId.set(meta.id, [...(byId.get(meta.id) ?? []), { meta, segs }]);
}

const queueFiles = readdirSync("queue").filter(f => f.endsWith(".json")).map(f => JSON.parse(readFileSync(join("queue", f), "utf8")) as any[]);
const expected = (id: string) => new Set(queueFiles.flat().filter(q => q.id === id && q.shard !== undefined).map(q => q.shard));

mkdirSync("data/transcripts", { recursive: true });
for (const [id, shards] of byId) {
  shards.sort((a, b) => a.meta.from - b.meta.from);
  const want = expected(id);
  const have = new Set(shards.map(s => s.meta.shard));
  const missing = [...want].filter(s => !have.has(s));
  if (missing.length) { console.log(`${id}: missing shards ${missing.join(",")}, not merged`); continue; }
  // Overlaps at fixed cuts: keep a segment only if it starts after the previous kept one ended.
  const merged: any[] = [];
  for (const s of shards) for (const seg of s.segs) {
    const last = merged.at(-1);
    if (last && seg.offsets.from < last.offsets.to - 500) continue;
    merged.push(seg);
  }
  const first = shards[0].meta;
  const audioSec = shards.reduce((n, s) => Math.max(n, s.meta.from + s.meta.audioSec), 0);
  await Bun.write(`data/transcripts/${id}.json`, JSON.stringify({ model: first.model, transcription: merged.map(s => ({ offsets: s.offsets, text: s.text })) }));
  await Bun.write(`data/transcripts/${id}.meta.json`, JSON.stringify({
    ...first, shard: undefined, from: 0, audioSec,
    whisperSec: shards.reduce((n, s) => n + s.meta.whisperSec, 0), shards: shards.length,
  }, null, 1));
  console.log(`${id}: ${shards.length} shards, ${merged.length} segments, ${(audioSec / 3600).toFixed(1)} h`);
}
