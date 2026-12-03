// Turns runner output (whisper JSON + meta) into structured meetings:
// agenda items from level-0 chapters, speaker turns from the speaker system's chapters,
// whisper segments assigned by time, speakers matched to Valmyndigheten's members.
// Output: data/meetings/<id>.json. Usage: bun scripts/build-meetings.ts [id ...]
import { readdirSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { matchSpeaker, norm, type Member, type Speaker } from "./lib/people";
import { findCalls } from "./lib/infer-speakers";
import { inferAgenda } from "./lib/infer-agenda";
import { calibrate, agendaFit, type ClockInfo } from "./lib/calibrate";
import { topicsFor, PROCEDURAL, PUBLIC_QUESTIONS } from "./lib/topics";
import { slugify } from "./lib/text";

type Seg = { s: number; e: number; t: string };
type Chapter = { title: string; start: number; level: number };
export type Turn = { start: number; end: number; speaker: string | null; label: string | null; text: string; hidden?: "public" | "unidentified"; chair?: true; spoke?: number };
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

// The chair's words at the edges of members' turns (cold-user check and design review pass 4, B7, 2026-12-03). The speaker
// system switches a sentence or two early or late, and Whisper often puts a member's last sentence and the chair's
// hand-over in one segment, so a member's turn is read sentence by sentence:
// - the chair's preamble and call before the member's first words ("Då var det replikskiftet avslutat och vi går på
//   talarlistan. Varsågod Freddy Holmström, Kristdemokraterna.") go to the chair;
// - after a decision ("Jag finner att …", ja-röster, votering) the rest of the turn is the chair's;
// - after a late hand-over ("… då går ordet till Berno Ersland. Varsågod! Ordförande, …") the words that follow are the
//   next speaker's when the call names the next turn's speaker, and the chair's otherwise: never another member's;
// - the chair's sentences after the member's last words go to the chair; the member's own thanks stay.
// A cut falls at a sentence end; its time is shared out by the length of the segment's text.
// Patterns with names are case-sensitive: with the i flag, \p{Lu} matches lower case too ("sedan har vi").
const NAMED_CALL = new RegExp([
  "(?:^|[\\s,])(?:[Dd]ärefter|[Ss]edan|[Oo]ch sen|[Nn]äst på tur|[Nn]ästa talare är) (?:är det |har vi |kommer |till |[Hh]åll(?:er|a) sig )?\\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Oo]rdet (?:vidare )?(?:till|åt) \\p{Lu}\\p{Ll}",
  "^(?:(?:[Oo]ch )?(?:[Nn]u |[Dd]å )?(?:[Hh]ar|[Ää]r det)\\s+)?\\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+,\\s*(?:\\p{Lu}\\p{Ll}+(?:erna|partiet)|[A-ZÅÄÖ]{1,3})\\b(?:[,.!]?\\s*(?:(?:och |som (?:är värd|får|har|vill ha) (?:en )?)?(?:vars\u00E5go\\p{L}*|replik\\p{L}*|genm\u00E4le|d\u00E4refter|sedan)\\b.*)?)?[.!?]?$",
  "\\b[Hh]ar \\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+){0,2},? (?:\\p{Lu}\\p{Ll}+(?:erna|partiet),? )?begärt (?:ordet|replik|genmäle)",
  "\\b[Vv]ill \\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+)? ställa en (?:följd)?fråga",
  "\\b[Hh]ar (?:\\p{Lu}\\p{Ll}+ )+(?:en )?(?:replik|genmäle)\\b",
  "\\b(?:[Dd]är hittar vi|[Dd]å tar vi) \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Rr]eplik (?:från|av) \\p{Lu}\\p{Ll}+",
  "\\b[Vv]i börjar (?:då |nu )?med \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Dd]å står \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+)+,? begär(?:t|s)? (?:ordet|replik|genmäle)",
].join("|"), "u");
const HAND = /varsågo\p{L}*|(?<!\b(?:jag|vi) )har begärt (?:ordet|replik|genmäle)|begär(?:s|t)? (?:ordet|replik|genmäle) (?:av|från)|(?:ordet|replik|genmäle) (?:har )?begärts (?:av|från)|har begärts av|(?:(?:ger|lämnar)(?: jag)?(?: över)? |går )ordet (?:vidare |istället |sedan |nu )?(?:till|över)|ordet går (?:vidare |istället |sedan |nu )?(?:till|över)|kommer ordet (?:att )?gå (?:vidare )?till|nästa (?:talare|person på talarlistan)|\bpå tur\b|vilka repliker|replik på (?:det|detta)|vill (?:också )?replikera|välkommen (?:fram|upp)\b|välkomna(?:r)? (?:jag |vi )?(?:upp|fram)\b|^vars(?:[,.!]|$)|(?:inga|ingen) (?:fler|mer|annan) som (?:begär|begärt|önskar|vill ha) ordet/iu;
// A decision, or a point after which no member goes on in the same turn: the list is empty, the exchange is closed, the
// floor is open, the debate is over.
const STOP = /talarlistan är (?:tom|slut|uttömd)|är talarlistan (?:tom|slut)|(?:inga|ingen) (?:fler|mer) (?:på|i) talarlistan|replikskiftet (?:\p{L}+ ){0,6}(?:är |var )?(?:avslutat|över|slut)\b|(?:är|var) (?:det )?(?:här )?replikskiftet(?: också)? (?:avslutat|över|slut)|tack för (?:det )?replikskiftet|avsluta (?:det )?replikskiftet|ingen (?:mer |fler |annan )?(?:har )?begärt ordet|ordet är fritt|lämnar (?:jag )?ordet fritt|debatten (?:är )?(?:avslutad|slut)|anse debatten|kan vi (?:då )?anse (?:debatten|interpellation|frågan|den här|denna|det här|den delen)|lägga (?:\p{L}+ ){0,4}till handlingarna|vi går (?:vidare |tillbaka )?(?:på|till) talarlistan|finner (?:jag )?(?:därmed |då )?att (?:vi|fullmäktige|kommunfullmäktige|ärendet) (?:har |ska |beslutat|bifall|avslag|antagit|avgör|avgjort|valt|godkänt|anser|återremitt|vill )|\d+ ja-?röster|ja-?röster och|nej-?röster|\bvoter(?:ing|a)\b|omröstning (?:är )?begärd|begär(?:s|t)? omröstning|propositionsordning|ställer (?:jag )?proposition|(?:redo|beredda?) att gå till beslut|kan (?:vi|fullmäktige|kommunfullmäktige) (?:då |nu )?gå till beslut/iu;
const CHAIR_SENTENCE = new RegExp([
  "talarlistan är (?:tom|slut|uttömd)|är talarlistan (?:tom|slut)|(?:inga|ingen) (?:fler|mer) (?:på|i) talarlistan",
  "(?:går|gå) (?:vi )?(?:vidare |tillbaka )?(?:på|till|in på) talarlistan",
  "(?:då |nu )?är vi (?:nu |då )?(?:inne |framme )?på (?:punkt|ärende|paragraf)",
  "^(?:ärende|punkt|paragraf) (?:nummer )?\\d+\\b|^(?:och )?(?:då|nu) (?:har|tar) vi (?:ärende|punkt) |^nästa (?:ärende|punkt)",
  "kan det (?:bli|vara) (?:kommun)?fullmäktiges beslut",
  "\\b(?:(?:går|gå|börjar|fortsätter|tar) vi|vi (?:går|börjar|fortsätter|tar)) (?:nu |då )?(?:vidare )?(?:till|med|på|upp) (?:punkt(?:en)?|ärende|beslutsär[ae]nde|paragraf) (?:nummer )?\\d+|\\b(?:då|nu) har vi (?:punkt(?:en)?|ärende) (?:nummer )?\\d+|kan vi (?:då |nu )?lämna (?:den|denna|den här) punkten",
  "^(?:ja, )?(?:då|nu) (?:ska|går) vi (?:gå )?vidare\\b",
  "sätt på mick\\p{L}*|slå på mick\\p{L}*",
  "håll(?:er|a) sig\\b.{0,80}\\bberedd|^beredd\\b",
  "(?:önska|önskar) (?:er |alla |er alla )?(?:en )?(?:glad|trevlig|god|skön)|syns (?:efter|nästa|igen)|listan (?:är )?slut för (?:i ?dag|i ?kväll)|förklarar (?:mötet|sammanträdet) (?:för )?avslutat",
  "det föreligger (?:då |alltså )?(?:inget|bara ett|ett|två) (?:annat |enda )?förslag|^(?:och )?då har vi (?:bara |alltså |nu )?(?:ett|två|tre|fyra) (?:förslag|yrkanden?)|^vi ska (?:nu |då )?välja|finner (?:jag )?att så är fallet",
  "(?:då )?finns (?:det )?(?:endast|bara|enbart) (?:ett förslag|kommunstyrelsens)",
  "kan (?:då |nu |alltså )?(?:vi|fullmäktige|kommunfullmäktige) (?:då |nu |alltså )?(?:(?:kommun)?fullmäktige )?(?:besluta|bifalla|godkänna|anta|avslå|välja|göra så|anse att)",
  "är det rätt uppfattat|har jag uppfattat|jag uppfattar att|^beslut enligt|är det (?:så )?beslutat",
  "ni har hört (?:\\p{L}+ )?förslag|finns det (?:några |fler |andra )?(?:förslag|yrkanden)|är det (?:ytterligare |fler )?någon (?:mer |annan )?som (?:har yrkat|yrkar)",
  "noterar (?:inget|inga|ett|två) yrkande|inga (?:fler )?yrkanden",
  "ska vi (?:då )?(?:bifalla|besluta|avslå)",
  "finner (?:jag )?att (?:vi|fullmäktige|kommunfullmäktige|ärendet|det finns|det är|majoritet|bifall)",
  "(?:vi|då) går (?:vi )?till beslut",
  "debatten? (?:är )?(?:avslutad|slut)",
  "ingen (?:mer|fler|annan) (?:har )?(?:begärt|anmält|är anmäld)|inga (?:fler|mer) talare",
  "ordet (?:är )?fritt|lämna(?:r)? (?:jag )?ordet fritt|önskar ordet|någon (?:ytterligare|mer|annan) som (?:önskar|begär|vill ha) ordet",
  "frågar (?:jag )?(?:alltså |därför |då )?(?:kommun)?fullmäktige",
  "(?:vi )?har (?:bara |alltså |då )?(?:ett|två|tre) (?:förslag|yrkanden?)|det finns (?:bara )?ett förslag",
].join("|"), "iu");
// Words that mention procedure: the chair's in a short sentence, a member's in a long one ("… för nu är det bara
// replikskifte, med helheten så att det här blir ett kort svar …", 38 words; "… och med ett tilläggsyrkande från Krister").
const CHAIR_MENTION = /(?:sist|först|näst) på talarlistan|\bpå talarlistan\b|som är (?:ett )?svar på (?:motion|medborgarförslag|interpellation)|(?:bifalls|avslags|återremiss|tilläggs)?yrkanden? (?:från|av) |(?:har )?yrkats bifall av|med bifall av|replikskift\p{L}*/iu;
const FILLER = /^(?:(?:tack(?:\s+så(?:\s+(?:hemskt|väldigt|jätte))?\s+mycket)?(?:\s+för\s+(?:det|ordet|det\s+replikskiftet))?(?:,?\s+\p{L}+(?:\s+\p{L}+)?)?|tack\s+ska\s+(?:ni|du)\s+ha|tackar(?:\s+\p{L}+)?|stort\s+tack|tusen\s+tack|perfekt|ja|nej|bra|okej|då\s+så|då\s+gör\s+vi\s+så|då\s+är\s+det\s+(?:så\s+)?beslutat|så\s+beslutas?|beslutat|svar(?:et)?\s+(?:är\s+)?(?:ja|nej))[\s.!?…,]*)+$/iu;
type SKind = "own" | "filler" | "chair" | "hand" | "stop";
const CALL_START = /^(?:(?:tack(?: så mycket)?(?: för det)?|ja|och|okej)[,.!]?\s+)*(?:(?:och )?(?:då|nu|sen|sedan) )?(?:går ordet|ordet går|ger jag ordet|lämnar jag (?:över )?ordet|kommer ordet|nästa talare|näst på tur|därefter)\b/iu;
// Whisper leaves out a full stop before a new sentence but writes its first word with a capital: the chair's words start
// there ("… i kvarteret Uppsala Tack Tack så mycket, då går ordet till Erik Pelling").
const STARTER = /(?<=[\p{Ll}\d,]\s+)(?=(?:Tack|Tackar|Varsågo\p{L}*|Då|Därefter|Nästa|Ordet)\b)/gu;
const STARTS = /^(?:Tack|Tackar|Varsågo\p{L}*|Då|Därefter|Nästa|Ordet)\b/u;
// A name or a party alone, after a call ("Då går ordet vidare till André Fors." "Sverigedemokraterna."); one word only
// when it is a party, so the member's own "Ordförande!" after "Välkommen fram." stays theirs.
const NAME_ONLY = /^(?!.*(?:rdförande|residi|edamöter|hörare|ullmäktige))(?:(?:(?:och |en )?[Rr]eplik (?:på|till) )?\p{Lu}[\p{Ll}-]+(?:[ -]\p{Lu}[\p{Ll}-]+){1,3}|(?:och |en )?[Rr]eplik (?:på|till) \p{Lu}[\p{Ll}-]+|\p{Lu}\p{Ll}+(?:erna|partiet)|[A-ZÅÄÖ]{1,3})[.!,]?$/u;
function sKind(x: string): SKind {
  const t = x.trim();
  if (!t) return "filler";
  const w = wordCount(t);
  if (w <= 25 && STOP.test(t)) return "stop";
  if ((w <= 16 || /varsågo/iu.test(t) || (w <= 35 && CALL_START.test(t))) && (HAND.test(t) || NAMED_CALL.test(t))) return "hand";
  if (CHAIR_SENTENCE.test(t) || (w <= 30 && CHAIR_MENTION.test(t))) return "chair";
  return FILLER.test(t) ? "filler" : "own";
}
const wordCount = (x: string) => (x.match(/\p{L}+/gu) ?? []).length;
type Sent = { k: number; a: number; t: string; kind: SKind; w: number; full: string };
// A sentence that reads as the member's is cut where a capitalised starter opens words that read as the chair's ("… i
// kvarteret Uppsala Tack Tack så mycket, då går ordet till Erik Pelling"); "Då Lina från Varsågod, Moderaterna." is one call.
function soft(x: string, at: number): [number, string][] {
  if (sKind(x) !== "own") return [[at, x]];
  for (const c of x.matchAll(STARTER)) if (sKind(x.slice(c.index!)) !== "own") return [[at, x.slice(0, c.index!)], [at + c.index!, x.slice(c.index!)]];
  return [[at, x]];
}
function sentencesOf(xs: Seg[]): Sent[] {
  const out: Sent[] = [];
  xs.forEach((x, k) => {
    for (const m of x.t.matchAll(/[^.!?…]+[.!?…]*["”]?\s*|[.!?…]+\s*/g)) {
      for (const [a, p] of soft(m[0], m.index!)) if (p.trim()) out.push({ k, a, t: p.trim(), kind: sKind(p), w: wordCount(p), full: p.trim() });
    }
  });
  // Whisper cuts sentences into segments: a segment after one that ends mid-sentence goes on with that sentence ("Då
  // så," + "då ser det ut som att talarlistan är tom."; "Jag föreslår Christina" + "Stina Andersson, Moderaterna." is a
  // nomination, not the chair's call), and the two parts share one class.
  // A chain of parts is read as one sentence, for its class and for whom a call in it names ("Då välkomnar vi Andreas
  // Hervasi" + "Sverigedemokraterna, varsågod!").
  const chainOf = out.map((_, i) => i);
  for (let i = 1; i < out.length; i++) { const p = out[i - 1], c = out[i]; if (c.k !== p.k && c.a === 0 && !/[.!?…]\P{L}*$/u.test(p.t) ) chainOf[i] = chainOf[i - 1]; }
  const chains = new Map<number, number[]>();
  chainOf.forEach((g, i) => { if (!chains.has(g)) chains.set(g, []); chains.get(g)!.push(i); });
  const label = (idx: number[]) => { const full = idx.map(i => out[i].t).join(" "), kind = sKind(full); for (const i of idx) { out[i].kind = kind; out[i].full = full; } };
  for (const idx of chains.values()) {
    if (idx.length < 2) continue;
    // A chain that reads as the member's is cut where a part opens with a capitalised starter after a part that ends in a
    // word, when the rest reads as the chair's ("… i kvarteret Uppsala" + "Tack"); "Då Lina från" + "Varsågod,
    // Moderaterna." stays one call.
    const at = idx.findIndex((i, j) => j > 0 && STARTS.test(out[i].t) && /[\p{L}\d]$/u.test(out[idx[j - 1]].t));
    const rest = at > 0 ? idx.slice(at) : [];
    if (rest.length && sKind(idx.map(i => out[i].t).join(" ")) === "own" && sKind(rest.map(i => out[i].t).join(" ")) !== "own") { label(idx.slice(0, at)); label(rest); }
    else label(idx);
  }
  for (let i = 1; i < out.length; i++) if (out[i - 1].kind === "hand" && out[i].kind !== "hand" && NAME_ONLY.test(out[i].t)) out[i].kind = "hand";
  return out;
}
// Whom a call gives the floor to: a name, null for a bare "Varsågod.", undefined when the sentence names no one it calls.
// "därefter Y" is the speaker after next, and "replik på X" names the one replied to, so neither is a target.
const NAME = String.raw`(\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)*)`, PARTY_ = String.raw`(?:\p{Lu}\p{Ll}+(?:erna|partiet)|[A-ZÅÄÖ]{1,3}),?\s+`;
const TARGETS = [
  new RegExp(String.raw`[Vv]arsågo\p{L}*[,!.]?\s+${NAME}`, "u"),
  new RegExp(String.raw`[Hh]ar\s+${NAME},?\s+(?:${PARTY_})?(?:också\s+)?begärt`, "u"),
  new RegExp(String.raw`${NAME},?\s+(?:${PARTY_})?(?:har\s+)?(?:också\s+)?begär(?:t|s)?\s+(?:ordet|replik|genmäle)`, "u"),
  new RegExp(String.raw`[Oo]rdet\s+(?:vidare\s+|istället\s+)?(?:till|åt)\s+(?:(?:vice|förste|andre|kommunstyrelsens|ordförande[n]?|motionären|interpellanten|kommunalrådet|oppositionsrådet)\s+)*${NAME}`, "u"),
  new RegExp(String.raw`begärts?\s+av\s+${NAME}`, "u"),
  new RegExp(String.raw`${NAME},?\s+(?:${PARTY_})?varsågo`, "u"),
  new RegExp(String.raw`(?:[Nn]ästa talare är|[Nn]äst på tur(?: är)?|[Dd]å är det|[Ss]en har vi|[Oo]ch sen har vi|[Dd]å har vi|[Dd]å tar vi|[Dd]är hittar vi|[Vv]älkommen (?:fram|upp),?|[Vv]älkomna(?:r)? (?:jag |vi )?(?:upp|fram),?|[Vv]i börjar (?:då |nu )?med|[Rr]eplik (?:från|av)|[Dd]å står)\s+${NAME}`, "u"),
  new RegExp(String.raw`^(?:(?:[Oo]ch )?(?:[Nn]u |[Dd]å )?(?:[Hh]ar|[Ää]r det)\s+)?${NAME},\s*(?:\p{Lu}\p{Ll}+(?:erna|partiet)|[A-ZÅÄÖ]{1,3})\b(?:[,.!]?\s*(?:(?:och )?(?:vars\u00E5go\p{L}*|replik\p{L}*|genm\u00E4le|d\u00E4refter|sedan)\b.*)?)?[.!?]?$`, "u"),
];
function targetOf(x: string): string | null | undefined {
  let best: { at: number; name: string } | null = null;
  for (const re of TARGETS) { const m = x.match(re); if (m && m[1] && (!best || m.index! < best.at)) best = { at: m.index!, name: m[1] }; }
  if (best) return best.name;
  return /varsågo\p{L}*/iu.test(x) ? null : undefined;
}
// A speech opens with thanks or an address ("Tack så mycket, ordförande.", "Ordförande, ledamöter, åhörare!").
const OPENING = /^(?:(?:ja|jo|nej|okej|men),?\s+)?(?:tack|tackar|ordförande|fru ordförande|herr ordförande|ärade|presidi|bästa|kära|god (?:kväll|morgon|eftermiddag)|hej)/iu;
const procedural = (s: Sent) => s.kind === "chair" || s.kind === "hand" || s.kind === "stop";
/** A turn without a name of at least 60 words is shown as "Talare utan namn" unless it is mostly the chair's: at least
 *  half of its words in procedure or thanks (Hudiksvall 2026-02-23, 2:21:38, 336 words of the chair running a vote). */
function mostlyChair(xs: Seg[]): boolean {
  const ss = sentencesOf(xs), all = ss.reduce((a, s) => a + s.w, 0);
  return all > 0 && ss.filter(s => s.kind !== "own").reduce((a, s) => a + s.w, 0) >= all / 2 && ss.some(procedural);
}
function chairEdges(turns: Turn[], segs: Seg[]): Turn[] {
  type Out = Turn & { moved?: true };
  const out: Out[] = [];
  const segsOf = (t: Turn) => segs.filter(x => (x.s + x.e) / 2 >= t.start && (x.s + x.e) / 2 < t.end);
  // The next turn's speaker is named in the call: a word starting with the first four letters of their first or last
  // name (Whisper writes "Kenth" as "Kent", "Ötstam" for "Löthstam").
  const fold = (x: string) => norm(x.replace(/ä/gi, "e").replace(/å/gi, "o")).replace(/ph/g, "f").replace(/th/g, "t").replace(/c/g, "k").replace(/w/g, "v").replace(/z/g, "s").replace(/(\p{L})\1/gu, "$1");
  const namedIn = (nx: Turn, text: string) => {
    const toks = fold((nx.label ?? nx.speaker ?? "").replace(/\([^)]*\)/g, " ").replace(/-/g, " ")).split(" ").filter(x => x.length >= 3);
    const ws = fold(text).split(" ");
    return toks.some(tok => ws.some(w => w.length >= 3 && w.startsWith(tok.slice(0, tok.length <= 4 ? 3 : 4))));
  };
  let carry: { idx: number; start: number; text: string; rest: { start: number; text: string } | null } | null = null;
  const emitTake = (t: Turn, take: NonNullable<typeof carry>) => {
    const mid = take.rest?.start ?? t.start;
    out.push({ ...t, start: take.start, end: mid, text: take.text });
    if (take.rest) out.push({ start: mid, end: t.start, speaker: null, label: null, text: take.rest.text, moved: true });
  };
  turns.forEach((t, idx) => {
    const take = carry?.idx === idx ? carry : null;
    if (take) carry = null;
    const xs = t.speaker && !t.hidden && t.text ? segsOf(t) : [];
    if (!t.speaker && !t.hidden && t.text && wordCount(t.text) >= 60 && mostlyChair(segsOf(t))) { out.push({ ...t, moved: true }); return; }
    if (!xs.length) { if (take) emitTake(t, take); out.push(t); return; }
    const S = sentencesOf(xs), n = S.length;
    for (const x of S) if (x.kind === "filler" && /^\p{L}+\P{Lu}*\p{Lu}/u.test(x.t) && namedIn(t, x.t.replace(/^\p{L}+/u, "").replace(/\b(?:ordförande|ordföranden|presidiet|ledamöter|åhörare)\b/giu, ""))) x.kind = "chair";
    // The chair thanks the speaker by name at the end ("Tack för det, Anna Olofsdotter, Moderaterna."; "Tackar, Peter."): no
    // one thanks themself, so a short thanks naming this speaker in the turn's last 30 words is the chair's. After a call it
    // is the next speaker's ("Varsågod Erik." "Tack Elisabeth för din fråga." at the end of Elisabeth's turn).
    // A bare party name ending the member's words is the chair calling or thanking ("… i valberedningen. Tack!
    // Centerpartiet."; "Tack! Vänsterpartiet. Då går ordet över till …").
    { let k = n - 1; while (k > 0 && S[k].kind !== "own") k--; if (k > 0 && /^\p{Lu}\p{Ll}+(?:erna|partiet)[.!]?$/u.test(S[k].t)) S[k].kind = "chair"; }
    const afterCall = (i: number) => { for (let j = i - 1; j >= 0 && S[j].kind !== "own"; j--) if (S[j].kind === "hand") return true; return false; };
    for (let i = n - 1, w = 0; i >= 0 && (w += S[i].w) <= 30; i--) if (S[i].kind === "own" && S[i].w <= 14 && /^Tack(?:ar)?\b/u.test(S[i].t) && namedIn(t, S[i].t.replace(/^\p{L}+/u, "").replace(/\b(?:ordförande|ordföranden|presidiet|ledamöter|åhörare)\b/giu, "")) && !afterCall(i)) S[i].kind = "chair";
    const fo = S.findIndex(s => s.kind === "own");
    if (fo < 0) {
      if (take) emitTake(t, take);
      out.push(S.some(procedural) ? { ...t, speaker: null, label: null, moved: true } : t);
      return;
    }
    let lo = n - 1; while (S[lo].kind !== "own") lo--;
    const W = (i: number, j: number) => S.slice(i, j).reduce((a, s) => a + s.w, 0);
    const text = (i: number, j: number) => S.slice(i, j).map(s => s.t).join(" ");
    // A segment is the turn's when its middle is; its ends can lie outside, so a cut's time is kept inside the turn.
    const at = (i: number) => { const s = S[i], x = xs[s.k]; return Math.min(t.end, Math.max(t.start, x.s + (x.e - x.s) * s.a / Math.max(1, x.t.length))); };
    // Head: the last call within the first 60 words, with the member's words after it; else the chair's run before them.
    let mA = 0;
    for (let i = 0, w = 0; i < lo; i++) {
      if (w + S[i].w > 60) break;
      if (S[i].kind === "hand") { const tg = targetOf(S[i].full); if (tg ? namedIn(t, tg) : tg === null && w <= 25) mA = i + 1; }
      w += S[i].w;
    }
    if (!mA && fo > 0 && S.slice(0, fo).some(procedural)) { mA = fo; while (mA > 0 && S[mA - 1].kind === "filler") mA--; }
    // Tail: a decision, or the last call with words after it, within the last 150 words.
    let st = -1, h1 = -1;
    for (let i = mA + 1; i < n; i++) if (S[i].kind === "stop" && W(i, n) <= 150 && S.slice(mA, i).some(s => s.kind === "own")) { st = i; break; }
    for (let i = n - 1; i > mA; i--) { if (W(i + 1, n) > 150) break; if (S[i].kind === "hand") { h1 = i; break; } }
    const late = h1 >= 0 && S.slice(h1 + 1).some(s => s.kind === "own") && S.slice(mA, h1).some(s => s.kind === "own");
    const end = late ? h1 + 1 : n;
    let c = late ? h1 : lo + 1;
    if (st >= 0 && st < c) c = st;
    while (c > mA && S[c - 1].kind !== "own") c--;
    // Calls in a row at the end, with only a few words between ("Då går ordet till Saran Barsin." "Jag stryker den." "Då tar
    // vi Torbjörn Einarsson."; "… till Ismail Abukar, varsågod." "Han representerar Miljöpartiet." "Så, varsågod."): the
    // member's words end before the first of them. Only a call with a verb counts: "Lars Eriksson, Socialdemokraterna." can
    // be a member reading out nominations.
    for (let i = c - 1; i > mA; i--) { if (S[i].kind === "hand" && HAND.test(S[i].full) && W(i + 1, c) <= 8 && S.slice(mA, i).some(s => s.kind === "own")) c = i; else if (S[i].kind === "own" && W(i, c) > 8) break; }
    while (c < end && S[c].kind === "filler") c++;
    let mB = c < end && S.slice(c, end).some(procedural) ? c : n;
    let carryFrom = late && mB < n ? end : -1;
    if (W(mA, mB) < 3) { mB = n; carryFrom = -1; }
    // The words after a late call: the chair's sentences right after it stay the chair's; then the speaker's own words.
    let self = false;
    if (carryFrom >= 0) { let j = carryFrom; while (j < n && S[j].kind !== "own") j++; while (j > carryFrom && S[j - 1].kind === "filler") j--; carryFrom = j; }
    const nx = turns[idx + 1];
    const tg = carryFrom >= 0 ? S.slice(mB, carryFrom).map(x => targetOf(x.full)).filter(x => x !== undefined).at(-1) : undefined;
    const nextOk = !!nx?.speaker && nx.speaker !== t.speaker && !nx.hidden && Math.abs(nx.start - t.end) < 2;
    if (carryFrom >= 0 && tg && namedIn(t, tg) && !(nextOk && namedIn(nx, tg))) self = true;
    const toNext = carryFrom >= 0 && !self && nextOk && (tg ? namedIn(nx, tg) : tg === null && OPENING.test(S[carryFrom]?.t ?? ""));
    const cut = mA > 0 || mB < n;
    const startM = mA > 0 ? at(mA) : t.start, endM = mB < n ? at(mB) : t.end;
    let mine = cut ? text(mA, mB) : t.text, mineStart = startM;
    if (take && (mA > 0 || take.rest)) emitTake(t, take);
    else if (take) { mine = `${take.text} ${mine}`; mineStart = take.start; }
    if (mA > 0) out.push({ start: t.start, end: startM, speaker: null, label: null, text: text(0, mA), moved: true });
    out.push({ ...t, start: mineStart, end: endM, text: mine });
    if (mB < n) {
      const split = (toNext || self) && carryFrom < n, chairEnd = split ? at(carryFrom) : t.end;
      out.push({ start: endM, end: chairEnd, speaker: null, label: null, text: text(mB, split ? carryFrom : n), moved: true });
      if (split && self) out.push({ ...t, start: chairEnd, end: t.end, text: text(carryFrom, n) });
      else if (split) {
        // The next speaker's words run up to the chair's next stop or call ("… i samband med budgetarbetet. Tack så mycket."
        // then "Tack. Tack för det replikskiftet. Till med kommunordordningen.").
        let k = -1;
        for (let i = carryFrom + 1; i < n; i++) if ((S[i].kind === "stop" || S[i].kind === "hand") && S.slice(carryFrom, i).some(s => s.kind === "own")) { k = i; break; }
        if (k > 0) { while (k > carryFrom && S[k - 1].kind !== "own") k--; while (k < n && S[k].kind === "filler") k++; }
        carry = { idx: idx + 1, start: chairEnd, text: text(carryFrom, k > 0 && k < n ? k : n), rest: k > 0 && k < n ? { start: at(k), text: text(k, n) } : null };
      }
    }
  });
  // A moved part joins the chair's turn next to it, so the page does not show the chair twice in a row; never a long
  // speech without a name that is not the chair's.
  const chairish = (t: Out) => !t.speaker && !t.hidden && (t.moved || wordCount(t.text) < 60);
  const merged: Out[] = [];
  for (const t of out) {
    const prev = merged[merged.length - 1];
    if (prev && (prev.moved || t.moved) && chairish(prev) && chairish(t) && Math.abs(prev.end - t.start) < 0.5) {
      prev.end = t.end; prev.text = [prev.text, t.text].filter(Boolean).join(" "); prev.moved = true; continue;
    }
    merged.push({ ...t });
  }
  return merged.map(({ moved, ...t }) => (moved ? { ...t, chair: true as const } : t));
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
  let chapters: Chapter[] = cal.chapters;
  const fit = agendaFit(chapters.filter(c => c.level === 0), segs);
  if (fit.items) cal.info.fit = fit;
  if (fit.items >= 6 && fit.own / fit.items < 0.5) {
    console.error(`${id}: agenda chapters do not fit the audio (${fit.own} of ${fit.items} items heard in their own time); chapters not used`);
    chapters = [];
  }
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
  applyCuts(id, kept);
  // Speaking time is the speech in a turn, not its span: a break inside one (Ystad 2026-11-19, a fika break of 13 minutes
  // under one speaker's name) or a long silence counts only its words. A segment counts at most one second a word, plus 3.
  for (const item of kept) for (const t of item.turns) {
    let sec = 0;
    for (const x of segs) { const mid = (x.s + x.e) / 2; if (mid >= t.start && mid < t.end) sec += Math.min(x.e - x.s, x.t.split(/\s+/).filter(Boolean).length + 3); }
    t.spoke = Math.round(Math.max(0, Math.min(sec, t.end - t.start)));
  }
  // Text before the first chapter or between chapters with no speaker: keep it as the chair's/procedure turn (speaker null).
  return {
    id, kommun: { code, name: kName, slug: slugify(kName) }, date: rec.date ?? meta.title.match(/20\d\d-\d\d-\d\d/)?.[0] ?? "",
    title: meta.title, source: { platform: meta.platform ?? rec.platform ?? "quickchannel", page: rec.page ?? meta.page, mediaid: meta.mediaid, poster: meta.poster ?? null },
    durationSec: Math.round(dur), model: meta.model, transcribedAt: meta.transcribedAt, speakersFrom, agendaFrom, chapterClock: cal.info, spokenCorrections, chairTakeovers: chairTakeoverCount, items: kept, speakers,
  };
}

// Reviewed cuts (data/chair-cuts.json): the chair's words that the sentence rules leave inside a member's turn, each read
// in the transcript (design review pass 4, B7). A part goes to the chair, to no name (a guest such as the auditor), stays
// the speaker's, or is dropped (the recogniser's junk: quoted fragments, a phrase looping); its time is the turn's, shared by characters. An entry that no longer matches stops the build.
type Cut = { meeting: string; at: number; speaker: string; first?: "chair" | "unnamed" | "drop"; split?: [string, "chair" | "unnamed" | "speaker" | "drop"][]; why: string };
const CUTS: Cut[] = existsSync("data/chair-cuts.json") ? JSON.parse(readFileSync("data/chair-cuts.json", "utf8")).cuts : [];
function applyCuts(id: string, items: Item[]) {
  for (const c of CUTS) {
    if (c.meeting !== id) continue;
    let hit: { item: Item; k: number } | null = null;
    for (const item of items) { const k = item.turns.findIndex(t => !!t.label?.startsWith(c.speaker) && Math.abs(t.start - c.at) <= 2); if (k >= 0) { hit = { item, k }; break; } }
    if (!hit) throw new Error(`${id}: data/chair-cuts.json: no turn by ${c.speaker} at ${c.at}`);
    const t = hit.item.turns[hit.k];
    const marks = (c.split ?? []).map(([m, as]) => ({ i: t.text.indexOf(m), as }));
    if (marks.some(x => x.i <= 0)) throw new Error(`${id}: data/chair-cuts.json: a split's text is not in ${c.speaker}'s turn at ${c.at}`);
    const time = (i: number) => t.start + (t.end - t.start) * i / t.text.length;
    const bounds = [{ i: 0, as: c.first ?? "speaker" }, ...marks.sort((a, b) => a.i - b.i)];
    const parts: Turn[] = bounds.map((b, j) => {
      const e = j + 1 < bounds.length ? bounds[j + 1].i : t.text.length;
      const piece: Turn = { ...t, start: time(b.i), end: time(e), text: t.text.slice(b.i, e).trim() };
      if (b.as === "speaker") return piece;
      const { chair: _c, ...rest } = piece;
      return b.as === "chair" ? { ...rest, speaker: null, label: null, chair: true } : { ...rest, speaker: null, label: null };
    }).filter((p, j) => p.text && bounds[j].as !== "drop");
    hit.item.turns.splice(hit.k, 1, ...parts);
  }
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
