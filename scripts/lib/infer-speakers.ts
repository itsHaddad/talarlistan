// Speaker turns from the transcript alone, for kommuner whose video has no speaker system, and as a check
// on the ones that do. The chair hands the floor over by name: "Ordet går till Anna Andersson", "Anna
// Andersson, Socialdemokraterna, varsågod", "Replik, Anna Andersson", "Nästa talare är Anna Andersson", or
// "Anna Andersson har begärt replik på Per Persson. Varsågod." Precision first: a turn gets a name only
// when the hand-over is unambiguous. Every other hand-over still ends the previous turn, without a name.
// Checked against meetings that have speaker chapters: bun scripts/eval-infer.ts
import { norm, type Member } from "./people";

export type Seg = { s: number; e: number; t: string };
/** A hand-over: the chair speaks from segment chairFrom to segment at; the speaker starts at at + 1. */
export type Call = { at: number; chairFrom: number; member: Member | null; cue: string };

type Tok = { w: string; cap: boolean; seg: number };
// "target": the person a replik is aimed at ("begärt replik på Mikael Bonde"), never the speaker.
type Kind = "call" | "request" | "upcoming" | "target" | "other";
type Mention = { m: Member; t0: number; t1: number; kind: Kind; used?: boolean; score: number };
type Hit = { i: number; len: number };

const seq = (...xs: string[]) => xs.map(x => x.split(" "));
// Announcing someone for later. Before the name: "därefter Anna", after it: "Anna, gör dig redo".
const UPCOMING_BEFORE = seq("darefter", "dar efter", "sedan har vi", "sen har vi", "efter det", "efter honom", "efter henne", "och sedan", "och sen", "i kon", "pa talarlistan har vi");
const UPCOMING_AFTER = seq("gora sig redo", "gor dig redo", "forbereda sig", "forbered sig", "forbereder sig", "star pa tur", "nast pa tur", "pa tur", "strax", "om en stund", "darefter", "efter det");
const REQUEST_AFTER = seq("begart ordet", "begar ordet", "anmalt sig", "begart replik", "begar replik", "vill replikera", "vill ocksa replikera", "ocksa begart", "begart en replik", "begart genmale");
const REQUEST_BEFORE_STRONG = seq("foredragande", "foredrar", "replikant ar", "replikant", "talarlistan");
const REQUEST_BEFORE_WEAK = seq("har vi");
const CORRECTION = seq("forlat", "sorry", "ursakta", "jag menar", "fel person", "nej vanta");
const OFFICIAL = seq("kommundirektoren", "kommundirektor", "kommunchefen", "stadsdirektoren", "forvaltningschefen", "ekonomichefen", "revisorerna", "revisor", "sekreteraren", "kommunjuristen", "tjanstepersonen", "kommunsekreteraren");
const STARTERS = new Set(["tack", "tackar", "da", "och", "sa", "men", "ja", "nej", "varsagod", "okej", "bra", "nu", "har", "vi", "jag", "det", "den", "nasta", "ordet", "ingen", "kan", "ska", "ni", "du", "hej", "fru", "herr", "ordforande", "replik", "som", "var", "vill", "alla", "god", "valkommen"]);
const THANKS = new Set(["tack", "tackar", "mycket", "det", "sa"]);
const AIMED_AT = /^(replik|replikera|repliken|anforande|anforandet|fraga|fragan|svar|svaret|interpellation|interpellationen)$/;
// "Replik" opens a call only as the chair says it: not "begärt replik", "min replik", "en replik".
const REPLIK_NOT_CALL = new Set(["begart", "begar", "begarde", "vill", "min", "sin", "din", "om", "pa", "till", "ingen", "nagon", "sista", "forsta", "andra", "en", "ett", "har", "ha", "fa", "far", "fatt", "kort"]);
const PARTY: Record<string, string> = {
  socialdemokraterna: "S", socialdemokrat: "S", socialdemokraten: "S", moderaterna: "M", moderat: "M", moderaten: "M",
  sverigedemokraterna: "SD", sverigedemokrat: "SD", sverigedemokraten: "SD", centerpartiet: "C", vansterpartiet: "V",
  liberalerna: "L", liberal: "L", liberalen: "L", kristdemokraterna: "KD", kristdemokrat: "KD", kristdemokraten: "KD", miljopartiet: "MP",
};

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
const firstOf = (m: Member) => norm(m.name).split(" ")[0];

/** Each word close on its own (1 edit, 2 for words of 7+ letters), at most 2 edits in all. */
function closeName(pc: string, p: string): boolean {
  const a = pc.split(" "), b = p.split(" ");
  if (a.length !== b.length) return false;
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const lim = b[i].length >= 7 ? 2 : b[i].length >= 4 ? 1 : 0;
    const d = lev(a[i], b[i], lim);
    if (d > lim) return false;
    total += d;
  }
  return total <= 2;
}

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

/** Full names of members in the token stream: exact beats sound-alike beats a close spelling. */
function mentions(toks: Tok[], members: Member[]): Mention[] {
  const tp = toks.map(t => phon(t.w));
  const byFirst = new Map<string, { m: Member; n: string; p: string; k: number }[]>();
  for (const m of members) {
    const n = norm(m.name), p = phon(n);
    if (!p) continue;
    const list = byFirst.get(p[0]) ?? [];
    list.push({ m, n, p, k: n.split(" ").length });
    byFirst.set(p[0], list);
  }
  const found: Mention[] = [];
  for (let i = 0; i < toks.length; i++) {
    const names = byFirst.get(tp[i][0]);
    if (!names) continue;
    let best: Mention | null = null;
    const win = new Map<number, { cand: string; pc: string }>();
    for (const { m, n, p, k } of names) {
      if (i + k > toks.length) continue;
      let w = win.get(k);
      if (!w) { w = { cand: toks.slice(i, i + k).map(t => t.w).join(" "), pc: tp.slice(i, i + k).join(" ") }; win.set(k, w); }
      if (w.cand !== n && w.pc !== p && Math.abs(w.pc.length - p.length) > 2) continue;
      const score = w.cand === n ? 3 : w.pc === p ? 2 : n.length >= 9 && closeName(w.pc, p) ? 1 : 0;
      if (!score) continue;
      const len = best ? best.t1 - best.t0 + 1 : 0;
      if (!best || k > len || (k === len && score > best.score)) best = { m, t0: i, t1: i + k - 1, kind: "other", score };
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
    run = t.cap && !known && !STARTERS.has(t.w) && !PARTY[t.w] ? run + 1 : 0;
    if (run >= 2) return true;
  }
  return false;
}

const memo = new WeakMap<Seg[], WeakMap<Member[], Call[]>>();
export function findCalls(segs: Seg[], members: Member[]): Call[] {
  const hit = memo.get(segs)?.get(members);
  if (hit) return hit;
  const calls = findCallsUncached(segs, members);
  if (!memo.has(segs)) memo.set(segs, new WeakMap());
  memo.get(segs)!.set(members, calls);
  return calls;
}

function findCallsUncached(segs: Seg[], members: Member[]): Call[] {
  const toks = tokenize(segs);
  if (!toks.length || !members.length) return [];
  const upB = findSeq(toks, UPCOMING_BEFORE), upA = findSeq(toks, UPCOMING_AFTER);
  const reqA = findSeq(toks, REQUEST_AFTER), reqBs = findSeq(toks, REQUEST_BEFORE_STRONG), reqBw = findSeq(toks, REQUEST_BEFORE_WEAK);
  const corr = findSeq(toks, CORRECTION), off = findSeq(toks, OFFICIAL);
  const varsagod = toks.map((t, i) => (t.w === "varsagod" ? i : -1)).filter(i => i >= 0);
  const varsagodSet = new Set(varsagod);
  const vAfter = (t1: number) => { for (let j = t1 + 1; j <= t1 + 4; j++) if (varsagodSet.has(j)) return j; return -1; };
  // Cues followed by the name: "ordet (går|därför|nu) till", "nästa talare (är)", "Replik, X".
  const callAfter: number[] = [];
  for (let i = 0; i < toks.length - 1; i++) {
    const w = toks[i].w, n1 = toks[i + 1]?.w, n2 = toks[i + 2]?.w;
    if (w === "ordet" && toks[i - 1]?.w !== "for") {
      if (n1 === "till") callAfter.push(i + 2);
      else if (["gar", "darfor", "nu", "da"].includes(n1) && n2 === "till") callAfter.push(i + 3);
    }
    if (w === "nasta" && (n1 === "talare" || n1 === "replikant")) callAfter.push(n2 === "ar" ? i + 3 : i + 2);
    if ((w === "replik" || w === "kontrareplik") && !["till", "pa", "fran"].includes(n1) && toks[i + 1].seg === toks[i].seg && !REPLIK_NOT_CALL.has(toks[i - 1]?.w ?? "")) callAfter.push(i + 1);
    // "Vänta lite, en replik från Ronny Larsson, Socialdemokraterna." (but not "jag fick en replik från").
    if ((w === "replik" || w === "genmale") && n1 === "fran" && toks[i + 2]?.seg === toks[i].seg && !["fick", "fatt", "far", "begart", "vill", "ska", "min", "din", "sin"].includes(toks[i - 1]?.w === "en" ? toks[i - 2]?.w ?? "" : toks[i - 1]?.w ?? "")) callAfter.push(i + 2);
  }

  const ms = mentions(toks, members);
  for (const x of ms) {
    const pw = toks[x.t0 - 1]?.w;
    if ((pw === "pa" || pw === "till") && toks.slice(Math.max(0, x.t0 - 6), x.t0 - 1).some(t => AIMED_AT.test(t.w))) x.kind = "target";
    else if (within(upB, x.t0 - 4, x.t0 - 1) || within(upA, x.t1 + 1, x.t1 + 6)) x.kind = "upcoming";
    else if (callAfter.some(j => x.t0 >= j && x.t0 <= j + 3) || vAfter(x.t1) >= 0) x.kind = "call";
    else if (within(reqA, x.t1 + 1, x.t1 + 8) || within(reqBs, x.t0 - 4, x.t0 - 1) || within(reqBw, x.t0 - 4, x.t0 - 1)) x.kind = "request";
  }
  const timeOf = (ti: number) => segs[toks[ti].seg].s;
  const capFirst = (i: number) => (toks[i] && toks[i].cap && members.some(m => sameFirst(firstOf(m), toks[i].w)) ? toks[i].w : null);
  const inMention = (i: number) => ms.some(x => i >= x.t0 && i <= x.t1);
  const isTargetCtx = (i: number) => (toks[i - 1]?.w === "pa" || toks[i - 1]?.w === "till") && toks.slice(Math.max(0, i - 6), i - 1).some(t => AIMED_AT.test(t.w));
  // Which request a cue belongs to: the name before "begärt ordet", the name after "föredragande".
  const requestOf = (h: Hit, strongBefore: boolean) => strongBefore
    ? ms.find(x => x.t0 > h.i && x.t0 - (h.i + h.len - 1) <= 4)
    : ms.filter(x => x.t1 < h.i && h.i - x.t1 <= 8).at(-1);

  type Raw = { tok: number; m: Member | null; mention?: Mention; cue: string; bare?: boolean };
  const raw: Raw[] = [];
  const claimed = new Set<number>();
  for (const v of varsagod) {
    const t = timeOf(v);
    const recent = ms.filter(x => x.t1 < v && t - timeOf(x.t0) <= 90 && x.kind !== "target");
    const before = ms.filter(x => x.t1 < v && v - x.t1 <= 4 && x.kind !== "target").at(-1);
    // A party right before "varsågod" ("..., Sverigedemokraterna, varsågod") must be the speaker's party.
    let party: string | null = null;
    for (let i = v - 1; i >= Math.max(0, v - 3); i--) if (PARTY[toks[i].w]) { party = PARTY[toks[i].w]; break; }
    const fits = (m: Member) => !party || m.party.toUpperCase() === party;
    const pick = (m: Member, mention: Mention | undefined, cue: string, tok: number) => {
      if (!fits(m)) { raw.push({ tok, m: null, cue: "fel parti" }); return; }
      raw.push({ tok, m, mention, cue });
      if (mention) claimed.add(mention.t0);
    };

    // 1. A first name right after: "Varsågod, Roger."
    const after = toks[v + 1]?.seg === toks[v].seg ? capFirst(v + 1) : null;
    if (after) {
      if (before && sameFirst(firstOf(before.m), after)) { pick(before.m, before, "namn, varsågod", v + 1); continue; }
      const byFirst = [...new Map(recent.filter(x => sameFirst(firstOf(x.m), after)).map(x => [x.m.name, x])).values()];
      if (byFirst.length === 1) { pick(byFirst[0].m, byFirst[0], "varsågod förnamn", v + 1); continue; }
      raw.push({ tok: v + 1, m: null, cue: "oklart förnamn" });
      if (before) claimed.add(before.t0);
      continue;
    }
    // 2. The full name right before: "Linda Frohm, Moderaterna, varsågod."
    if (before && before.kind !== "upcoming") { pick(before.m, before, "namn, varsågod", v); continue; }
    // 3. A first name alone shortly before, not a thank-you: "då får Ismail också en replik. Varsågod."
    let firstBefore: string | null = null;
    for (let i = v - 1; i >= Math.max(0, v - 8); i--) {
      if (inMention(i)) break;
      const f = capFirst(i);
      if (f && isTargetCtx(i)) continue;
      if (f && !STARTERS.has(f) && !toks.slice(Math.max(0, i - 3), i).some(x => THANKS.has(x.w))) { firstBefore = f; break; }
    }
    if (firstBefore) {
      // Measured at 3 right of 6 against chapters ("Där kommer Linda, bra. Varsågod." was about her
      // microphone), so a first name before "varsågod" only ends the turn; it never names the speaker.
      raw.push({ tok: v, m: null, cue: "förnamn före" });
      continue;
    }
    if (within(off, v - 6, v + 2)) { raw.push({ tok: v, m: null, cue: "tjänsteperson" }); continue; }
    if (unknownNameBefore(toks, ms, v)) { raw.push({ tok: v, m: null, cue: "okänt namn" }); continue; }
    // 4. The latest request: "Jeanette Kvist har begärt replik på Mikael Bonde. Varsågod." The last request
    //    cue before this "varsågod" must belong to a known member, or nobody is named.
    const cues = [...reqA.map(h => ({ h, strong: false })), ...reqBs.map(h => ({ h, strong: true }))].filter(c => c.h.i < v && t - timeOf(c.h.i) <= 60).sort((a, b) => a.h.i - b.h.i);
    const last = cues.at(-1);
    if (last) {
      const x = requestOf(last.h, last.strong);
      if (x && x.kind !== "target" && !x.used) { x.used = true; pick(x.m, x, "begärt ordet, varsågod", v); }
      else raw.push({ tok: v, m: null, cue: "okänd begäran" });
      continue;
    }
    raw.push({ tok: v, m: null, cue: "varsågod", bare: true });
  }
  // Named calls without a "varsågod" of their own: "ordet går till X", "Replik, X", "Nästa talare är X".
  for (const x of ms.filter(x => x.kind === "call" && !claimed.has(x.t0))) {
    if (vAfter(x.t1) >= 0) continue;
    // "ordet till Magnus Andersson och Rosie Hoffer": two people, no single name.
    if (toks[x.t1 + 1]?.w === "och" && toks[x.t1 + 2]?.cap) { raw.push({ tok: x.t1, m: null, cue: "flera" }); continue; }
    raw.push({ tok: x.t1, m: x.m, mention: x, cue: "ordet till" });
  }
  raw.sort((a, b) => a.tok - b.tok);

  // A correction right after the hand-over ("..., förlåt, Göran Lindström") drops the name.
  for (const r of raw) if (r.m && within(corr, r.tok - 3, r.tok + 12)) { r.m = null; r.cue = "rättelse"; r.bare = false; }

  // One hand-over said twice ("Ordet går till Peter Johansson." / "Varsågod Peter.") is one call: keep the
  // last point. Only in the next segment or two; a bare "Varsågod." merges only into the segment before.
  const calls: Call[] = [];
  for (const r of raw) {
    const at = toks[r.tok].seg;
    const prev = calls.at(-1);
    let chairFrom = r.mention && timeOf(r.mention.t0) >= segs[at].s - 60 ? Math.min(toks[r.mention.t0].seg, at) : at;
    if (prev) chairFrom = Math.min(at, Math.max(chairFrom, prev.at + 1));
    const sameNamed = prev && r.m && prev.member && norm(prev.member.name) === norm(r.m.name) && at - prev.at <= 2 && segs[at].s - segs[prev.at].s <= 15;
    const bareFollow = prev && prev.member && r.bare && at - prev.at <= 1 && segs[at].t.split(/\s+/).length <= 4;
    if (sameNamed || bareFollow) { prev.at = Math.max(prev.at, at); continue; }
    if (prev && at === prev.at && !r.m && prev.member) continue;
    calls.push({ at, chairFrom, member: r.m, cue: r.cue });
  }
  return calls;
}
