// Speaker turns from the transcript alone, for kommuner whose video has no speaker system.
// The chair hands the floor over by name: "Ordet går till Anna Andersson", "Anna Andersson,
// Socialdemokraterna, varsågod", "Replik, Anna Andersson", "Nästa talare är Anna Andersson", or
// "Anna Andersson har begärt ordet ... Varsågod, Anna". Precision first: a turn gets a name only when
// the hand-over is unambiguous. Every other hand-over still ends the previous turn, without a name.
// Checked against meetings that have speaker chapters: bun scripts/eval-infer.ts
import { norm, type Member } from "./people";

export type Seg = { s: number; e: number; t: string };
/** A hand-over: the chair speaks from segment chairFrom to segment at; the speaker starts at at + 1. */
export type Call = { at: number; chairFrom: number; member: Member | null; cue: string };

type Tok = { w: string; cap: boolean; seg: number };
type Kind = "call" | "request" | "upcoming" | "other";
type Mention = { m: Member; t0: number; t1: number; kind: Kind; used?: boolean };
type Hit = { i: number; len: number };

const seq = (...xs: string[]) => xs.map(x => x.split(" "));
// Announcing someone for later. Before the name: "därefter Anna", after it: "Anna, gör dig redo".
const UPCOMING_BEFORE = seq("darefter", "dar efter", "sedan har vi", "sen har vi", "efter det", "efter honom", "efter henne", "och sedan", "och sen", "i kon", "pa talarlistan har vi");
const UPCOMING_AFTER = seq("gora sig redo", "gor dig redo", "forbereda sig", "forbered sig", "forbereder sig", "star pa tur", "nast pa tur", "pa tur", "strax", "om en stund", "darefter", "efter det");
const REQUEST_AFTER = seq("begart ordet", "begar ordet", "anmalt sig", "begart replik", "begar replik", "vill replikera", "vill ocksa replikera", "ocksa begart");
const REQUEST_BEFORE = seq("har vi", "foredragande", "foredrar", "replikant ar", "replikant", "talarlistan");
const CORRECTION = seq("forlat", "sorry", "ursakta", "jag menar", "fel person", "nej vanta");
const OFFICIAL = seq("kommundirektoren", "kommundirektor", "kommunchefen", "stadsdirektoren", "forvaltningschefen", "ekonomichefen", "revisorerna", "revisor", "sekreteraren", "kommunjuristen", "tjanstepersonen", "kommunsekreteraren");
const STARTERS = new Set(["tack", "tackar", "da", "och", "sa", "men", "ja", "nej", "varsagod", "okej", "bra", "nu", "har", "vi", "jag", "det", "den", "nasta", "ordet", "ingen", "kan", "ska", "ni", "du", "hej", "fru", "herr", "ordforande", "replik", "som", "var", "vill", "alla", "god", "valkommen"]);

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

/** Sound-alike key for Swedish names as Whisper spells them: Christine ~ Kristin, Ljungdahl ~ Jungdal. */
export function phon(s: string): string {
  return s.split(" ").map(w => w
    .replace(/ch/g, "k").replace(/c/g, "k").replace(/th/g, "t").replace(/ph/g, "f").replace(/w/g, "v").replace(/z/g, "s")
    .replace(/q/g, "k").replace(/x/g, "ks").replace(/^(lj|hj|gj|dj)/, "j").replace(/(sch|skj|stj)/g, "sj").replace(/dt$/, "t")
    .replace(/h$/, "").replace(/(.)\1+/g, "$1").replace(/^([a-z]{4,})e$/, "$1")).join(" ");
}
const sameFirst = (a: string, b: string) => { const pa = phon(a), pb = phon(b); return pa === pb || (pa.length >= 5 && lev(pa, pb, 1) <= 1); };

function findSeq(toks: Tok[], seqs: string[][]): Hit[] {
  const out: Hit[] = [];
  for (let i = 0; i < toks.length; i++) for (const s of seqs) if (s.every((w, j) => toks[i + j]?.w === w)) { out.push({ i, len: s.length }); break; }
  return out;
}
const within = (hits: Hit[], from: number, to: number) => hits.some(h => h.i + h.len - 1 >= from && h.i <= to);

function tokenize(segs: Seg[]): Tok[] {
  const out: Tok[] = [];
  segs.forEach((s, seg) => {
    const raw = s.t.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z\s-]/g, " ").replace(/\s+/g, " ").trim();
    if (raw) for (const w of raw.split(" ")) out.push({ w: w.toLowerCase(), cap: /^[A-Z]/.test(w), seg });
  });
  return out;
}

/** Full names of members in the token stream: exact, sound-alike, or within two edits for long names. */
function mentions(toks: Tok[], members: Member[]): Mention[] {
  const names = members.map(m => { const n = norm(m.name); return { m, n, p: phon(n), k: n.split(" ").length }; });
  const found: Mention[] = [];
  for (let i = 0; i < toks.length; i++) {
    let best: Mention | null = null;
    for (const { m, n, p, k } of names) {
      if (i + k > toks.length) continue;
      const cand = toks.slice(i, i + k).map(t => t.w).join(" ");
      const pc = phon(cand);
      if (pc[0] !== p[0]) continue;
      const ok = cand === n || pc === p || (n.length >= 11 && pc.slice(0, 2) === p.slice(0, 2) && lev(pc, p, 2) <= 2);
      if (ok && (!best || k > best.t1 - best.t0 + 1)) best = { m, t0: i, t1: i + k - 1, kind: "other" };
    }
    if (best) { found.push(best); i = best.t1; }
  }
  return found;
}

/** Two or more capitalised words just before position v that are not a known member: someone not on the list. */
function unknownNameBefore(toks: Tok[], ms: Mention[], v: number): boolean {
  let run = 0;
  for (let i = Math.max(0, v - 5); i < v; i++) {
    const t = toks[i];
    const known = ms.some(x => i >= x.t0 && i <= x.t1);
    run = t.cap && !known && !STARTERS.has(t.w) ? run + 1 : 0;
    if (run >= 2) return true;
  }
  return false;
}

export function findCalls(segs: Seg[], members: Member[]): Call[] {
  const toks = tokenize(segs);
  if (!toks.length || !members.length) return [];
  const upB = findSeq(toks, UPCOMING_BEFORE), upA = findSeq(toks, UPCOMING_AFTER);
  const reqA = findSeq(toks, REQUEST_AFTER), reqB = findSeq(toks, REQUEST_BEFORE);
  const corr = findSeq(toks, CORRECTION), off = findSeq(toks, OFFICIAL);
  const varsagod = toks.map((t, i) => (t.w === "varsagod" ? i : -1)).filter(i => i >= 0);
  // Cues followed by the name: "ordet (går|därför|nu) till", "nästa talare (är)", "replik(,)" but not "replik till".
  const callAfter: number[] = [];
  for (let i = 0; i < toks.length - 1; i++) {
    const w = toks[i].w, n1 = toks[i + 1]?.w, n2 = toks[i + 2]?.w;
    if (w === "ordet" && toks[i - 1]?.w !== "for") {
      if (n1 === "till") callAfter.push(i + 2);
      else if (["gar", "darfor", "nu", "da"].includes(n1) && n2 === "till") callAfter.push(i + 3);
    }
    if (w === "nasta" && (n1 === "talare" || n1 === "replikant")) callAfter.push(n2 === "ar" ? i + 3 : i + 2);
    if ((w === "replik" || w === "kontrareplik") && n1 !== "till" && n1 !== "pa" && n1 !== "fran") callAfter.push(i + 1);
  }

  const ms = mentions(toks, members);
  for (const x of ms) {
    if (within(upB, x.t0 - 4, x.t0 - 1) || within(upA, x.t1 + 1, x.t1 + 6)) x.kind = "upcoming";
    else if (callAfter.some(j => x.t0 >= j && x.t0 <= j + 3) || varsagod.some(v => v > x.t1 && v - x.t1 <= 4)) x.kind = "call";
    else if (within(reqA, x.t1 + 1, x.t1 + 8) || within(reqB, x.t0 - 4, x.t0 - 1)) x.kind = "request";
  }
  const timeOf = (ti: number) => segs[toks[ti].seg].s;
  const firstNameAt = (i: number) => (toks[i] && toks[i].cap ? toks[i].w : null);

  type Raw = { tok: number; m: Member | null; mention?: Mention; cue: string; bare?: boolean };
  const raw: Raw[] = [];
  const claimed = new Set<number>();
  // 1. "Varsågod" decides first: the first name after it, else the name right before it, else a recent request.
  for (const v of varsagod) {
    const t = timeOf(v);
    const recent = ms.filter(x => x.t1 < v && t - timeOf(x.t0) <= 90);
    const before = ms.filter(x => x.t1 < v && v - x.t1 <= 4).at(-1);
    const first = firstNameAt(v + 1);
    const firstIsMember = first && members.some(m => sameFirst(norm(m.name).split(" ")[0], first));
    if (first && firstIsMember) {
      if (before && sameFirst(norm(before.m.name).split(" ")[0], first)) { raw.push({ tok: v + 1, m: before.m, mention: before, cue: "namn, varsågod" }); claimed.add(before.t0); continue; }
      const byFirst = [...new Map(recent.filter(x => sameFirst(norm(x.m.name).split(" ")[0], first)).map(x => [x.m.name, x])).values()];
      if (byFirst.length === 1) { raw.push({ tok: v + 1, m: byFirst[0].m, mention: byFirst[0], cue: "varsågod förnamn" }); claimed.add(byFirst[0].t0); continue; }
      raw.push({ tok: v + 1, m: null, cue: "oklart förnamn" }); if (before) claimed.add(before.t0); continue;
    }
    if (before && before.kind !== "upcoming") { raw.push({ tok: v, m: before.m, mention: before, cue: "namn, varsågod" }); claimed.add(before.t0); continue; }
    if (within(off, v - 6, v + 2)) { raw.push({ tok: v, m: null, cue: "tjänsteperson" }); continue; }
    if (unknownNameBefore(toks, ms, v)) { raw.push({ tok: v, m: null, cue: "okänt namn" }); continue; }
    const reqs = recent.filter(x => x.kind === "request" && !x.used && t - timeOf(x.t0) <= 60);
    const distinct = [...new Set(reqs.map(x => x.m.name))];
    if (distinct.length === 1) { const x = reqs.at(-1)!; x.used = true; raw.push({ tok: v, m: x.m, mention: x, cue: "begärt ordet, varsågod" }); continue; }
    raw.push({ tok: v, m: null, cue: distinct.length ? "oklart" : "varsågod", bare: !distinct.length });
  }
  // 2. Named calls without a "varsågod" of their own: "ordet går till X", "Replik, X", "Nästa talare är X".
  for (const x of ms.filter(x => x.kind === "call" && !claimed.has(x.t0))) {
    if (varsagod.some(v => v > x.t1 && v - x.t1 <= 4)) continue;
    raw.push({ tok: x.t1, m: x.m, mention: x, cue: "ordet till" });
  }
  raw.sort((a, b) => a.tok - b.tok);

  // 3. A correction right after the hand-over ("..., förlåt, Göran Lindström") drops the name.
  for (const r of raw) if (r.m && within(corr, r.tok - 3, r.tok + 12)) { r.m = null; r.cue = "rättelse"; r.bare = false; }

  // 4. One hand-over said twice ("Ordet går till Peter Johansson." / "Varsågod Peter.") is one call: keep
  //    the last point. A bare "Varsågod." merges only into the call in the segment just before it.
  const calls: Call[] = [];
  for (const r of raw) {
    const at = toks[r.tok].seg;
    const prev = calls.at(-1);
    let chairFrom = r.mention && timeOf(r.mention.t0) >= segs[at].s - 60 ? Math.min(toks[r.mention.t0].seg, at) : at;
    if (prev) chairFrom = Math.min(at, Math.max(chairFrom, prev.at + 1));
    const close = prev && segs[at].s - segs[prev.at].s <= 25;
    const sameNamed = close && r.m && prev.member && norm(prev.member.name) === norm(r.m.name);
    const bareFollow = prev && prev.member && r.bare && at - prev.at <= 1 && segs[at].t.split(/\s+/).length <= 4;
    if (sameNamed || bareFollow) { prev.at = Math.max(prev.at, at); continue; }
    if (prev && at === prev.at && !r.m && prev.member) continue;
    calls.push({ at, chairFrom, member: r.m, cue: r.cue });
  }
  return calls;
}
