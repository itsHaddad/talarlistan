// Measures speaker inference against meetings that have the speaker system's chapters.
// For each inferred named hand-over: who do the chapters say is speaking 5 s into the turn?
// Usage: bun scripts/eval-infer.ts [id ...]   (default: every built meeting with speakersFrom "chapters")
import { readdirSync } from "node:fs";
import { findCalls } from "./lib/infer-speakers";
import { norm } from "./lib/people";

const members = JSON.parse(await Bun.file("data/ledamoter.json").text());
let ids = process.argv.slice(2);
if (!ids.length) ids = readdirSync("data/meetings").filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));
let right = 0, wrong = 0, unknown = 0, chapterTurns = 0, found = 0;
const byCue: Record<string, [number, number]> = {};
const verbose = process.env.V === "1";
for (const id of ids) {
  const m = JSON.parse(await Bun.file(`data/meetings/${id}.json`).text());
  if (m.speakersFrom !== "chapters") continue;
  const w = JSON.parse(await Bun.file(`data/transcripts/${id}.json`).text());
  const segs = w.transcription.map((s: any) => ({ s: s.offsets.from / 1000, e: s.offsets.to / 1000, t: String(s.text).trim() }));
  const turns = m.items.flatMap((i: any) => i.turns);
  // Who holds most of the first 30 s of the turn according to the chapters (operators click a few seconds late).
  const who = (t: number) => {
    const share = new Map<string, number>();
    for (const x of turns) { const o = Math.min(t + 30, x.end) - Math.max(t, x.start); if (o > 0 && x.speaker) share.set(x.speaker, (share.get(x.speaker) ?? 0) + o); }
    const top = [...share].sort((p, q) => q[1] - p[1])[0];
    return top && top[1] >= 10 ? m.speakers[top[0]]?.name ?? null : null;
  };
  const calls = findCalls(segs, members[m.kommun.code]?.people ?? []);
  let r = 0, wr = 0, u = 0;
  for (const c of calls) {
    if (!c.member) continue;
    const start = segs[c.at + 1]?.s; if (start === undefined) continue;
    const truth = who(start);
    if (!truth) { u++; if (verbose) console.log(`  ?  ${Math.round(start)}s ${c.member.name} [${c.cue}] | ${segs[c.at].t.slice(0, 90)}`); continue; }
    const bc = (byCue[c.cue] ??= [0, 0]);
    if (norm(truth) === norm(c.member.name)) { r++; bc[0]++; } else bc[1]++;
    if (norm(truth) === norm(c.member.name)) {}
    else { wr++; console.log(`  WRONG ${id} ${Math.round(start)}s inferred ${c.member.name}, chapters say ${truth} [${c.cue}] | ${segs[c.at].t.slice(0, 100)}`); }
  }
  // Recall: named chapter turns that an inferred named call starts within 30 s of.
  const named = turns.filter((x: any) => x.speaker && m.speakers[x.speaker]?.matched);
  const hit = named.filter((x: any) => calls.some(c => c.member && segs[c.at + 1] && Math.abs(segs[c.at + 1].s - x.start) <= 30 && norm(c.member.name) === norm(m.speakers[x.speaker].name))).length;
  console.log(`${id}: ${r} right, ${wr} wrong, ${u} in unnamed time | found ${hit}/${named.length} named chapter turns`);
  right += r; wrong += wr; unknown += u; chapterTurns += named.length; found += hit;
}
console.log("by cue (right, wrong):", JSON.stringify(byCue));
console.log(`TOTAL precision ${(100 * right / Math.max(1, right + wrong)).toFixed(1)}% (${right}/${right + wrong}), recall ${(100 * found / Math.max(1, chapterTurns)).toFixed(1)}% (${found}/${chapterTurns}), ${unknown} in unnamed time`);
