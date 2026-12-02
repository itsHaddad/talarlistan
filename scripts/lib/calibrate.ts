// Chapter clock against the audio. Some recordings' chapters run on another clock than the video:
// Kalix 2026-04-27 is ~93 s late all day; Lerum 2026-11-19 is ~102 s late for two hours, ~675 s late after
// a break that was cut from the video, and different again later. Measured on the chair's spoken
// hand-overs: every named call is paired with each chapter for someone with the same last name within
// 30 min, and each call keeps the offset that most nearby calls agree with (within 15 s, within an hour).
// Calls with at least two agreeing neighbours are trusted; each chapter moves by the offset of the trusted
// calls nearest to it. Offsets of 8 s or less are left alone.
import { findCalls, type Seg } from "./infer-speakers";
import { norm, parseLabel, type Member } from "./people";

export type Chapter = { title: string; start: number; level: number };
export type ClockInfo = { pairs: number; trusted: number; offsets: Record<string, number> };

function clusterMedian(ds: number[]): number | null {
  let best: number[] = [];
  for (const d of ds) { const c = ds.filter(x => Math.abs(x - d) <= 15); if (c.length > best.length) best = c; }
  if (best.length < 2) return null;
  best.sort((a, b) => a - b);
  return best[Math.floor(best.length / 2)];
}

export function calibrate(chapters: Chapter[], segs: Seg[], members: Member[]): { chapters: Chapter[]; info: ClockInfo } {
  const named = chapters.map(c => ({ c, p: parseLabel(c.title) })).filter(x => x.p) as { c: Chapter; p: { name: string } }[];
  const lastOf = (name: string) => norm(name).split(" ").at(-1)!;
  const calls: { t: number; ds: number[] }[] = [];
  if (named.length) for (const call of findCalls(segs, members)) {
    if (!call.member) continue;
    const t = segs[call.at + 1]?.s;
    if (t === undefined) continue;
    const last = lastOf(call.member.name);
    const ds = named.filter(x => lastOf(x.p.name) === last).map(x => x.c.start - t).filter(d => Math.abs(d) <= 1800);
    if (ds.length) calls.push({ t, ds });
  }
  // Each call's best-supported offset.
  const pairs: { t: number; d: number; support: number }[] = calls.map((c, i) => {
    let best = { d: c.ds.sort((a, b) => Math.abs(a) - Math.abs(b))[0], support: -1 };
    for (const d of c.ds) {
      let support = 0;
      for (let j = 0; j < calls.length; j++) if (j !== i && Math.abs(calls[j].t - c.t) <= 3600 && calls[j].ds.some(x => Math.abs(x - d) <= 15)) support++;
      if (support > best.support || (support === best.support && Math.abs(d) < Math.abs(best.d))) best = { d, support };
    }
    return { t: c.t, d: best.d, support: best.support };
  });
  const trusted = pairs.filter(p => p.support >= 2);
  const info: ClockInfo = { pairs: pairs.length, trusted: trusted.length, offsets: {} };
  if (!trusted.length) return { chapters, info };
  const offsetAt = (c: number): number => {
    const near = [...trusted].sort((a, b) => Math.abs(a.t + a.d - c) - Math.abs(b.t + b.d - c)).slice(0, 7).filter(p => Math.abs(p.t + p.d - c) <= 7200);
    const m = clusterMedian(near.map(p => p.d));
    return m !== null && Math.abs(m) > 8 ? m : 0;
  };
  const out = chapters.map(c => {
    const o = offsetAt(c.start);
    if (o) info.offsets[String(Math.round(o))] = (info.offsets[String(Math.round(o))] ?? 0) + 1;
    return o ? { ...c, start: Math.max(0, Math.round((c.start - o) * 10) / 10) } : c;
  });
  return { chapters: out.sort((a, b) => a.start - b.start), info };
}
