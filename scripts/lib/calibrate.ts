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
export type ClockInfo = { pairs: number; trusted: number; offsets: Record<string, number>; titleOffset?: number; fit?: { items: number; own: number } };

// Agenda titles as a second clock (cold-user check, 2026-12-03). With too few hand-overs to trust, a whole chapter list
// can sit on another clock: Hudiksvall 2026-03-30's chapters run 22 minutes late all meeting, so a land sale held the
// Yalla Trappan debate and every speaker chapter named the wrong person; Arboga 2024-05-30's run ten minutes early.
// An item's own words ("Finflo", "varuförsörjningspolicy") are spoken while it is up: an item fits when a stem of
// one of them is heard between its start (20 s of slack) and the next item's.
const AGENDA_STOP = new Set("kommunfullmäktige kommunfullmäktiges kommunstyrelsen kommunstyrelsens kommunens kommun förslag beslut motion motionen motioner medborgarförslag interpellation interpellationer fråga frågor redovisning rapport revidering reglemente ärenden ärende anmälan delårsrapport budget ledamot ersättare ledamöter avsägelse avsägelser entledigande uppdrag gällande angående inklusive avseende enligt efter under vilket kommunala allmänhetens ledamöters frågestund upprop justering justeringsförrättare protokollsjusterare information informationsärenden delgivningar meddelanden övriga inledning mötet".split(" "));
const NUM_WORDS = ["noll", "ett", "två", "tre", "fyra", "fem", "sex", "sju", "åtta", "nio", "tio", "elva", "tolv", "tretton", "fjorton", "femton", "sexton", "sjutton", "arton", "nitton", "tjugo"];
const stemsOf = (title: string) => [...new Set((title.replace(/^\s*\d+\s*[.:)]?\s*/, "").toLowerCase().match(/\p{L}{5,}/gu) ?? []).filter(w => !AGENDA_STOP.has(w)).map(w => w.slice(0, 7)))];
function spokenStems(segs: Seg[]): Map<string, number[]> {
  const at = new Map<string, number[]>();
  for (const x of segs) for (const w of new Set((x.t.toLowerCase().match(/\p{L}{5,}/gu) ?? []).map(w => w.slice(0, 7)))) { if (!at.has(w)) at.set(w, []); at.get(w)!.push(x.s); }
  return at;
}
/** How many agenda items (with words of their own) are heard inside their own time, with the chapters moved by o. */
export function agendaFit(items: { title: string; start: number }[], segs: Seg[], o = 0, at = spokenStems(segs)): { items: number; own: number } {
  const xs = [...items].sort((a, b) => a.start - b.start), end = (segs.at(-1)?.e ?? 0) + 1800;
  let n = 0, own = 0;
  xs.forEach((c, k) => {
    const ws = stemsOf(c.title); if (!ws.length) return;
    n++; const a = c.start - o - 20, b = (xs[k + 1]?.start ?? end) - o;
    if (ws.some(w => (at.get(w) ?? []).some(t => t >= a && t < b))) own++;
  });
  return { items: n, own };
}
/** The one shift that makes a badly fitting agenda fit, or null: at least 6 items, under half fit as they are, at least
 *  80 % and 40 points more fit after the shift. The shift found on a 5 s grid is refined to the median distance from
 *  each chapter to the first time its words are heard (the chair names the item as it opens; Arboga's "punkt 8", "punkt
 *  10", "punkt 13" put its shift at 604-614 s, the middle of the grid's best run at 630). */
export function titleClock(chapters: Chapter[], segs: Seg[]): { offset: number; before: number; after: number; items: number } | null {
  const items = chapters.filter(c => c.level === 0), at = spokenStems(segs);
  const f0 = agendaFit(items, segs, 0, at);
  if (f0.items < 6 || f0.own / f0.items >= 0.5) return null;
  const os: number[] = [], sc: number[] = [];
  for (let o = -1800; o <= 1800; o += 5) { os.push(o); sc.push(agendaFit(items, segs, o, at).own); }
  const best = Math.max(...sc);
  if (best / f0.items < 0.8 || (best - f0.own) / f0.items < 0.4) return null;
  let run: [number, number] = [0, -1];
  for (let k = 0; k < sc.length; k++) if (sc[k] === best) { let j = k; while (j + 1 < sc.length && sc[j + 1] === best) j++; if (j - k > run[1] - run[0]) run = [k, j]; k = j; }
  const coarse = os[Math.round((run[0] + run[1]) / 2)];
  const xs = [...items].sort((p, q) => p.start - q.start), end = (segs.at(-1)?.e ?? 0) + 1800, ds: number[] = [];
  xs.forEach((c, k) => {
    const lo = c.start - coarse - 60, hi = (xs[k + 1]?.start ?? end) - coarse;
    const ts = stemsOf(c.title).flatMap(w => at.get(w) ?? []).filter(t => t >= lo && t < hi);
    if (ts.length) ds.push(c.start - Math.min(...ts));
  });
  ds.sort((p, q) => p - q);
  const fine = ds.length >= 4 ? Math.round(ds[Math.floor(ds.length / 2)]) : coarse;
  const offset = agendaFit(items, segs, fine, at).own >= best - 1 ? fine : coarse;
  return { offset, before: f0.own, after: best, items: f0.items };
}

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
  if (!trusted.length) {
    const tc = titleClock(chapters, segs);
    if (!tc) return { chapters, info };
    info.titleOffset = tc.offset;
    // A shifted list keeps its operator's jitter (Arboga: item 4 opened mid-sentence, "för kommunstyrelsens stiftelser"),
    // so each item moves to the first segment within 45 s before or after it that says its number ("nummer 11") or one
    // of its own words, and
    // never to or past the item before it. Words the item before also has do not count (Hudiksvall's items 5 to 7 are
    // all "Revisionsrapport - …", items 8 and 9 both "Finflo 4:25").
    const moved = chapters.map(c => ({ ...c, start: Math.max(0, Math.round((c.start - tc.offset) * 10) / 10) })).sort((a, b) => a.start - b.start);
    let prev = -Infinity, prevWs: string[] = [];
    for (const c of moved) {
      if (c.level !== 0) continue;
      const own = stemsOf(c.title), ws = own.filter(w => !prevWs.includes(w));
      prevWs = own;
      const n = c.title.match(/^\s*(\d{1,2})\s*[.:)]/)?.[1];
      const num = n ? new RegExp(`(?:punkt(?:en)?|ärende|paragraf|nummer)\\s+(?:nummer\\s+)?(?:${n}|${NUM_WORDS[Number(n)] ?? n})(?!\\d)`, "i") : null;
      const said = segs.find(x => x.s >= c.start - 45 && x.s <= c.start + 45 && x.s > prev && ((num?.test(x.t) ?? false) || ws.some(w => (x.t.toLowerCase().match(/\p{L}{5,}/gu) ?? []).some(v => v.slice(0, 7) === w))));
      if (said) c.start = said.s;
      prev = c.start;
    }
    return { chapters: moved.sort((a, b) => a.start - b.start), info };
  }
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
