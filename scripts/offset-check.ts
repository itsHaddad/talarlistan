// Offset between a recording's chapter clock and its audio, measured on the chair's spoken hand-overs.
// Usage: bun scripts/offset-check.ts <meeting-id> ...   Prints (time, chapter minus spoken) pairs.
import { findCalls } from "./lib/infer-speakers";
import { norm, parseLabel } from "./lib/people";
const members = JSON.parse(await Bun.file("data/ledamoter.json").text());
for (const id of process.argv.slice(2)) {
  const meta = JSON.parse(await Bun.file(`data/transcripts/${id}.meta.json`).text());
  const code = JSON.parse(await Bun.file(`data/meetings/${id}.json`).text()).kommun.code;
  const w = JSON.parse(await Bun.file(`data/transcripts/${id}.json`).text());
  const segs = w.transcription.map((s: any) => ({ s: s.offsets.from / 1000, e: s.offsets.to / 1000, t: String(s.text).trim() }));
  const chaps = (meta.chapters ?? []).map((c: any) => ({ ...c, p: parseLabel(c.title) })).filter((c: any) => c.p);
  const pts: string[] = [];
  for (const c of findCalls(segs, members[code].people)) {
    if (!c.member) continue;
    const t = segs[c.at + 1].s, last = norm(c.member.name).split(" ").at(-1);
    const d = chaps.filter((x: any) => norm(x.p.name).split(" ").at(-1) === last).map((x: any) => x.start - t).filter((d: number) => Math.abs(d) <= 300).sort((a: number, b: number) => Math.abs(a) - Math.abs(b))[0];
    if (d !== undefined) pts.push(`${Math.round(t / 60)}m:${Math.round(d)}`);
  }
  console.log(`${id}: ${pts.join(" ")}`);
}
