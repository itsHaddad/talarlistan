// Turns runner output (whisper JSON + meta) into structured meetings:
// agenda items from level-0 chapters, speaker turns from the speaker system's chapters,
// whisper segments assigned by time, speakers matched to Valmyndigheten's members.
// Output: data/meetings/<id>.json. Usage: bun scripts/build-meetings.ts [id ...]
import { readdirSync, mkdirSync, existsSync } from "node:fs";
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
    t: String(x.text ?? "").replace(/\s+/g, " ").trim(),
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
      if (item.publicQuestions && !sp?.matched) { turn.hidden = "public"; turn.text = ""; }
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
  // 2026: 47 minutes of members' questions under "Val av justerare"). A procedural item with five minutes or
  // more of speech after someone (often the chair) first speaks of questions or interpellations gets its own item from
  // that moment. Speeches before the cue stay where they are.
  const QUESTION_TIME = /ledamöternas fråg|allmänhetens fråg|frågestund|interpellation|en fråga till|frågor till|frågan är (ställd )?av|fråga från/i;
  const out: Item[] = [];
  for (const item of items) {
    out.push(item);
    if (!item.procedural || item.publicQuestions || /fråg|interpellation/i.test(item.title)) continue;
    const j = item.turns.findIndex(t => !t.hidden && QUESTION_TIME.test(t.text));
    if (j < 0) continue;
    // Five minutes of speech from the cue on (named, or unnamed and long enough to be a speech), at least one named.
    const after = item.turns.slice(j).filter(t => !t.hidden && (t.speaker || t.text.split(/\s+/).length >= 60));
    if (!after.some(t => t.speaker) || after.reduce((s, t) => s + t.end - t.start, 0) < 300) continue;
    const chairText = item.turns.slice(j).filter(t => !t.speaker).map(t => t.text).join(" ");
    const rest = item.turns.splice(j);
    const isPublic = /allmänhetens fråg/i.test(chairText);
    const title = isPublic ? "Allmänhetens frågestund" : /ledamöternas fråg/i.test(chairText) ? "Ledamöternas frågestund" : /interpellation/i.test(chairText) ? (/\bfråg(a|an|or)\b/i.test(chairText) ? "Interpellationer och frågor" : "Interpellationer") : "Frågor";
    const q: Item = { n: null, title, start: rest[0].start, end: item.end, procedural: false, publicQuestions: isPublic, topics: [], turns: rest };
    item.end = q.start;
    if (isPublic) for (const t of rest) if (!(t.speaker && speakers[t.speaker]?.matched)) { t.hidden = "public"; t.text = ""; }
    q.topics = topicsFor(q.title, rest.map(t => t.text).join(" "));
    out.push(q);
  }
  // Text before the first chapter or between chapters with no speaker: keep it as the chair's/procedure turn (speaker null).
  return {
    id, kommun: { code, name: kName, slug: slugify(kName) }, date: rec.date ?? meta.title.match(/20\d\d-\d\d-\d\d/)?.[0] ?? "",
    title: meta.title, source: { platform: meta.platform ?? rec.platform ?? "quickchannel", page: rec.page ?? meta.page, mediaid: meta.mediaid, poster: meta.poster ?? null },
    durationSec: Math.round(dur), model: meta.model, transcribedAt: meta.transcribedAt, speakersFrom, agendaFrom, chapterClock: cal.info, spokenCorrections, chairTakeovers: chairTakeoverCount, items: out, speakers,
  };
}

mkdirSync("data/meetings", { recursive: true });
const ids = process.argv.slice(2).length ? process.argv.slice(2)
  : readdirSync("data/transcripts").filter(f => f.endsWith(".meta.json")).map(f => f.replace(".meta.json", ""));
for (const id of ids) {
  const m = build(id);
  if (!m) continue;
  await Bun.write(`data/meetings/${id}.json`, JSON.stringify(m));
  const sp = Object.values(m.speakers);
  const words = m.items.reduce((n, i) => n + i.turns.reduce((k, t) => k + (t.text ? t.text.split(" ").length : 0), 0), 0);
  console.log(`${id}: ${m.items.length} items, ${sp.length} speakers (${sp.filter(s => s.matched).length} matched), ${words} words, topics ${[...new Set(m.items.flatMap(i => i.topics))].join(",")}`);
}
