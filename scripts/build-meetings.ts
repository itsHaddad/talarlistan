// Turns runner output (whisper JSON + meta) into structured meetings:
// agenda items from level-0 chapters, speaker turns from the speaker system's chapters,
// whisper segments assigned by time, speakers matched to Valmyndigheten's members.
// Output: data/meetings/<id>.json. Usage: bun scripts/build-meetings.ts [id ...]
import { readdirSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { matchSpeaker, norm, type Member, type Speaker } from "./lib/people";
import { findCalls } from "./lib/infer-speakers";
import { inferAgenda } from "./lib/infer-agenda";
import { calibrate, type ClockInfo } from "./lib/calibrate";
import { topicsFor, PROCEDURAL, PUBLIC_QUESTIONS } from "./lib/topics";
import { slugify } from "./lib/text";

type Seg = { s: number; e: number; t: string };
type Chapter = { title: string; start: number; level: number };
export type Turn = { start: number; end: number; speaker: string | null; label: string | null; text: string; hidden?: "public" | "unidentified" };
export type Item = { n: string | null; title: string; start: number; end: number; procedural: boolean; publicQuestions: boolean; topics: string[]; turns: Turn[] };
export type Meeting = {
  id: string; kommun: { code: string; name: string; slug: string }; date: string; title: string;
  source: { platform: string; page: string; mediaid: string; poster: string | null };
  durationSec: number; model: string; transcribedAt: string; speakersFrom: "chapters" | "inferred" | "none"; agendaFrom: "chapters" | "inferred" | "none";
  chapterClock?: ClockInfo; spokenCorrections?: number; chairTakeovers?: number;
  items: Item[]; speakers: Record<string, Speaker & { seconds: number; turns: number }>;
};

const members = JSON.parse(await Bun.file("data/ledamoter.json").text()) as Record<string, { kommun: string; people: Member[] }>;
const recordings = JSON.parse(await Bun.file("data/recordings.json").text()) as any[];
const kommuner = JSON.parse(await Bun.file("data/kommuner.json").text()) as { code: string; name: string }[];

function segments(w: any): Seg[] {
  const list = w.transcription ?? w.segments ?? [];
  return list.map((x: any) => ({
    s: (x.offsets?.from ?? x.start * 1000) / 1000,
    e: (x.offsets?.to ?? x.end * 1000) / 1000,
    // Whisper writes its control tokens into the text now and then ("<|nospeech|> Varsågod …", Halmstad 22 October 2026),
    // sometimes cut off ("<|trevligt väder", Kalix 27 April 2026).
    t: String(x.text ?? "").replace(/<\|[^|<>]*\|>/g, " ").replace(/<\|(?:nospeech)?/gi, " ").replace(/\s+/g, " ").trim(),
  })).filter((x: Seg) => x.t && !/^\[.*\]$|^\(.*\)$/.test(x.t));
}

// Whisper repeats itself on music and silence ("Tack. Tack. Tack."); drop runs of the same line.
function dedupe(segs: Seg[]): Seg[] {
  const out: Seg[] = [];
  let run = 0;
  for (const s of segs) {
    const prev = out.at(-1);
    if (prev && prev.t === s.t) { if (++run >= 2) continue; } else run = 0;
    out.push(s);
  }
  return out;
}

// The chair's decision procedure often follows the last speaker with no hand-over ("Kan fullmäktige besluta …",
// "Jag finner att …"), so it stayed in that speaker's turn: 68 of 1,663 named turns on 2026-12-03, one of them a
// V member credited with SD and M's motion "Nej till ytterligare vindkraft". Such a segment starts a chair turn,
// moved back over at most two chair lead-ins ("Ingen mer har begärt ordet", "Vi har två yrkanden").
const CHAIR_DECIDES = /\b(kan (kommun)?fullmäktige (besluta|bifalla|godkänna|anta|avslå|ställa sig)|ställer (kommun)?fullmäktige sig bakom|finner (jag )?att (det finns )?(en )?majoritet|jag finner att (kommun)?fullmäktige|ställer proposition|propositionsordning|ordet är fritt|vilka önskar|den som (vill|önskar) bifalla|ni som (anser|vill) (att )?bifalla)/i;
const CHAIR_LEADS = /\b(ingen (mer|fler|annan) (har )?(begärt|anmält|är anmäld)|debatten är (avslutad|slut)|(vi|då) går (vi )?till beslut|vi har (ett|två|tre|fyra|följande) (förslag|yrkanden?)|har jag uppfattat|jag uppfattar att|yrkandena? (har|är) )/i;

function chairTakeovers(segs: Seg[], named: number[], chair: number[]): number[] {
  const out: number[] = [];
  const owner = (t: number) => {
    const n = Math.max(-1, ...named.filter(x => x <= t)), c = Math.max(-1, ...chair.filter(x => x <= t), ...out.filter(x => x <= t));
    return n > c ? n : null; // the start of the named turn this moment belongs to, or null when the chair has it
  };
  for (let j = 0; j < segs.length; j++) {
    if (!CHAIR_DECIDES.test(segs[j].t)) continue;
    const from = owner(segs[j].s);
    if (from === null) continue;
    let k = j;
    while (k > 0 && j - k < 2 && segs[k - 1].s > from && segs[k].s - segs[k - 1].e <= 30 && (CHAIR_LEADS.test(segs[k - 1].t) || CHAIR_DECIDES.test(segs[k - 1].t))) k--;
    if (segs[k].s > from + 1) out.push(segs[k].s);
  }
  return out;
}

// The speaker system switches a chapter a sentence early or late, so the chair's procedure sits at the start or end of
// a member's turn: "Talarlistan är tom och vi har alltså bifallsyrkanden från Adam Rydstedt … Kan vi då besluta enligt
// kommunstyrelsens förslag?" was a whole turn under Adam Rydstedt's name (Hudiksvall 23 February 2026, § 7; cold-user
// round, 2026-12-03), and 56 turns ended with "Kan vi besluta enligt förslaget?". Whole Whisper segments of procedure
// at either edge go to the chair; a turn with nothing else becomes the chair's. A segment that mixes the member's
// words with the chair's stays with the member, so a turn is never cut inside the member's own sentences.
const CHAIR_PROC = new RegExp([
  "talarlistan är (?:tom|slut|uttömd)|är talarlistan (?:tom|slut)",
  "(?:beredda?|redo) att gå till beslut",
  "kan (?:då |nu |alltså )?(?:vi|fullmäktige|kommunfullmäktige) (?:då |nu |alltså )?(?:(?:kommun)?fullmäktige )?(?:gå till beslut|besluta|bifalla|godkänna|anta|avslå|välja)",
  "är det rätt uppfattat|har jag uppfattat|jag uppfattar att|omröstning (?:är )?begärd|^beslut enligt",
  "ni har hört (?:\\p{L}+ )?förslag|finns det (?:några |fler |andra )?(?:förslag|yrkanden)|är det (?:ytterligare |fler )?någon (?:mer |annan )?som (?:har yrkat|yrkar)",
  "\\d+ ja-?röster|ja-?röster och|nej-?röster",
  "ska vi (?:då )?(?:bifalla|besluta|avslå)",
  "(?:bifalls|avslags|återremiss|tilläggs)?yrkanden? (?:från|av) ",
  "(?:har )?yrkats bifall av|med bifall av",
  "ställer (?:jag )?proposition|propositionsordning",
  "finner (?:jag )?att (?:vi|fullmäktige|kommunfullmäktige|ärendet|det finns|det är|majoritet|bifall)",
  "(?:vi|då) går (?:vi )?till beslut",
  "debatten? (?:är )?(?:avslutad|slut)",
  "ingen (?:mer|fler|annan) (?:har )?(?:begärt|anmält|är anmäld)|inga (?:fler|mer) talare",
  "ordet är fritt",
  "replikskiftet (?:\\p{L}+ ){0,8}är (?:avslutat|över|slut)|(?:då )?går vi (?:tillbaka |vidare )?(?:till|på) talarlistan",
  "frågar (?:jag )?(?:alltså |därför |då )?(?:kommun)?fullmäktige",
  "(?:vi )?har (?:bara |alltså |då )?(?:ett|två|tre) (?:förslag|yrkanden?)|det finns (?:bara )?ett förslag",
].join("|"), "iu");
const HANDOVER = /varsågo\p{L}*|begär(?:t|s)? (?:ordet|replik)|nästa talare|(?:ger jag|går) ordet (?:till|vidare)|\bhar ordet\b|lämnar (?:jag )?ordet (?:till|över)/iu;
const FILLER = /^(?:tack(?:\s+så(?:\s+(?:hemskt|väldigt|jätte))?\s+mycket)?(?:\s+för\s+(?:det|ordet))?|ja|nej|bra|okej|då\s+gör\s+vi\s+så|då\s+är\s+det\s+(?:så\s+)?beslutat|så\s+beslutas?|beslutat)[\s.!?…,]*$/i;
// The chair reading out who speaks next: "Då är det Peter Asp-Wilén, Sverigedemokraterna. Därefter Ulrika Högberg."
const NEXT_SPEAKER = /^(?:[Oo]ch )?(?:[Dd]ärefter|[Ss]edan|[Ee]fter (?:det|henne|honom)|[Dd]å är det|[Nn]ästa är)\s+(?:till\s+|är det\s+|kommer\s+|har vi\s+)?\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)+/u;
type Kind = "speech" | "chair" | "handover" | "filler";
function segKind(t: string): Kind {
  const ss = t.match(/[^.!?…]+[.!?…]*/g)?.map(x => x.trim()).filter(Boolean) ?? [];
  if (ss.every(x => FILLER.test(x))) return "filler";
  if (!ss.every(x => FILLER.test(x) || CHAIR_PROC.test(x) || HANDOVER.test(x) || NEXT_SPEAKER.test(x))) return "speech";
  return ss.some(x => CHAIR_PROC.test(x)) ? "chair" : "handover";
}
function chairEdges(turns: Turn[], segs: Seg[]): Turn[] {
  const out: (Turn & { moved?: true })[] = [];
  const join = (xs: Seg[]) => xs.map(x => x.t).join(" ").trim();
  for (const t of turns) {
    if (!t.speaker || t.hidden || !t.text) { out.push(t); continue; }
    const xs = segs.filter(x => (x.s + x.e) / 2 >= t.start && (x.s + x.e) / 2 < t.end);
    const ks = xs.map(x => segKind(x.t));
    // Whisper cuts sentences into segments: one that starts in lower case after a segment that ends mid-sentence goes
    // on with that segment ("… bifallsyrkanden från Adam Rydstedt" + "och Moderaterna till förslaget.").
    for (let k = 1; k < xs.length; k++) if (/^\P{L}*\p{Ll}/u.test(xs[k].t) && !/[.!?…]\P{L}*$/u.test(xs[k - 1].t)) ks[k] = ks[k - 1];
    const procedure = (k: Kind) => k === "chair" || k === "handover";
    if (!xs.length || !ks.some(procedure)) { out.push(t); continue; }
    if (!ks.includes("speech")) { out.push({ ...t, speaker: null, label: null, moved: true }); continue; }
    // The member's part runs from the first to the last segment of their own words; fillers next to it stay theirs.
    let a = ks.indexOf("speech"), b = ks.lastIndexOf("speech") + 1;
    while (a > 0 && ks[a - 1] === "filler") a--;
    while (b < xs.length && ks[b] === "filler") b++;
    if (!ks.slice(0, a).some(procedure)) a = 0;
    if (!ks.slice(b).some(procedure)) b = xs.length;
    const start = a ? xs[a].s : t.start, end = b < xs.length ? xs[b].s : t.end;
    if (a) out.push({ start: t.start, end: start, speaker: null, label: null, text: join(xs.slice(0, a)), moved: true });
    out.push({ ...t, start, end, text: a || b < xs.length ? join(xs.slice(a, b)) : t.text });
    if (b < xs.length) out.push({ start: end, end: t.end, speaker: null, label: null, text: join(xs.slice(b)), moved: true });
  }
  // A moved part joins the chair's turn right next to it, so the page does not show the chair twice in a row.
  const merged: (Turn & { moved?: true })[] = [];
  for (const t of out) {
    const prev = merged[merged.length - 1];
    if (prev && (prev.moved || t.moved) && !prev.speaker && !t.speaker && !prev.hidden && !t.hidden && Math.abs(prev.end - t.start) < 0.5) {
      prev.end = t.end; prev.text = [prev.text, t.text].filter(Boolean).join(" "); continue;
    }
    merged.push({ ...t });
  }
  return merged.map(({ moved, ...t }) => t);
}

function itemNumber(raw: string): { n: string | null; title: string } {
  const m = raw.match(/^(\d+(?:\.\d+)*)\.?\s+(.*)$/) ?? raw.match(/^§\s*(\d+)\s*(.*)$/);
  if (!m) return { n: null, title: raw };
  // "3. 1. Upprop": some speaker systems number their chapters, and the agenda number follows. Keep the inner one.
  const inner = m[2].trim().match(/^(\d{1,2}(?:\.\d+)*)\.\s+(.+)$/) ?? m[2].trim().match(/^§\s*(\d+)\.?\s+(.+)$/);
  return inner ? { n: inner[1], title: inner[2].trim() } : { n: m[1], title: m[2].trim() };
}

function build(id: string): Meeting | null {
  const metaPath = `data/transcripts/${id}.meta.json`, wPath = `data/transcripts/${id}.json`;
  if (!existsSync(metaPath) || !existsSync(wPath)) return null;
  const meta = JSON.parse(require("node:fs").readFileSync(metaPath, "utf8"));
  const w = JSON.parse(require("node:fs").readFileSync(wPath, "utf8"));
  const rec = recordings.find(r => r.mediaid === meta.mediaid) ?? recordings.find(r => r.page === meta.page);
  const code = rec?.kommun;
  if (!code) { console.error(`${id}: unknown kommun`); return null; }
  const kName = kommuner.find(k => k.code === code)?.name ?? rec.kommunName;
  const offset = meta.from ?? 0;
  const segs = dedupe(segments(w).map(s => ({ ...s, s: s.s + offset, e: s.e + offset })));
  const dur = Math.max(meta.audioSec + offset, segs.at(-1)?.e ?? 0);
  const people = members[code]?.people ?? [];

  // Split chapters into agenda items and speakers. Chapters can run on another clock than the audio, so
  // they are first calibrated against the chair's spoken hand-overs (see lib/calibrate.ts).
  const cal = calibrate([...(meta.chapters ?? [])].sort((a, b) => a.start - b.start), segs, people);
  const chapters: Chapter[] = cal.chapters;
  const memberSpeaker = (m: Member): Speaker => ({ key: norm(m.name).replace(/ /g, "-") + "-" + m.party.toLowerCase(), name: m.name, party: m.party, partyName: m.partyName, role: m.role, matched: true, label: m.name });
  const spk: { start: number; sp: Speaker }[] = [];
  const agenda: { start: number; raw: string }[] = [];
  for (const c of chapters) {
    const sp = c.level > 0 || /\([A-ZÅÄÖa-zåäö0-9:+/]{1,8}\)\s*$/.test(c.title) ? matchSpeaker(c.title, people) : null;
    if (sp && !/^\d/.test(c.title)) spk.push({ start: c.start, sp });
    else if (c.level === 0) agenda.push({ start: c.start, raw: c.title });
  }
  // No agenda chapters: take the items from the chair's "då går vi in på punkt 4, vilket är ...".
  let agendaFrom: Meeting["agendaFrom"] = agenda.length ? "chapters" : "none";
  if (!agenda.length) { agenda.push(...inferAgenda(segs)); if (agenda.length) agendaFrom = "inferred"; }
  // Before the first item ("Inledning") is the sound check and the chair's opening: procedural. With no
  // agenda at all, the whole meeting is one item.
  if (!agenda.length) agenda.push({ start: 0, raw: "Hela mötet" });
  else if (agenda[0].start > 60) agenda.unshift({ start: 0, raw: "Inledning" });

  // No speaker system in the video: name speakers from the chair's calls ("ordet går till ...").
  const chairStarts: number[] = [];
  let speakersFrom: Meeting["speakersFrom"] = spk.length ? "chapters" : "none";
  if (!spk.length && process.env.NO_INFER !== "1") {
    for (const c of findCalls(segs, people)) {
      const next = segs[c.at + 1];
      if (!next) continue;
      chairStarts.push(segs[c.chairFrom].s);
      const m = c.member;
      // A hand-over without a sure name, or a long pause after it, still starts a new (unnamed) turn.
      if (!m || next.s - segs[c.at].e > 45) { chairStarts.push(next.s); continue; }
      spk.push({ start: next.s, sp: memberSpeaker(m) });
    }
    if (spk.length) speakersFrom = "inferred";
  }

  // Chapters and the chair disagree: "ordet går till X" is what happened in the room (operators click late
  // or miss a replik). A chapter for the same person within 30 s moves to the spoken moment; a named
  // hand-over with no chapter for that person nearby starts a turn of its own.
  let spokenCorrections = 0;
  if (speakersFrom === "chapters" && process.env.NO_OVERRIDE !== "1") {
    const same = (sp: Speaker, m: Member) => norm(sp.name) === norm(m.name);
    for (const c of findCalls(segs, people)) {
      const m = c.member, t = segs[c.at + 1]?.s;
      if (!m || t === undefined) continue;
      const agree = spk.filter(x => same(x.sp, m) && Math.abs(x.start - t) <= 30).sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t))[0];
      if (agree) {
        const lo = Math.min(agree.start, t), hi = Math.max(agree.start, t);
        if (Math.abs(agree.start - t) > 2 && !spk.some(x => x !== agree && x.start > lo && x.start < hi) && !agenda.some(a => a.start > lo && a.start < hi)) { agree.start = t; chairStarts.push(segs[c.chairFrom].s); }
        continue;
      }
      const active = spk.filter(x => x.start <= t + 10).at(-1);
      if (active && same(active.sp, m)) continue;
      spk.push({ start: t, sp: memberSpeaker(m) });
      chairStarts.push(segs[c.chairFrom].s);
      spokenCorrections++;
    }
    spk.sort((a, b) => a.start - b.start);
  }

  let chairTakeoverCount = 0;
  if (process.env.NO_CHAIR_SPLIT !== "1") {
    const extra = chairTakeovers(segs, spk.map(x => x.start), [...chairStarts, ...agenda.map(a => a.start)]);
    chairStarts.push(...extra); chairTakeoverCount = extra.length;
  }

  // The chair opening the public's question time ends whoever's turn the speaker system still shows
  // (Halmstad, 26 November 2026: a resident's question ran on under a council member's name).
  // Kalix, 27 April 2026: "det vi ska ha under den här punkten, det är allmänhetens frågestund".
  const PUBLIC_MOVE = /(?:går\s+(?:vi\s+)?(?:nu\s+|då\s+)?(?:vidare\s+)?(?:till|på|in\s+på|över\s+till)|dags\s+för|då\s+har\s+vi|nu\s+har\s+vi|punkten|det\s+är|inne\s+på|börjar\s+(?:vi\s+)?med)\s+(?:den\s+|en\s+)?allmänhetens\s+fråg/i;
  const PUBLIC_END = /lämna(?:r|t)?\s+(?:vi\s+)?(?:nu\s+)?allmänhetens\s+fråg|inne\s+på\s+den\s+politiska\s+debatten/i;
  for (const s of segs) if (PUBLIC_MOVE.test(s.t)) chairStarts.push(s.s);
  // A resident presenting their own citizen proposal is the public too, with no chapter of their own (Säter,
  // 26 November 2026: "Välkommen upp!", then a resident's speech inside the chair's text). Hidden from the
  // chair's invitation to the chair's thanks before the next procedural step ("Tack så hemskt mycket Lina!
  // ... Förslaget till beslut är"), or to the step itself. The end is found late rather than early.
  const PROPOSER_IN = /välkommen\s+(?:upp|fram)|vill\s+du\s+komma\s+(?:upp|fram)|(?:säga|berätta)\s+(?:något|lite|några\s+ord)\s+om\s+(?:ditt|sitt)\s+förslag|ordet\s+till\s+förslagsställaren/i;
  const PROPOSER_CONTEXT = /medborgarförslag|förslagsställar|(?:ditt|sitt)\s+förslag|e-förslag/i;
  const PROPOSER_STEP = /presidiet|till\s+beslut|beredningsförslag|hänskjut|överlämna|ordet\s+(?:är\s+)?fritt|nästa\s+(?:ärende|punkt|medborgarförslag)/i;
  const PROPOSER_THANKS = /\btack\s+(?:så\s+)?(?:hemskt\s+|väldigt\s+|jätte\s*)?mycket|\btack\s+(?:för\s+(?:ditt|ert|förslaget|presentationen)|ska\s+du\s+ha)/i;
  const proposerSpans: [number, number][] = [];
  for (let k = 0; k < segs.length; k++) {
    if (!PROPOSER_IN.test(segs[k].t) || !segs.slice(Math.max(0, k - 4), k + 1).some(x => PROPOSER_CONTEXT.test(x.t))) continue;
    const a = segs[k].s;
    const step = segs.findIndex((x, j) => j > k && x.s > a + 20 && x.s < a + 600 && PROPOSER_STEP.test(x.t));
    let b = step < 0 ? Math.min(a + 600, dur) : segs[step].s;
    // The latest thanks before the step, and the thanks itself is hidden too (it often names the resident).
    if (step >= 0) for (let j = step - 1; j > k && segs[j].s > a + 20 && segs[j].s > segs[step].s - 30; j--) if (PROPOSER_THANKS.test(segs[j].t)) { b = segs[j].e; break; }
    proposerSpans.push([a, b]); chairStarts.push(a, b);
    while (k + 1 < segs.length && segs[k + 1].s < b) k++;
  }
  const inProposer = (t: number) => proposerSpans.some(([a, b]) => t >= a && t < b);

  const items: Item[] = agenda.map((a, i) => {
    const { n, title } = itemNumber(a.raw);
    const end = agenda[i + 1]?.start ?? dur;
    return { n, title, start: a.start, end, procedural: (PROCEDURAL.test(title) || PROCEDURAL.test(a.raw)) && !/interpellation|motion/i.test(a.raw), publicQuestions: PUBLIC_QUESTIONS.test(a.raw), topics: [], turns: [] };
  });

  // Turn boundaries: every chapter start (speaker or agenda) ends the previous turn.
  const bounds = [...new Set([...spk.map(x => x.start), ...chairStarts, ...agenda.map(x => x.start), dur])].sort((a, b) => a - b);
  const speakers: Meeting["speakers"] = {};
  for (const item of items) {
    const inItem = (t: number) => t >= item.start && t < item.end;
    const starts = [...new Set([item.start, ...spk.filter(x => inItem(x.start) && x.start > item.start).map(x => x.start), ...chairStarts.filter(t => inItem(t) && t > item.start)])].sort((a, b) => a - b);
    for (let i = 0; i < starts.length; i++) {
      const st = starts[i];
      const en = Math.min(item.end, bounds.find(b => b > st) ?? item.end);
      const sp = spk.find(x => x.start === st)?.sp ?? null;
      const text = segs.filter(s => (s.s + s.e) / 2 >= st && (s.s + s.e) / 2 < en).map(s => s.t).join(" ").trim();
      if (!text && !sp) continue;
      const turn: Turn = { start: st, end: en, speaker: sp?.key ?? null, label: sp?.label ?? null, text };
      if ((item.publicQuestions || inProposer(st)) && !sp?.matched) { turn.hidden = "public"; turn.text = ""; }
      else if (sp && !sp.matched && !sp.party) { turn.hidden = "unidentified"; turn.text = ""; }
      if (sp) {
        const rec = (speakers[sp.key] ??= { ...sp, seconds: 0, turns: 0 });
        rec.seconds += en - st; rec.turns++;
      }
      item.turns.push(turn);
    }
    item.topics = topicsFor(item.title, item.procedural ? "" : item.turns.map(t => t.text).join(" "));
  }
  // Question time often has no chapter of its own and hides in the item before it (Halmstad, 26 November
  // 2026: 47 minutes of questions under "Val av justerare"). Such parts get items of their own.
  const questionTitle = (text: string) => /ledamöternas fråg|ledamotens fråga/i.test(text) ? "Ledamöternas frågestund"
    : /interpellation/i.test(text) ? (/\bfråg(a|an|or)\b/i.test(text) ? "Interpellationer och frågor" : "Interpellationer") : "Frågor";
  // In the public's question time only known members show. A resident's next question often runs on under
  // the member who answered the last one (no chapter marks the resident), so a member's turn ends at the
  // chair's next hand-over and the rest is hidden too.
  const PUBLIC_HANDOFF = /varsågod|nästa fråg|fråga åt gången|frågeställ|har ordet|ordet till|replik|genmäle|vill du ha|du vill ha/i;
  const textOf = (a: number, b: number) => segs.filter(x => (x.s + x.e) / 2 >= a && (x.s + x.e) / 2 < b).map(x => x.t).join(" ").trim();
  const guardPublic = (item: Item) => {
    const kept: Turn[] = [];
    for (const t of item.turns) {
      if (!(t.speaker && speakers[t.speaker]?.matched)) { t.hidden = "public"; t.text = ""; kept.push(t); continue; }
      const cut = segs.find(x => x.s > t.start + 10 && x.s < t.end && PUBLIC_HANDOFF.test(x.t));
      if (!cut) { kept.push(t); continue; }
      kept.push({ ...t, end: cut.s, text: textOf(t.start, cut.s) }, { start: cut.s, end: t.end, speaker: null, label: null, text: "", hidden: "public" });
    }
    item.turns = kept;
  };
  const hidePublic = (ts: Turn[]) => { const tmp = { turns: ts } as Item; guardPublic(tmp); ts.splice(0, ts.length, ...tmp.turns); };
  const retopic = (i: Item) => { i.topics = topicsFor(i.title, i.procedural ? "" : i.turns.map(t => t.text).join(" ")); };
  for (const item of items) if (item.publicQuestions) guardPublic(item);
  // 1. The public's questions, from the chair's cue to the members' questions or interpellations that follow
  //    (or the end of the item), are hidden like chaptered public question time: anything not said by a
  //    known member. The end is found late rather than early, so no resident's words show.
  const MEMBER_CUE = /ledamöternas fråg|ledamotens fråga|interpellation/i;
  const QUESTION_TIME = /ledamöternas fråg|ledamotens fråg|frågestund|interpellation|en fråga till|min fråga till|riktar (min|en) fråga|frågor till|frågan är (ställd )?av|fråga från/i;
  const pass: Item[] = [];
  for (const item of items) {
    pass.push(item);
    if (item.publicQuestions) continue;
    const p = item.turns.findIndex(t => !t.speaker && PUBLIC_MOVE.test(t.text));
    if (p < 0) continue;
    // Ends at the members' questions (a new item) or where the chair says the public's part is over (the
    // item goes on).
    let q = item.turns.findIndex((t, x) => x > p && ((!t.speaker && MEMBER_CUE.test(t.text)) || PUBLIC_END.test(t.text)));
    const goesOn = q >= 0 && PUBLIC_END.test(item.turns[q].text);
    // The chair's closing words often sit inside a member's turn (no chapter for the chair): the turn is cut
    // after them, and what came before is the public part's last answer.
    if (goesOn && item.turns[q].speaker) {
      const t = item.turns[q];
      const close = segs.find(x => x.s >= t.start && x.s < t.end && PUBLIC_END.test(x.t));
      if (close && close.e < t.end - 5) {
        item.turns.splice(q + 1, 0, { ...t, start: close.e, text: textOf(close.e, t.end) });
        t.end = close.e; t.text = textOf(t.start, close.e);
      }
      q = q + 1 < item.turns.length ? q + 1 : -1;
    }
    const after = q < 0 ? [] : item.turns.splice(q);
    const pubTurns = item.turns.splice(p);
    hidePublic(pubTurns);
    const pub: Item = { n: null, title: "Allmänhetens frågestund", start: pubTurns[0].start, end: after[0]?.start ?? item.end, procedural: false, publicQuestions: true, topics: [], turns: pubTurns };
    retopic(pub); pass.push(pub);
    if (after.length) {
      // A procedural item does not go on for long after the public's questions: what follows with talk of
      // questions is the members' question time.
      const asQuestions = !goesOn || (item.procedural && after.some(t => !t.hidden && QUESTION_TIME.test(t.text)));
      const rest: Item = !asQuestions
        ? { ...item, start: after[0].start, topics: [], turns: after }
        : { n: null, title: questionTitle(after.filter(t => !t.speaker).map(t => t.text).join(" ")), start: after[0].start, end: item.end, procedural: false, publicQuestions: false, topics: [], turns: after };
      retopic(rest); pass.push(rest);
    }
    item.end = pub.start; retopic(item);
  }
  // 2. Members' questions and interpellations: a procedural item with five minutes or more of speech after
  //    someone (often the chair) first speaks of them gets its own item from that moment. Speeches before the
  //    cue stay where they are; items already titled as questions are left alone.
  const out: Item[] = [];
  for (const item of pass) {
    out.push(item);
    if (!item.procedural || item.publicQuestions || /fråg|interpellation/i.test(item.title)) continue;
    const j = item.turns.findIndex(t => !t.hidden && QUESTION_TIME.test(t.text));
    if (j < 0) continue;
    // Five minutes of speech from the cue on (named, or unnamed and long enough to be a speech), at least one named.
    const after = item.turns.slice(j).filter(t => !t.hidden && (t.speaker || t.text.split(/\s+/).length >= 60));
    if (!after.some(t => t.speaker) || after.reduce((s, t) => s + t.end - t.start, 0) < 300) continue;
    const rest = item.turns.splice(j);
    const q: Item = { n: null, title: questionTitle(rest.filter(t => !t.speaker).map(t => t.text).join(" ")), start: rest[0].start, end: item.end, procedural: false, publicQuestions: false, topics: [], turns: rest };
    item.end = q.start;
    retopic(q); out.push(q);
  }
  // Splitting can leave a continuation with nothing in it.
  const kept = out.filter((i, k) => i.turns.length || i.end > i.start || k === 0);
  for (const item of kept) item.turns = chairEdges(item.turns, segs);
  // Text before the first chapter or between chapters with no speaker: keep it as the chair's/procedure turn (speaker null).
  return {
    id, kommun: { code, name: kName, slug: slugify(kName) }, date: rec.date ?? meta.title.match(/20\d\d-\d\d-\d\d/)?.[0] ?? "",
    title: meta.title, source: { platform: meta.platform ?? rec.platform ?? "quickchannel", page: rec.page ?? meta.page, mediaid: meta.mediaid, poster: meta.poster ?? null },
    durationSec: Math.round(dur), model: meta.model, transcribedAt: meta.transcribedAt, speakersFrom, agendaFrom, chapterClock: cal.info, spokenCorrections, chairTakeovers: chairTakeoverCount, items: kept, speakers,
  };
}

// Residents' names. Their own words are withheld (hidden = "public"), but a councillor's answer can still name them:
// "Och Eva för din fråga" (Halmstad 2026-11-26, § 3). A rule takes the answer form after a withheld turn; a kept list,
// data/redact.json, takes what the rule cannot tell from a councillor's first name ("tack så mycket, Eva.").
const ASKER = /(\b(?:[Tt]ack|[Oo]ch|[Tt]ackar)(?:\s+så(?:\s+(?:hemskt|väldigt))?\s+mycket)?,?\s+)(\p{Lu}\p{Ll}{2,})(,?\s+för\s+(?:din|ditt|dina|er|ert|era)\s+(?:fråga|frågor|förslag|frågeställning|synpunkt|synpunkter|inlägg)(?!\p{L}))/gu;
// The other forms a reply takes (design review pass 3, P1): "din fråga, Gaute?" (Kalix 2026-04-27), "om <namn> har en
// följdfråga? Är <namn> på plats?" (Varberg 2026-10-20), "det är <namn>, har rätt att ställa en följdfråga" (Varberg
// 2026-09-22). Each keeps ASKER's scope: only turns after a withheld turn, where Halmstad 2026-10-22's councillor
// ("Tack för din fråga, <namn>." in Ledamöternas frågestund, no withheld turn) stays named.
const RESIDENT = [
  /((?<!\p{L})(?:din|er)\s+fråga,\s+)(\p{Lu}\p{Ll}{2,})()(?=\s*[?!.])/gu,
  /((?<!\p{L})om\s+)(\p{Lu}\p{Ll}{2,}(?:\s+\p{Lu}\p{Ll}{2,})?)(\s+har\s+en\s+följdfråga)/gu,
  /((?<!\p{L})[Ää]r\s+)(\p{Lu}\p{Ll}{2,})(\s+på\s+plats)/gu,
  /((?<!\p{L})det\s+är\s+)(\p{Lu}\p{Ll}{2,}(?:\s+\p{Lu}\p{Ll}{2,})?)(,?\s+(?:som\s+)?har\s+rätt\s+att\s+ställa\s+en\s+följdfråga)/gu,
];
const NOT_A_NAME = new Set(["Herr", "Fru", "Ordförande", "Alla", "Allihop", "Ledamot"]);
const REDACT: { meeting: string; find: string; replace: string }[] = existsSync("data/redact.json") ? JSON.parse(readFileSync("data/redact.json", "utf8")) : [];
function redactResidents(m: Meeting): number {
  let n = 0;
  for (const item of m.items) {
    const first = item.turns.findIndex(t => t.hidden === "public");
    if (first < 0) continue;
    for (const t of item.turns.slice(first + 1)) {
      if (!t.text) continue;
      for (const re of [ASKER, ...RESIDENT]) t.text = t.text.replace(re, (all, a, name, b) => (NOT_A_NAME.has(name) ? all : (n++, `${a}[namn]${b}`)));
    }
  }
  for (const r of REDACT.filter(r => r.meeting === m.id)) {
    let hit = 0;
    for (const item of m.items) for (const t of item.turns) if (t.text?.includes(r.find)) { t.text = t.text.split(r.find).join(r.replace); hit++; }
    if (!hit) console.warn(`${m.id}: data/redact.json "${r.find}" not found; the transcript changed, check the entry`);
    n += hit;
  }
  return n;
}

mkdirSync("data/meetings", { recursive: true });
const ids = process.argv.slice(2).length ? process.argv.slice(2)
  : readdirSync("data/transcripts").filter(f => f.endsWith(".meta.json")).map(f => f.replace(".meta.json", ""));
for (const id of ids) {
  const m = build(id);
  if (!m) continue;
  const redacted = redactResidents(m);
  if (redacted) console.log(`${id}: ${redacted} resident name${redacted > 1 ? "s" : ""} replaced with [namn]`);
  await Bun.write(`data/meetings/${id}.json`, JSON.stringify(m));
  const sp = Object.values(m.speakers);
  const words = m.items.reduce((n, i) => n + i.turns.reduce((k, t) => k + (t.text ? t.text.split(" ").length : 0), 0), 0);
  console.log(`${id}: ${m.items.length} items, ${sp.length} speakers (${sp.filter(s => s.matched).length} matched), ${words} words, topics ${[...new Set(m.items.flatMap(i => i.topics))].join(",")}`);
}
