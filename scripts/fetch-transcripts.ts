// Downloads a transcribe run's artifacts and merges each recording's shards into one transcript.
// Usage: bun scripts/fetch-transcripts.ts <run-id> [<run-id> ...]
// Writes data/transcripts/<id>.json (whisper-style { transcription: [...] } on the full timeline)
// and data/transcripts/<id>.meta.json. A recording is merged only when every shard is present.
import { mkdirSync, readdirSync, readFileSync, existsSync, mkdtempSync, renameSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const REPO = "itsHaddad/talarlistan";
const runs = process.argv.slice(2);
if (!runs.length) throw new Error("usage: fetch-transcripts.ts <run-id> ...");
// Artifacts are cached in data/raw/artifacts/<run>/<name>/ (gitignored). The list is paged through the API
// because the installed gh (2.4) stops `gh run download` after the first 100 artifacts.
const dir = "data/raw/artifacts";
const tmp = mkdtempSync(join(process.env.TALARLISTAN_TMP ?? tmpdir(), "tl-zip-"));
const sh = (cmd: string[]) => { const p = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" }); return { ok: p.exitCode === 0, out: p.stdout.toString(), err: p.stderr.toString().trim() }; };
for (const run of runs) {
  const list = sh(["gh", "api", "--paginate", `repos/${REPO}/actions/runs/${run}/artifacts?per_page=100`, "--jq", ".artifacts[] | select(.expired | not) | \"\\(.id) \\(.name)\""]);
  if (!list.ok) { console.error(`run ${run}: ${list.err}`); continue; }
  const arts = list.out.trim().split("\n").filter(Boolean).map(l => { const [id, name] = l.split(" "); return { id, name }; });
  mkdirSync(join(dir, run), { recursive: true });
  const todo = arts.filter(a => !existsSync(join(dir, run, a.name)));
  let failed = 0;
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(todo.slice(i, i + 6).map(async a => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const zip = join(tmp, `${a.id}.zip`);
        const p = Bun.spawn(["gh", "api", `repos/${REPO}/actions/artifacts/${a.id}/zip`], { stdout: Bun.file(zip), stderr: "pipe" });
        const part = join(dir, run, a.name + ".part");
        if ((await p.exited) === 0 && sh(["unzip", "-q", "-o", zip, "-d", part]).ok) { renameSync(part, join(dir, run, a.name)); return; }
      }
      failed++;
    }));
  }
  console.log(`run ${run}: ${arts.length} artifacts, ${todo.length - failed} downloaded now, ${failed} failed`);
}

type Shard = { meta: any; segs: any[] };
// Runs are read in the order given, and a shard from a later run replaces the same shard from an earlier
// one (a re-run after a fix wins over the failed or empty first attempt).
const byKey = new Map<string, Shard>();
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
for (const run of runs) {
  if (!existsSync(join(dir, run))) continue;
  for (const f of walk(join(dir, run)).filter(f => f.endsWith(".meta.json") && !f.includes(".part/"))) {
    const meta = JSON.parse(readFileSync(f, "utf8"));
    const wf = f.replace(/\.meta\.json$/, ".json");
    if (!existsSync(wf)) continue;
    const w = JSON.parse(readFileSync(wf, "utf8"));
    const segs = (w.transcription ?? []).map((s: any) => ({ ...s, offsets: { from: s.offsets.from + meta.from * 1000, to: s.offsets.to + meta.from * 1000 } }));
    byKey.set(`${meta.id}\t${meta.shard ?? ""}`, { meta, segs });
  }
}
const byId = new Map<string, Shard[]>();
for (const s of byKey.values()) byId.set(s.meta.id, [...(byId.get(s.meta.id) ?? []), s]);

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
  // A council meeting gives 400-900 segments an hour; far fewer means the audio was not heard (a silent
  // or cancelled channel), so nothing is published from it until a re-run fixes it.
  const perHour = merged.length / Math.max(audioSec / 3600, 0.01);
  const emptyShards = shards.filter(s => s.segs.length === 0 && s.meta.audioSec > 600).map(s => s.meta.shard);
  if (perHour < 60) { console.log(`${id}: only ${Math.round(perHour)} segments an hour, not merged (check audio)`); continue; }
  if (emptyShards.length) console.log(`${id}: note, empty shards ${emptyShards.join(",")}`);
  await Bun.write(`data/transcripts/${id}.json`, JSON.stringify({ model: first.model, transcription: merged.map(s => ({ offsets: s.offsets, text: s.text })) }));
  await Bun.write(`data/transcripts/${id}.meta.json`, JSON.stringify({
    ...first, shard: undefined, from: 0, audioSec,
    whisperSec: shards.reduce((n, s) => n + s.meta.whisperSec, 0), shards: shards.length,
  }, null, 1));
  console.log(`${id}: ${shards.length} shards, ${merged.length} segments, ${(audioSec / 3600).toFixed(1)} h`);
}
