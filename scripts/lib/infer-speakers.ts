// Speaker turns from the transcript alone, for kommuner without a speaker system in the video.
// The chair calls each speaker by name ("Ordet går till Anna Andersson", "Anna Andersson, varsågod",
// "Replik, Anna Andersson"). A call names a member from Valmyndigheten's list for that kommun; the
// named member's turn starts with the next segment and lasts until the next call.
import { norm, type Member } from "./people";

export type Seg = { s: number; e: number; t: string };
export type Call = { at: number; segIndex: number; member: Member; cue: string };

const CUE = /(ordet\s+(går\s+)?till|ger\s+jag\s+ordet|lämnar\s+(jag\s+)?ordet|nästa\s+talare|därefter\s+.{0,20}talare|varsågod|replik|kontrareplik|har\s+ordet|begärt\s+ordet|talarstolen|på\s+talarlistan|i\s+talarstolen)/i;

function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); best = Math.min(best, cur[j]); }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Members whose full name appears in the text (exactly, or within a small edit distance for long names). */
export function namesIn(text: string, members: Member[]): Member[] {
  const t = " " + norm(text) + " ";
  const words = t.trim().split(" ");
  const hits: Member[] = [];
  for (const m of members) {
    const n = norm(m.name);
    if (t.includes(" " + n + " ")) { hits.push(m); continue; }
    const k = n.split(" ").length;
    if (n.length < 11) continue;
    for (let i = 0; i + k <= words.length; i++) {
      const cand = words.slice(i, i + k).join(" ");
      if (cand[0] === n[0] && lev(cand, n, 2) <= 2) { hits.push(m); break; }
    }
  }
  // A name that is part of a longer matched name ("Anna Berg" inside "Anna Bergström") is dropped.
  return hits.filter(h => !hits.some(o => o !== h && norm(o.name).includes(norm(h.name))));
}

export function findCalls(segs: Seg[], members: Member[]): Call[] {
  const calls: Call[] = [];
  for (let i = 0; i < segs.length; i++) {
    const here = segs[i].t;
    const ctx = here + " " + (segs[i + 1]?.t ?? "");
    const cue = ctx.match(CUE)?.[0];
    if (!cue) continue;
    const names = namesIn(here, members);
    const use = names.length ? names : namesIn(segs[i + 1]?.t ?? "", members).length === 1 && /^(\S+\s+){0,3}\S+[,.]?\s*(varsågod|.{0,40}(partiet|demokraterna|moderaterna|liberalerna|centerpartiet|vänsterpartiet|miljöpartiet))/i.test(segs[i + 1]?.t ?? "") ? namesIn(segs[i + 1].t, members) : [];
    // Exactly one named member, or the cue settles which one (the name right after "ordet till").
    let m: Member | undefined;
    if (use.length === 1) m = use[0];
    else if (use.length > 1) {
      const after = norm(here).split(norm(cue)).pop() ?? "";
      m = use.find(x => after.trim().startsWith(norm(x.name).split(" ")[0]));
    }
    if (!m) continue;
    const at = use === names ? i : i + 1;
    if (calls.at(-1)?.member === m && segs[at].s - calls.at(-1)!.at < 20) continue;
    calls.push({ at: segs[at].s, segIndex: at, member: m, cue });
  }
  return calls;
}

/** Turns as [start, member] from calls: the turn starts at the segment after the call. */
export function inferTurns(segs: Seg[], members: Member[]): { start: number; member: Member }[] {
  const calls = findCalls(segs, members);
  const out: { start: number; member: Member }[] = [];
  for (const c of calls) {
    const next = segs[c.segIndex + 1];
    if (!next || next.s - segs[c.segIndex].e > 45) continue;
    out.push({ start: next.s, member: c.member });
  }
  return out;
}
