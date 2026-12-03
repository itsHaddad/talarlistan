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
export type Turn = { start: number; end: number; speaker: string | null; label: string | null; text: string; hidden?: "public" | "unidentified"; chair?: boolean; spoke?: number };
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
// Reviewed agenda fixes (data/agenda-fixes.json) for recordings without agenda chapters: the title of an item the chair
// named only by number ("Punkt 8" is never published), or an item the chair announced in words the reader does not
// take ("Då har vi nästa punkt som vi har bordlagt. Det är …"). Each was read in the transcript; one that no longer
// matches stops the build.
type AgendaFix = { meeting: string; n?: number; at?: number; from?: string; title: string; why: string };
const AGENDA_FIXES = (JSON.parse(await Bun.file("data/agenda-fixes.json").text()) as { fixes: AgendaFix[] }).fixes;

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
// Also the list running out and the question before a decision ("Talarlistan, Tom, kommunfullmäktige är redo att gå till
// beslut", Gävle 15 June 2026; "Är vi redo att gå till beslut?" inside 34 members' turns on 2026-12-03).
const CHAIR_DECIDES = /\b(kan (då )?(kommun)?fullmäktige (också )?(besluta|bifalla|godkänna|anta|avslå|fastställa|ställa sig)|frågar (jag )?(kommun)?fullmäktige (om|ifall)|ställer (kommun)?fullmäktige sig bakom|finner (jag )?att (det finns )?(en )?majoritet|jag finner att (kommun)?fullmäktige|ställer proposition|propositionsordning|ordet är fritt|vilka önskar|den som (vill|önskar) bifalla|ni som (anser|vill) (att )?bifalla|(redo|beredda?) att gå till beslut|talarlistan,? (är |var )?tom\b|(är|var) talarlistan tom|kan vi (därmed |då |nu )?avsluta (överläggningen|debatten)|propositionen godtas|är det (då )?fullmäktiges mening|(då|nu) är det nästa (motion|ärende|punkt|interpellation|fråga))/i;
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
  "\\b[Hh]ar (?:då )?\\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+){0,2},? (?:(?:som |från )?\\p{L}+(?:erna|partiet),? )?begärt (?:ordet|replik|genmäle)",
  "\\b[Dd]å har vi \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+(?:,? (?:från )?\\p{Lu}\\p{Ll}+(?:erna|partiet))?[.!]?$",
  "\\b[Hh]ar vi (?:en )?replik (?:från |av )?\\p{Lu}\\p{Ll}+",
  // "Då var det Karin Arvidsson." (Töreboda), "Var har vi Ove Bengtsson, Socialdemokraterna." (Laholm): the cold user's re-check of 39bcd87.
  "^(?:(?:[Oo]ch|[Tt]ack(?:ar)?) )?[Dd]å (?:är|var) det \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+(?:,? (?:från )?\\p{Lu}\\p{Ll}+(?:erna|partiet))?[.!]?$",
  "\\b[Vv]ar har vi \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Dd]å (?:är|var) det \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+,? (?:och )?(?:därefter|sedan|sen)\\b",
  "\\b[Vv]ill \\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+)? ställa en (?:följd)?fråga",
  "\\b[Hh]ar (?:\\p{Lu}\\p{Ll}+ )+(?:en )?(?:replik|genmäle)\\b",
  "\\b(?:[Dd]är hittar vi|[Dd]å tar vi) \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Rr]eplik (?:från|av) \\p{Lu}\\p{Ll}+",
  "\\b[Vv]i börjar (?:då |nu )?med \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Dd]å står \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  // "Då välkomnar vi Ann Olofsdotter, Moderaterna.", "Då har det blivit dags för Carl Magnus Wiklund", "Då är det repliker från
  // Paula Nilsson", "Nu står Lena i tur" (design review pass 6, B7).
  "\\b[Vv]älkomnar (?:(?:vi|jag|du) )?(?:upp |fram )?\\p{Lu}\\p{Ll}+",
  "\\b[Dd]ags för \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)+",
  "\\b[Dd]å är det repliker? (?:från|av|på) \\p{Lu}\\p{Ll}+",
  "\\bstår \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)* i tur\\b",
  "\\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+)+,? begär(?:t|s)? (?:ordet|replik|genmäle)",
  // "Då får Victor Öberg sin andra replik.", "Ja, och då får Viktor Öberg svara.", "Och då får Ulrika börja" (design
  // review pass 5, B7, and the cold user's re-check of 2ca0a7c).
  "\\b[Dd]å får \\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)* (?:svara|börja|ordet|sin (?:andra |första |tredje |sista )?replik|en replik|replik)\\b",
  "\\p{Lu}\\p{Ll}+(?:[ -]\\p{Lu}\\p{Ll}+)* (?:har (?:en )?replik på (?:dig|er)|får (?:en |sin (?:andra |första )?)?replik)\\b",
  "^\\p{Lu}\\p{Ll}+(?: \\p{Lu}\\p{Ll}+){0,2},? (?:\\p{L}+(?:erna|partiet),? )?replik[.!]?$",
].join("|"), "u");
const HAND = /\bbegär replik en gång till\b|vill du ta (?:din|en) replik|är det så att (?:du|\p{Lu}\p{Ll}+) begär (?:replik|ordet)|varsågo\p{L}*|(?<!\b(?:jag|vi) )har begärt (?:ordet|replik|genmäle)|begär(?:s|t)? (?:ordet|replik|genmäle) (?:av|från)|(?:ordet|replik|genmäle) (?:har )?begärts (?:av|från)|har begärts av|(?:(?:ger|lämnar)(?: jag| vi)?(?: över)? |går )ordet (?:vidare |istället |sedan |nu |över |först |igen )?(?:till|över)|ordet går (?:vidare |istället |sedan |nu )?(?:till|över)|kommer ordet (?:att )?gå (?:vidare )?till|nästa (?:anmälda )?(?:talare|person på talarlistan)|näste? (?:man|talare|person) på talarlistan|(?:vår )?första (?:person|talare) på talarlistan|\bpå tur\b|(?:replik|genmäle) (?:är |har )?(?:begärd|begärt|begärts|begärs) (?:av|från)|(?<!\b(?:jag|vi) )(?:har|med) (?:en )?replik på (?:dig|er)\b|begärt replik på dig|(?<!\b(?:jag|vi) )får (?:en |sin (?:andra |första |tredje |sista )?|ingen )?replik\b|\bvarsol\b|vilka repliker|går vi vidare på talarlistan|(?<!\b(?:jag|vi) )(?:har|med) (?:en )?replik på \p{Lu}|^(?:och )?(?:med )?replik på \p{Lu}|\bdå får du (?:ingen |en |sin \p{L}+ )?replik|^(?!.*\bjag\b).*\bbegär(?:t|s)? (?:ordet|replik|genmäle)[.!?]?$|replik på (?:det|detta)|vill (?:också )?replikera|välkommen (?:fram|upp)\b|välkomna(?:r)? (?:jag |vi )?(?:upp|fram)\b|^vars(?:[,.!]|$)|\bvars god\b|(?:inga|ingen) (?:fler|mer|annan) som (?:begär|begärt|önskar|vill ha) ordet|^(?:och )?ordet är ditt\b/iu;
// A call where no speaker system marks the turns (past the chapters' end): the words after it are someone else's.
const TAIL_CALL = { test: (x: string) => HAND.test(x) || NAMED_CALL.test(x) };
// A decision, or a point after which no member goes on in the same turn: the list is empty, the exchange is closed, the
// floor is open, the debate is over.
const STOP = /^(?:och )?(?:då )?frågar jag (?:kommun)?fullmäktige[.?!]?$|^(?:kommun)?fullmäktige beslutar (?:enligt|att)\b|\blämnar vi (?:det |detta )?(?:här )?replikskifte\p{L}*|\b(?:går|gå) (?:vi )?tillbaka till talarl\p{L}*|\btar tillbaka talarlistan|\binte (?:att )?(?:någon|några) (?:mer|fler|annan|ytterligare) (?:som )?(?:har )?(?:satt upp sig|anmält sig|begärt ordet)|redo att gå till beslut|\bslut på talare\b|\bsluttalat\b|(?:till)?frågar (?:jag )?(?:kommun)?fullmäktige (?:om|ifall)\b|^(?:och )?(?:då )?(?:inget|ingen) (?:mer |fler )?(?:genmäle|replik)\b|\b(?:ser|finns) (?:jag )?inte (?:att det (?:är|finns) |några )?(?:fler|flera)(?: talare)? på (?:tal)?listan|talarlistan,? (?:är |var )?(?:tom|slut|uttömd)\b|(?:är|var) talarlistan (?:tom|slut)|kan vi (?:därmed |då |nu )?avsluta (?:överläggningen|debatten)|avslutar vi (?:därmed )?debatten|^(?:(?:och|så) )?(?:då )?beslutar (?:då )?(?:kommun)?fullmäktige\b|ajournera\p{L}* (?:vi |oss\b|\p{L}*mötet|\p{L}*sammanträdet)|kan vi (?:då )?anse\b|^(?:och )?(?:då |nu )?(?:går|gå|tar) (?:vi )?(?:vidare )?(?:till )?(?:punkt|ärende)(?: nummer)? \d+|\bdå avslutar vi\b|(?:vi )?har (?:fler|flera|ytterligare) (?:talare )?på talarlistan|ajourneras|ajournera sig|bryta för (?:fika|kaffe)|fikan har kommit|propositionen godtas|godtas (?:den )?propositionen|är det (?:då )?fullmäktiges mening|klubbar vi|kan vi (?:då )?med [^.?!]{1,30} (?:besluta|anse)|(?:ingen|inga|inget|inte (?:fler|några))(?: fler| mer| ytterligare| nyttigare)?(?: talare)? på talarlistan|inte att det är fler på talarlistan|(?:inga|ingen) (?:fler|mer) (?:på|i) talarlistan|replikskiftet (?:\p{L}+ ){0,6}(?:är |var )?(?:avslutat|över|slut)\b|(?:är|var) (?:det )?(?:här )?replikskiftet(?: också)? (?:avslutat|över|slut)|tack för (?:det )?replikskiftet|avsluta (?:det )?replikskiftet|ingen (?:mer |fler |annan )?(?:har )?begärt ordet|ordet är fritt|lämnar (?:jag )?ordet fritt|debatten (?:är )?(?:därmed )?(?:avslutad|slut)|anse debatten|kan vi (?:då )?anse (?:debatten|interpellation|frågan|den här|denna|det här|den delen)|lägga (?:\p{L}+ ){0,4}till handlingarna|vi går (?:vidare |tillbaka )?(?:på|till) talarlistan|finner (?:jag )?(?:därmed |då )?att (?:vi|fullmäktige|kommunfullmäktige|ärendet) (?:har |ska |beslutat|bifall|avslag|antagit|avgör|avgjort|valt|godkänt|anser|återremitt|vill )|\d+ ja-?röster|ja-?röster och|nej-?röster|\bvoter(?:ing|a)\b|omröstning (?:är )?begärd|begär(?:s|t)? omröstning|propositionsordning|ställer (?:jag )?proposition|(?:redo|beredda?) att gå till beslut|kan (?:vi|fullmäktige|kommunfullmäktige) (?:då |nu )?gå till beslut|överläggningen (?:är )?(?:därmed |då )?(?:avslutad|slut)|inte (?:något|några) (?:ytterligare |mer |fler )?(?:genmäle|replik)|ingen (?:mer|fler|annan|ytterligare) (?:anmäld )?talare(?! \p{Ll}+r\b)|finner (?:jag )?svaret|tallistan,? (?:är |var )?(?:tom|slut)|(?:är|var) tallistan (?:tom|slut)|ajourner\p{L}* (?:oss|mötet|sammanträdet|fullmäktige|i \d+|till|fram till)|ajournering (?:fram )?till|inte (?:att )?(?:någon|några) (?:mer|fler|annan|ytterligare) (?:som )?(?:vill|önskar) (?:prata|yttra sig|debattera|ha ordet|säga något|tala)|finner (?:jag )?att (?:\p{L}+ ){0,3}(?:förslag\p{L}*|yrkande\p{L}*|motionen|linjen) (?:har )?(?:vunnit|fått) (?:bifall|majoritet)|har vunnit bifall|är det (?:då )?(?:mötets|fullmäktiges|kommunfullmäktiges) mening|bryter (?:vi )?(?:i |för )?(?:en )?(?:kort )?(?:paus|fika|lunch|kaffe)|replikrätt\p{L}* (?:är )?(?:därmed )?(?:avslutad|avslutat|slut)|ställer (?:jag )?(?:dem|förslagen|yrkandena|dessa|de två|de båda) mot varandra/iu;
const CHAIR_SENTENCE = new RegExp([
  "talarlistan är (?:tom|slut|uttömd)|är talarlistan (?:tom|slut)|(?:inga|ingen) (?:fler|mer) (?:på|i) talarlistan",
  "(?:går|gå) (?:vi )?(?:vidare |tillbaka )?(?:på|till|in på) talarlistan",
  "(?:då |nu )?är vi (?:nu |då )?(?:inne |framme )?på (?:punkt|ärende|paragraf)",
  "^(?:ärende|punkt|paragraf) (?:nummer )?\\d+\\b|^(?:och )?(?:då|nu) (?:har|tar) vi (?:ärende|punkt) |^nästa (?:ärende|punkt)",
  "kan det (?:bli|vara) (?:kommun)?fullmäktiges beslut",
  "\\b(?:(?:går|gå|börjar|fortsätter|tar) vi|vi (?:går|börjar|fortsätter|tar)) (?:nu |då )?(?:vidare )?(?:till|med|på|upp) (?:punkt(?:en)?|ärende|beslutsär[ae]nde|paragraf) (?:nummer )?\\d+|\\b(?:då|nu) har vi (?:punkt(?:en)?|ärende) (?:nummer )?\\d+|kan vi (?:då |nu )?lämna (?:den|denna|den här) punkten",
  "^(?:ja, )?(?:då|nu) (?:ska|går) vi (?:gå )?vidare\\b",
  "sätt på mick\\p{L}*|slå på mick\\p{L}*",
  // "Går vidare till punkt 9, riktlinjer för …", "Vi har kommit till punkt 10", "… kan Christoffer Dahlgren göra sig redo",
  // replacements announced ("Emanuel Fyrbacken utgår, och Vänsterpartiet har ingen ersättare", "… och ersätts av Maud Linde").
  "^(?:och )?(?:då |nu )?(?:går|gå) vidare till (?:punkt|ärende)|vi har (?:nu )?kommit till (?:punkt|ärende)|göra sig redo|gör dig redo",
  "^(?:och )?(?:då )?ni har hört (?:valberedningens |presidiets |kommunstyrelsens )?förslag(?:et)?\\b",
  "^frågeställare (?:är|blir) |\\boch svarar gör\\b",
  "protokollsanteckning\\p{L}* (?:från|av) .{0,40}?(?:lämnas|läggs) (?:in|till)|kan du lämna in (?:en |din )?protokollsanteckning|önskar du (?:presentera|läsa upp) (?:den|det)",
  "på (?:ditt|ert|hans|hennes|det|\\p{Lu}\\p{Ll}+s) (?:inlägg|anförande\\p{L}*),? (?:så )?har (?:då )?.{0,90}?begärt (?:replik|ordet)|\\b(?:ska vi|vi ska) (?:nu )?gå (?:vidare )?till (?:punkt|ärende)|går vi över till",
  "\\butgår\\b.{0,60}\\bersättare|lämnat (?:mötet|sammanträdet)|(?:,|och) (?:ersätts|ersatts) av (?!(?:en|ett|den|det|de|nya?|andra)\\b)|tjänstgör(?:ande)? istället för",
  "håll(?:er|a) sig\\b.{0,80}\\bberedd|^beredd\\b",
  "(?:önska|önskar) (?:er |alla |er alla )?(?:en )?(?:glad|trevlig|god|skön)|syns (?:efter|nästa|igen)|listan (?:är )?slut för (?:i ?dag|i ?kväll)|förklarar (?:mötet|sammanträdet) (?:för )?avslutat",
  "det föreligger (?:då |alltså )?(?:inget|bara ett|ett|två) (?:annat |enda )?förslag|^(?:och )?då har vi (?:bara |alltså |nu )?(?:ett|två|tre|fyra) (?:förslag|yrkanden?)|^vi ska (?:nu |då )?välja|finner (?:jag )?att så är fallet",
  "(?:då )?finns (?:det )?(?:endast|bara|enbart) (?:ett förslag|kommunstyrelsens)",
  "kan (?:då |nu |alltså )?(?:vi|fullmäktige|kommunfullmäktige) (?:då |nu |alltså )?(?:(?:kommun)?fullmäktige )?(?:besluta|fatta beslut|bifalla|godkänna|anta|avslå|välja|göra så|anse att)",
  "är det rätt uppfattat|det är rätt uppfattat|har jag uppfattat|jag uppfattar att|^beslut enligt|är det (?:så )?beslutat|innan jag släpper fram|vad vi har för (?:yrkanden|förslag)|(?:återtar|återupptar) (?:vi )?(?:mötet|sammanträdet)",
  "(?:ni har|har ni) hört (?:\\p{L}+ )?(?:\\p{L}+ )?(?:\\p{L}+ )?(?:förslag|yrkande)|finns det (?:några |fler |andra )?(?:förslag|yrkanden)|är det (?:ytterligare |fler )?någon (?:mer |annan )?som (?:har yrkat|yrkar)",
  // The chair asks for nominations ("Vem nominerar ni till uppdrag som förste vice ordförande i tekniska nämnden …", Habo).
  "^(?:och )?är det (?:fler|flera|någon|några) (?:fler )?repliker?\\b|^(?:är det )?någon (?:däremot|emot)\\??$|(?:vem|vilka|vilken) nominerar (?:ni|valberedningen)|\\bnominerar ni\\b|^valberedningen nominerar|(?:till|för) uppdrag(?:et)? som (?:förste |andre |1:e |2:e )?(?:vice )?ordförande",
  "noterar (?:inget|inga|ett|två) yrkande|inga (?:fler )?yrkanden|(?:har (?:det )?|det har )kommit (?:in )?(?:ett|två|tre|fyra) (?:förslag|yrkanden)|är (?:förslagen|yrkandena?) (?:rätt|korrekt) uppfattade?",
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
const STARTER = /(?<=[\p{Ll}\d,]\s+)(?=(?:Tack|Tackar|Varsågo\p{L}*|Då|Därefter|Nästa|Ordet|Nu)\b)/gu;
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
  for (const c of x.matchAll(/(?<=,\s+)(?=då (?:välkomnar|går ordet|lämnar jag|ger jag ordet)\b)/gu)) if (sKind(x.slice(c.index!)) !== "own") return [[at, x.slice(0, c.index!)], [at + c.index!, x.slice(c.index!)]];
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
  new RegExp(String.raw`[Oo]rdet\s+(?:(?:att\s+)?går?\s+)?(?:vidare\s+|istället\s+|först\s+|nu\s+|igen\s+)?(?:till|åt)\s+(?:(?:vice|förste|andre|kommunstyrelsens|ordförande[n]?|motionären|interpellanten|kommunalrådet|oppositionsrådet)\s+)*${NAME}`, "u"),
  new RegExp(String.raw`begär(?:ts?|d)\s+av\s+${NAME}`, "u"),
  new RegExp(String.raw`[Dd]å får\s+${NAME}\s+(?:svara|börja|ordet|sin|en|replik)`, "u"),
  new RegExp(String.raw`${NAME}\s+(?:har (?:en )?replik på|får (?:en |sin (?:andra |första )?)?replik)`, "u"),
  new RegExp(String.raw`(?:[Nn]äste? (?:man|talare|person) på talarlistan är|(?:[Vv]år )?[Ff]örsta (?:person|talare) på talarlistan är)\s+${NAME}`, "u"),
  new RegExp(String.raw`${NAME},?\s+(?:${PARTY_})?varsågo`, "u"),
  new RegExp(String.raw`^${NAME},?\s+(?:${PARTY_})?replik[.!]?$`, "u"),
  new RegExp(String.raw`(?:[Nn]ästa talare är|[Nn]äst på tur(?: är)?|[Dd]å (?:är|var) det|[Vv]ar har vi|[Ss]en har vi|[Oo]ch sen har vi|[Dd]å har vi|[Dd]å tar vi|[Dd]är hittar vi|[Vv]älkommen (?:fram|upp),?|[Vv]älkomna(?:r)? (?:jag |vi )?(?:upp|fram),?|[Vv]i börjar (?:då |nu )?med|[Rr]eplik (?:från|av)|[Dd]å står|[Nn]u står|[Vv]älkomnar(?: (?:vi|jag|du))?(?: upp| fram)?,?|[Dd]ags för|[Dd]å är det repliker? (?:från|av))\s+${NAME}`, "u"),
  new RegExp(String.raw`^(?:(?:[Oo]ch )?(?:[Nn]u |[Dd]å )?(?:[Hh]ar|[Ää]r det)\s+)?${NAME},\s*(?:\p{Lu}\p{Ll}+(?:erna|partiet)|[A-ZÅÄÖ]{1,3})\b(?:[,.!]?\s*(?:(?:och )?(?:vars\u00E5go\p{L}*|replik\p{L}*|genm\u00E4le|d\u00E4refter|sedan)\b.*)?)?[.!?]?$`, "u"),
];
function targetOf(x: string): string | null | undefined {
  let best: { at: number; name: string } | null = null;
  for (const re of TARGETS) { const m = x.match(re); if (m && m[1] && (!best || m.index! < best.at)) best = { at: m.index!, name: m[1] }; }
  if (best) return best.name;
  return /varsågo\p{L}*|\bvars god\b|\bvarsol\b|välkommen (?:fram|upp)|replik på dig|ordet är ditt/iu.test(x) ? null : undefined;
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
// Names as Whisper writes them: "Kent" for "Kenth", "Viktor" for "Wiktor", "Malmqvist" for "Malmquist".
const fold = (x: string) => norm(x.replace(/ä/gi, "e").replace(/å/gi, "o")).replace(/ph/g, "f").replace(/th/g, "t").replace(/c/g, "k").replace(/w/g, "v").replace(/z/g, "s").replace(/(\p{L})\1/gu, "$1");
function lev(a: string, b: string): number {
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; }
  return p[b.length];
}
/** A word of a call is one of a name's words: the same after folding, or a letter or two off in a longer name; loose, a
 *  three-letter name may be a letter off too ("Tove" for Ove), when the surname fits as well. */
const closeName = (w: string, b: string, loose = false) => { const x = fold(w); return x === b || (b.length >= (loose ? 3 : 5) && lev(x, b) <= (b.length >= 8 ? 2 : 1)); };
/** A surname as Whisper writes it: the same first letter, at most 45 % different ("Eolh" for Edholm, "Miljus" for Myléus,
 *  "Wachtmern" for Waktmar). */
const likeName = (w: string, b: string) => { const x = fold(w); return closeName(w, b) || (x[0] === b[0] && lev(x, b) <= Math.ceil(0.45 * Math.max(x.length, b.length))); };
/** How well the words of a call (["Ove", "Bengtsson"]) fit a name: 3 when a given name is exact and the surname fits, 2 when
 *  the given name is a letter off, 1 for a lone given name, 0 otherwise. Any word but the last is a given name: Swedes often
 *  go by their second ("Ove Bengtsson" is Oskar Ove Roland Bengtsson, Laholm). A surname alone fits no one ("Vanja Dahlén" is
 *  not Kristofer Dahlgren); a middle name counts with the first ("Carl Otto Hjelman" for Carl Otto Gählman, Kalix). */
function nameFit(ws: string[], label: string): 0 | 1 | 2 | 3 {
  const lw = fold(label.replace(/\([^)]*\)/g, " ").replace(/\s+-\s+.*$/, "").replace(/-/g, " ")).split(" ").filter(x => x.length >= 2);
  if (!lw.length || !ws.length) return 0;
  const given = lw.length >= 2 ? lw.slice(0, -1) : lw;
  let best = 0;
  ws.forEach((w, k) => {
    const exact = given.includes(fold(w));
    if (!exact && !given.some(b => closeName(w, b, true))) return;
    const rest = ws.filter((_, j) => j !== k);
    const sur = lw.length >= 2 && rest.some(x => likeName(x, lw[lw.length - 1]));
    const mid = lw.length >= 3 && rest.some(x => fold(x) !== fold(w) && lw.slice(1, -1).some(b => closeName(x, b)));
    if (sur || mid) best = Math.max(best, exact ? 3 : 2);
    else if (ws.length === 1 && given.some(b => closeName(w, b))) best = Math.max(best, 1);
  });
  return best as 0 | 1 | 2 | 3;
}
/** The chair thanks a speaker by name: "Tack för det Roger Jönsson, Socialdemokraterna.", "Tack Kent.", "Så, tack för det
 *  Kerstin." (design review pass 6, B7). True when the name is this label's. */
const THANKS_NAME = /^(?:(?:[Ss]å|[Oo]ch|[Jj]a|[Oo]kej|[Dd]å),?\s+)?[Tt]ack(?:ar)?(?:\s+(?:så\s+)?(?:hemskt\s+|väldigt\s+|jätte)?mycket)?(?:\s+för\s+det)?,?\s+(\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+){0,3})(?!\p{L})/u;
function thanksOwn(label: string, x: string): boolean {
  const m = label ? x.match(THANKS_NAME) : null;
  const ws = m ? m[1].split(/[ -]/).filter(w => !/(?:erna|partiet)$/u.test(w)) : [];
  // The first name decides: Whisper garbles the surname ("Tack för det Sverker-Maja" for Sverker Meyer, "Tack Mats Styr" for
  // Mats Fyhr), and no one thanks themself.
  return ws.length > 0 && nameFit(ws.slice(0, 1), label) >= 1;
}
// A break or a decision: the member's words end before it for good, so the chair's words before it are looked for too.
// The list or the debate closed, or the decision: no member goes on after it in the same turn.
const CLOSING = /tal(?:ar)?listan,? (?:är |var )?(?:tom|slut)|(?:är|var) tal(?:ar)?listan (?:tom|slut)|ingen (?:mer|fler) (?:talare )?på tal(?:ar)?listan|(?:debatten|överläggningen) (?:är )?(?:därmed |då )?(?:avslutad|slut)|anse (?:att )?(?:den här |denna )?(?:debatten|överläggningen)|proposition|ja-?röster|nej-?röster|finner (?:jag )?(?:därmed |då )?att|mot varandra|(?:kommun)?fullmäktige beslutar|beslutar (?:kommun)?fullmäktige|till handlingarna/iu;
const STRONG_STOP = /ajourner\p{L}*|ajournering|tal(?:ar)?listan,? (?:är |var )?(?:tom|slut)|(?:är|var) tal(?:ar)?listan (?:tom|slut)|bryter (?:vi )?(?:i |för )?(?:en )?(?:kort )?(?:paus|fika|lunch|kaffe)|ingen (?:mer|fler) (?:talare )?på tal(?:ar)?listan|(?:debatten|överläggningen) (?:är )?(?:därmed |då )?(?:avslutad|slut)|anse (?:att )?(?:den här |denna )?(?:debatten|överläggningen)|talarlistan,? (?:är |var )?(?:tom|slut)|(?:är|var) talarlistan (?:tom|slut)|proposition|ja-?röster|nej-?röster|finner (?:jag )?(?:därmed |då )?att|mot varandra|(?:kommun)?fullmäktige beslutar|beslutar (?:kommun)?fullmäktige|till handlingarna|bryta för (?:fika|kaffe|lunch)|fikan har kommit/iu;
const nameWords = (label: string) => fold(label.replace(/\([^)]*\)/g, " ").replace(/\s+-\s+.*$/, "").replace(/-/g, " ")).split(" ").filter(x => x.length >= 3);
/** A capitalised word of x is one of the label's names, as a whole word within a letter or two (stricter than a prefix,
 *  which takes "personal" for "Per"). */
function nameHit(label: string, x: string): boolean {
  const ns = nameWords(label);
  return (x.match(/\p{Lu}\p{Ll}+/gu) ?? []).some(w => { const a = fold(w); return ns.some(b => a === b || (b.length >= 5 && lev(a, b) <= (b.length >= 8 ? 2 : 1))); });
}
/** Someone calls or thanks the speaker by name: their name, and no "jag" and no nomination ("Peter Nofors heter jag",
 *  "vi föreslår väl mig då Ola Lundberg som ordinarie" stay theirs). */
// Only a call or a thanks: call words, names alone, or a party name at the end ("Det är Björn Heder, Moderaterna.", "Fredrik
// Engdevik får replik.", "En vädjan att försöka hålla dig till tiden, Leif."). "Ola har nog delvis rätt där Mats.", a quote
// ("säger: 'Det är inte sant det Gunnar säger'"), a signature ("… ledamot i kommunfullmäktige", "underskrivet av"), a
// greeting ("Goddag, Torbjörn Johansson, ordförande kommunrevisionen.") and words to the chair stay the speaker's.
const CALLISH = /tack|för det|så mycket|varsågod|var så god|\bvarsol\b|välkom\p{L}*|\bordet\b|replik|genmäle|talarlist\p{L}*|häng kvar|\btiden\b|\byrkat\b|begär\p{L}*|\bförslag\b|\b(?:kan|har|vill|ska|mejlar|skickar|tar) du\b|\bdu\b[^.!?]*\?|fullmäktige|din tur|först ut|ordningsfråga|\bsäga\b|\bdå (?:är|var) det \p{Lu}|\bdå har vi\b|^(?:och |så )?det är \p{Lu}|(?:demokr\p{L}*|erna|partiet|listan)\W*$/iu;
const NAMES_ONLY = /^(?:(?:och|då|så)\s+)?\p{Lu}[\p{L}-]*(?:[ ,]+(?:och\s+)?\p{Lu}[\p{L}-]*)*[.!?,]*$/u;
const calledByName = (label: string, x: string) => nameHit(label, x) && (CALLISH.test(x) || NAMES_ONLY.test(x)) && !/[:"”“]/.test(x)
  && !/\b(?:jag|mig|min|mitt|mina|heter)\b/iu.test(x) && !/\b(?:föreslår|nominerar|nominera|valt|ledamot|underskriv\p{L}*|undertecknad|revision\p{L}*|goddag|god dag|god kväll|god morgon|hej)\b|\bsom (?:ersättare|ordinarie|vice|gruppledare)\b|(?:tack|fru|herr|ärade|bästa|kära)\p{L}*,? (?:så mycket,? )?(?:ordförande|presidi)/iu.test(x);
// The speaker's own opening ("Tack presidiet och alla ni som lyssnar.", "Ordförande, ledamöter …"): no call after it.
// What a member says and the chair does not (also the runner's check on the chair's boxes).
const MEMBER_SAYS = /\b(?:jag|vi) (?:yrkar|vill (?:yrka|börja|bara|också|säga)|tycker|anser|menar|föreslår)\b|\byrka(?:r)? (?:bifall|avslag|återremiss)|\bbifall till\b/iu;
// One of a list the speaker reads ("Anders Jansson, Glad. Moderaterna. Peter Johansson, Moderaterna."): not a call.
const LISTED = /^(?:\p{Lu}[\p{L}-]+ ){1,3}\p{Lu}[\p{L}-]+, \p{Lu}[\p{L}-]+\.?$/u;
const SPEECH_OPEN = /^(?:(?:ja|jo|nej|okej|men),?\s+)?(?:tack\p{L}*,?\s+(?:så mycket,?\s+)?(?:fru |herr )?(?:ordförande|presidi\p{L}*)|(?:fru |herr )?ordförande\b|ärade|presidi|bästa|kära|god (?:kväll|morgon|eftermiddag)|hej)/iu;
/** "Niklas: Så underhållet …" at the head of Niklas's turn: Whisper wrote the chair's call as a label. */
function splitLabel(S: Sent[], label: string): Sent[] {
  for (let i = 0; i < Math.min(S.length, 4); i++) {
    const m = S[i].t.match(/^(\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)?):\s+(?=\S)/u);
    if (!m || !nameHit(label, m[1])) continue;
    const rest = S[i].t.slice(m[0].length);
    S.splice(i, 1, { ...S[i], t: `${m[1]}:`, full: `${m[1]}:`, kind: "chair", w: 1 }, { ...S[i], a: S[i].a + m[0].length, t: rest, full: rest, kind: sKind(rest), w: wordCount(rest) });
    break;
  }
  return S;
}
type Who = (name: string, said?: string) => { speaker: string; label: string } | null;
/** Names more than words: a roll call, a vote or an election list ("Och Håkan Nyman, Socialdemokraterna här.", "Östervåler
 *  Harbo och Rut Engström, SPF Heby."), not a speech after a call. */
const listy = (x: string) => { const w = wordCount(x); return w >= 3 && (x.match(/\p{Lu}\p{Ll}+/gu) ?? []).length >= w / 2; };
/** A turn that holds another member's speech after the chair's call ("… Tack. Ja tack. Då har Camilla Palm begärt ordet.
 *  Ordförande, ledamöter …", Kristianstad 10 November 2026; "Tack så mycket, Thomas. Då kommer ordet gå till Pernilla
 *  Persson", Gävle 23 November 2026): the chapters missed a speaker. The turn is split at the call, when the call names
 *  someone else and both sides hold at least 40 of the members' words: the chair's words, then the speech, under the one
 *  speaker of the meeting the call names, else without a name. The segments are split at the same places, so each part
 *  keeps exactly its sentences. */
/** A replik or genmäle runs a minute or two, so words after such a call past about three minutes hold other speakers too
 *  (Kristianstad 10 November 2026, 3:40:16: sixteen minutes after "replik begärts av Martin Hallenström Skoglund"); a
 *  speech past twelve minutes likewise. Such words are named after no one. */
const fitsCall = (call: string, words: number) => words <= (/replik|genmäle/iu.test(call) ? 450 : 1800);
function splitMidCalls(turns: Turn[], segs: Seg[], who: Who): Turn[] {
  const out: Turn[] = [];
  const at = (x: Seg, a: number) => x.s + (x.e - x.s) * Math.min(1, a / Math.max(1, x.t.length));
  const cut = (x: Seg, a: number) => {
    const k = segs.indexOf(x);
    if (k < 0 || a <= 0 || a >= x.t.length) return;
    const tm = at(x, a);
    segs.splice(k, 1, { ...x, e: tm, t: x.t.slice(0, a).trim() }, { ...x, s: tm, t: x.t.slice(a).trim() });
  };
  // A part named by a call keeps the name only as long as such a turn runs (`fitsCall`), measured once the part ends.
  const fin = (t: Turn, call: string): Turn => (call && t.speaker && !fitsCall(call, wordCount(t.text)) ? { ...t, speaker: null, label: null, chair: false } : t);
  for (const t0 of turns) {
    let t = t0, call = "";
    for (let guard = 0; guard < 30; guard++) {
      if (t.hidden || !t.text || (!t.speaker && t.chair !== false)) break;
      const xs = segs.filter(x => (x.s + x.e) / 2 >= t.start && (x.s + x.e) / 2 < t.end);
      const S = sentencesOf(xs), n = S.length;
      const own = (i: number, j: number) => S.slice(i, j).reduce((a, x) => a + (x.kind === "own" ? x.w : 0), 0);
      let hit = -1, tg: string | null | undefined;
      for (let i = 1; i < n - 1 && hit < 0; i++) {
        if (S[i].kind !== "hand") continue;
        tg = targetOf(S[i].full);
        if (!tg || nameHit(t.label ?? "", tg) || own(0, i) < 40) continue;
        // "John Ekblom, Socialdemokraterna. Stefan Bodin, Centerpartiet." is the chair reading an election list (Habo 23
        // November 2026), not a call: a name and party without a call word, next to another.
        if (!HAND.test(S[i].full) && [S[i - 1], S[i + 1]].some(p => p && (LISTED.test(p.t) || listy(p.t)))) continue;
        let j = i + 1; while (j < n && S[j].kind !== "own") j++;
        // A list of names after the call is a vote or a roll call, not a speech; a sentence that thanks or addresses the chair
        // is not a list ("Ove Bengtsson, Socialdemokraterna, varsågod! Ordet, eller Bertil, tack! Ja, det är …", Laholm).
        if (j < n && own(j, n) >= 40 && !(listy(S[j].t) && !/(?<!\p{L})(?:tack|ordet|ordförande)(?!\p{L})/iu.test(S[j].t))) hit = i;
      }
      if (hit < 0 || !tg) break;
      let c = hit; while (c > 0 && S[c - 1].kind !== "own") c--;
      let o = hit + 1; while (o < n && S[o].kind !== "own") o++;
      const xc = xs[S[c].k], xo = xs[S[o].k], tc = at(xc, S[c].a), to = at(xo, S[o].a);
      cut(xo, S[o].a); cut(xc, S[c].a);
      const text = (i: number, j: number) => S.slice(i, j).map(x => x.t).join(" ");
      const named = who(tg, S[hit].full), next: Turn = { start: to, end: t.end, speaker: named?.speaker ?? null, label: named?.label ?? null, text: text(o, n), ...(named ? {} : { chair: false }) };
      out.push(fin({ ...t, end: tc, text: text(0, c) }, call), { start: tc, end: to, speaker: null, label: null, text: text(c, o), chair: true });
      t = next; call = S[hit].full;
    }
    out.push(fin(t, call));
  }
  return out;
}
function chairEdges(turns: Turn[], segs: Seg[], who: Who = () => null): Turn[] {
  type Out = Turn & { moved?: true; own?: true };
  const out: Out[] = [];
  const segsOf = (t: Turn) => segs.filter(x => (x.s + x.e) / 2 >= t.start && (x.s + x.e) / 2 < t.end);
  // The next turn's speaker is named in the call: a word starting with the first four letters of their first or last
  // name (Whisper writes "Kenth" as "Kent", "Ötstam" for "Löthstam").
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
    // A long turn without a name that opens like a speech is a member's statement, with the same edges (the runner's
    // check of 3 December: "… Tack. Tack, Janne. Då går ordet till Anna Sundberg …" ended such a turn, Gävle 2026-06-15).
    const xs = !t.hidden && t.text && (t.speaker || (t.chair !== true && wordCount(t.text) >= 60 && SPEECH_OPEN.test(t.text.trim()))) ? segsOf(t) : [];
    if (!t.speaker && !t.hidden && t.text && wordCount(t.text) >= 60 && mostlyChair(segsOf(t))) { out.push({ ...t, moved: true }); return; }
    if (!xs.length) {
      if (take) emitTake(t, take);
      // Unnamed and short: the chair's when it holds only procedure, or when it opens with a stop or the chair's words and holds
      // nothing a member says ("Ja, då var talarlistan tom. Då vill vi passa på att tacka för en bra redovisning. … Då har vi
      // punkten 2. Varsågod Matilda.", Laholm 31 March 2026).
      const U = !t.speaker && !t.hidden && t.text && t.chair !== false && wordCount(t.text) < 60 ? sentencesOf(segsOf(t)) : [];
      // A member's words after the last call in it are the member's ("… Andreas Eliasson. För ordet ordförande, jag vill börja med
      // att yrka bifall till förslaget.", Vilhelmina 30 November 2026, 4:50:14).
      let h = -1, o = -1, named: ReturnType<Who> = null;
      for (let i = U.length - 2; i >= 0; i--) {
        const bare = U[i].kind === "own" && U[i].w <= 4 && NAMES_ONLY.test(U[i].t) && !(i > 0 && NAMES_ONLY.test(U[i - 1].t)) && !!who(U[i].t);
        if (U[i].kind !== "hand" && !bare) continue;
        const j = SPEECH_OPEN.test(U[i + 1].t) ? i + 1 : U.findIndex((x, k) => k > i && x.kind === "own");
        if (j > i) {
          const tg = bare ? U[i].t : targetOf(U[i].full), nm = tg ? who(tg, U[i].full) : null;
          let e = U.length; while (nm && e - 1 > j && U[e - 1].w <= 16 && calledByName(nm.label, U[e - 1].full)) e--;
          const rest = U.slice(j, e).map(x => x.t).join(" "), quiet = U.slice(j, e).every(x => x.kind === "own" || x.kind === "filler");
          if (quiet && (MEMBER_SAYS.test(rest) || SPEECH_OPEN.test(U[j].t) || (nm && U.slice(j, e).reduce((a, x) => a + x.w, 0) >= 6))) { h = i; o = j; named = nm; }
        }
        break;
      }
      if (h >= 0) {
        const xsU = segsOf(t), atU = (i: number) => { const x = xsU[U[i].k]; return Math.min(t.end, Math.max(t.start, x.s + (x.e - x.s) * U[i].a / Math.max(1, x.t.length))); };
        let e = U.length;
        while (named && e - 1 > o && U[e - 1].w <= 16 && calledByName(named.label, U[e - 1].full)) e--;
        const { chair: _c, ...base } = t, mid = atU(o), end = e < U.length ? atU(e) : t.end;
        out.push({ ...base, end: mid, text: U.slice(0, o).map(y => y.t).join(" "), moved: true });
        out.push({ ...base, start: mid, end, text: U.slice(o, e).map(y => y.t).join(" "), speaker: named?.speaker ?? null, label: named?.label ?? null, own: true });
        if (e < U.length) out.push({ ...base, start: end, text: U.slice(e).map(y => y.t).join(" "), moved: true });
        return;
      }
      const chairs = U.length > 0 && U.some(procedural) && (!U.some(x => x.kind === "own") || ((U[0].kind === "stop" || U[0].kind === "chair") && !U.some(x => SPEECH_OPEN.test(x.t) || MEMBER_SAYS.test(x.t))));
      out.push(chairs ? { ...t, moved: true } : t);
      return;
    }
    const S = splitLabel(sentencesOf(xs), t.label ?? ""), n = S.length;
    for (const x of S) if (x.kind === "filler" && /^\p{L}+\P{Lu}*\p{Lu}/u.test(x.t) && namedIn(t, x.t.replace(/^\p{L}+/u, "").replace(/\b(?:ordförande|ordföranden|presidiet|ledamöter|åhörare)\b/giu, ""))) x.kind = "chair";
    // The chair thanks the speaker by name at the end ("Tack för det, Anna Olofsdotter, Moderaterna."; "Tackar, Peter."): no
    // one thanks themself, so a short thanks naming this speaker in the turn's last 30 words is the chair's. After a call it
    // is the next speaker's ("Varsågod Erik." "Tack Elisabeth för din fråga." at the end of Elisabeth's turn).
    // A bare party name ending the member's words is the chair calling or thanking ("… i valberedningen. Tack!
    // Centerpartiet."; "Tack! Vänsterpartiet. Då går ordet över till …").
    { let k = n - 1; while (k > 0 && S[k].kind !== "own") k--; if (k > 0 && /^\p{Lu}\p{Ll}+(?:erna|partiet)[.!]?$/u.test(S[k].t)) S[k].kind = "chair"; }
    const afterCall = (i: number) => { for (let j = i - 1; j >= 0 && S[j].kind !== "own"; j--) if (S[j].kind === "hand") return true; return false; };
    // The chair thanks this speaker by name ("Tack för det Roger Jönsson, Socialdemokraterna. Då välkomnar vi …", "Tack Kent.";
    // design review pass 6, B7, 61 turns): no one thanks themself by name, so within the last 150 words, after the member's
    // words and not right after a call, the thanks and what follows are the chair's, up to a call.
    for (let i = n - 1, w = 0; i > 0 && (w += S[i].w) <= 150; i--) if (S[i].kind !== "hand" && thanksOwn(t.label ?? "", S[i].full) && !afterCall(i) && S.slice(0, i).some(x => x.kind === "own")) S[i].kind = "stop";
    for (let i = n - 1, w = 0; i >= 0 && (w += S[i].w) <= 30; i--) if (S[i].kind === "own" && S[i].w <= 14 && /^Tack(?:ar)?\b/u.test(S[i].t) && namedIn(t, S[i].t.replace(/^\p{L}+/u, "").replace(/\b(?:ordförande|ordföranden|presidiet|ledamöter|åhörare)\b/giu, "")) && !afterCall(i)) S[i].kind = "chair";
    // The chair names this speaker after their last words ("Då tackar vi Bo Johansson för det.", "Replik på Roger Jönsson.",
    // "Så häng kvar lite grann Christofer."; the cold user's re-check of 2ca0a7c): no one names themself at the end.
    const inList = (i: number) => [S[i - 1], S[i - 2]].some(p => p && p.kind === "own" && LISTED.test(p.t) && !nameHit(t.label ?? "", p.t));
    for (let i = n - 1, w = 0; i >= 0 && (w += S[i].w) <= 30; i--) if (S[i].kind === "own" && S[i].w <= 16 && calledByName(t.label ?? "", S[i].full) && !afterCall(i) && !inList(i)) S[i].kind = "chair";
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
    let mA = 0, opened = false;
    for (let i = 0, w = 0; i < lo; i++) {
      if (w + S[i].w > 60) break;
      if (i >= mA && SPEECH_OPEN.test(S[i].t)) opened = true;
      if (S[i].kind === "hand") { const tg = targetOf(S[i].full); if (tg ? namedIn(t, tg) : tg === null && w <= 25) mA = i + 1; }
      // The chair calls this speaker by name without a call word ("Agneta Hägglund.", "Då välkomnar vi Julia Nilsson,
      // Socialdemokraterna."): a short sentence naming them before their first words.
      if (mA <= i && !opened && i <= fo && w <= 25 && S[i].w <= 12 && calledByName(t.label ?? "", S[i].full)) mA = i + 1;
      w += S[i].w;
    }
    if (!mA && fo > 0 && S.slice(0, fo).some(procedural)) { mA = fo; while (mA > 0 && S[mA - 1].kind === "filler") mA--; }
    // Tail: a decision, or the last call with words after it, within the last 150 words.
    let st = -1, h1 = -1;
    // After a break or a decision the chair's words before it count too ("Kan vi anse att den här debatten är avslutad? … Jag
    // finner att kommunstyrelsens förslag har vunnit bifall … Så föreslår jag att vi ajournerar i 15 minuter", then a film in
    // the break; Ludvika 5 October 2026).
    for (let lim = n; ;) {
      let f = -1;
      for (let i = mA + 1; i < lim; i++) if (S[i].kind === "stop" && W(i, lim) <= 150 && S.slice(mA, i).some(s => s.kind === "own")) { f = i; break; }
      if (f < 0) break;
      st = f;
      if (!STRONG_STOP.test(S[f].full)) break;
      lim = f;
    }
    {
      const lastHand = S.findLastIndex(x => x.kind === "hand"), upto = lastHand > mA ? lastHand : n;
      const g = S.findIndex((x, i) => i > mA && i < upto && x.kind === "stop" && CLOSING.test(x.full) && S.slice(mA, i).some(y => y.kind === "own"));
      if (g > 0 && (st < 0 || g < st) && !S.slice(g + 1, upto).some(x => x.kind === "own" && (SPEECH_OPEN.test(x.t) || MEMBER_SAYS.test(x.full)))) st = g;
      for (let lim = st; lim > 0 && STRONG_STOP.test(S[lim].full) || (lim > 0 && CLOSING.test(S[lim].full)); ) {
        let f2 = -1;
        for (let i = mA + 1; i < lim; i++) if (S[i].kind === "stop" && W(i, lim) <= 150 && S.slice(mA, i).some(x => x.kind === "own")) { f2 = i; break; }
        if (f2 < 0) break;
        st = lim = f2;
      }
    }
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
    // A stop between the last call and the words after it ("Håkan Thorén Damm, Kristdemokraterna. … vi ajournerar oss redan nu
    // för fika.", Ystad 19 November 2026): the call named this speaker as they finished, and what follows is the chair's.
    if (carryFrom >= 0 && h1 >= 0 && S.slice(h1 + 1, carryFrom).some(x => x.kind === "stop")) carryFrom = -1;
    // DEBUG_TURN=<seconds> prints how this function reads the turn holding that moment.
    if (process.env.DEBUG_TURN && t.start - 2 <= Number(process.env.DEBUG_TURN) && Number(process.env.DEBUG_TURN) < t.end) console.error(JSON.stringify({ start: t.start, label: t.label, mA, st, h1, c, mB, carryFrom, S: S.map((s, i) => `${i} ${s.kind} ${s.w} ${s.t.slice(0, 90)}`) }, null, 1));
    const nx = turns[idx + 1];
    const tgS = carryFrom >= 0 ? S.slice(mB, carryFrom).filter(x => targetOf(x.full) !== undefined).at(-1) : undefined;
    const tg = tgS ? targetOf(tgS.full) : undefined;
    const nextOk = !!nx?.speaker && nx.speaker !== t.speaker && !nx.hidden && Math.abs(nx.start - t.end) < 2;
    if (carryFrom >= 0 && tg && namedIn(t, tg) && !(nextOk && namedIn(nx, tg))) self = true;
    const toNext = carryFrom >= 0 && !self && nextOk && (tg ? namedIn(nx, tg) : tg === null && OPENING.test(S[carryFrom]?.t ?? ""));
    const cut = mA > 0 || mB < n;
    const startM = mA > 0 ? at(mA) : t.start, endM = mB < n ? at(mB) : t.end;
    let mine = cut ? text(mA, mB) : t.text, mineStart = startM;
    if (take && (mA > 0 || take.rest)) emitTake(t, take);
    else if (take) { mine = `${take.text} ${mine}`; mineStart = take.start; }
    if (mA > 0) out.push({ start: t.start, end: startM, speaker: null, label: null, text: text(0, mA), moved: true });
    out.push({ ...t, start: mineStart, end: endM, text: mine, ...(!t.speaker && cut ? { own: true } : {}) });
    if (mB < n) {
      // The words after a late call are never the chair's (design review pass 5, B8): the next speaker's or this speaker's
      // when the call names them, else the one speaker of the meeting it names, else no one's ("Talare utan namn").
      const inRollCall = h1 > 0 && !HAND.test(S[h1].full) && [S[h1 - 1], S[h1 - 2]].some(p => p && (listy(p.t) || LISTED.test(p.t)));
      const after = carryFrom >= 0 && carryFrom < n && (toNext || self || (!listy(S[carryFrom].t) && !inRollCall)), split = (toNext || self) && after, chairEnd = after ? at(carryFrom) : t.end;
      // Without a call: a speech that opens after the chair's words, with 40 words or more, is a member's, without a name.
      const ownW = (i: number, j: number) => S.slice(i, j).reduce((a, x) => a + (x.kind === "own" ? x.w : 0), 0);
      const sp = after ? -1 : S.findIndex((x, i) => i > mB && x.kind === "own" && SPEECH_OPEN.test(x.t) && ownW(i, n) >= 40);
      if (sp > 0) {
        let k = -1;
        for (let i = sp + 1; i < n; i++) if ((S[i].kind === "stop" || S[i].kind === "hand") && ownW(sp, i) > 0) { k = i; break; }
        if (k > 0) { while (k > sp && S[k - 1].kind !== "own") k--; while (k < n && S[k].kind === "filler") k++; }
        const e = k > sp && k < n ? k : n;
        // Named by the chair's call right before it, if any.
        let hp = sp - 1; while (hp > mB && S[hp].kind === "filler") hp--;
        const htg = S[hp].kind === "hand" ? targetOf(S[hp].full) : undefined;
        const hn = htg && fitsCall(S[hp].full, ownW(sp, e)) ? who(htg, S[hp].full) : null;
        out.push({ start: endM, end: at(sp), speaker: null, label: null, text: text(mB, sp), moved: true });
        out.push({ start: at(sp), end: e < n ? at(e) : t.end, speaker: hn?.speaker ?? null, label: hn?.label ?? null, text: text(sp, e), own: true });
        if (e < n) out.push({ start: at(e), end: t.end, speaker: null, label: null, text: text(e, n), moved: true });
      } else out.push({ start: endM, end: chairEnd, speaker: null, label: null, text: text(mB, after ? carryFrom : n), moved: true });
      if (after && !split) {
        // The words run to the chair's next stop or call, or to its thanks to the one called ("Ordet för svar går till Margareta,
        // varsågod. … Tack så mycket Margareta.", Östersund 16 November 2026).
        const nm0 = tg ? who(tg, tgS?.full) : null;
        const ends = (i: number) => S[i].kind === "stop" || S[i].kind === "hand" || (!!nm0 && thanksOwn(nm0.label, S[i].full));
        let k = -1;
        for (let i = carryFrom + 1; i < n; i++) if (ends(i) && S.slice(carryFrom, i).some(s => s.kind === "own")) { k = i; break; }
        if (k > 0) { while (k > carryFrom && S[k - 1].kind !== "own") k--; while (k < n && S[k].kind === "filler" && !ends(k)) k++; }
        const stop = k > 0 && k < n ? k : n, named = nm0 && fitsCall(tgS?.full ?? "", W(carryFrom, stop)) ? nm0 : null;
        out.push({ start: chairEnd, end: stop < n ? at(stop) : t.end, speaker: named?.speaker ?? null, label: named?.label ?? null, text: text(carryFrom, stop), own: true });
        if (stop < n) out.push({ start: at(stop), end: t.end, speaker: null, label: null, text: text(stop, n), moved: true });
      }
      if (split && self) out.push({ ...t, start: chairEnd, end: t.end, text: text(carryFrom, n), own: true });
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
  // A part that opens like a speech ("Tack fru ordförande …") or holds words after a call is not the chair's.
  const chairish = (t: Out) => !t.speaker && !t.hidden && !t.own && t.chair !== false && (t.moved || t.chair === true || (wordCount(t.text) < 60 && !OPENING.test(t.text)));
  const merged: Out[] = [];
  for (const t of out) {
    const prev = merged[merged.length - 1];
    if (prev?.own && prev.speaker && prev.speaker === t.speaker && !t.hidden && Math.abs(prev.end - t.start) < 0.5) {
      merged[merged.length - 1] = { ...t, start: prev.start, text: `${prev.text} ${t.text}` }; continue;
    }
    if (prev && (prev.moved || t.moved) && chairish(prev) && chairish(t) && Math.abs(prev.end - t.start) < 0.5) {
      prev.end = t.end; prev.text = [prev.text, t.text].filter(Boolean).join(" "); prev.moved = true; continue;
    }
    merged.push({ ...t });
  }
  // Words after a call stay a member's, also when short and without a name (design review pass 5, B8).
  return merged.map(({ moved, own, ...t }) => (moved ? { ...t, chair: true } : own && !t.speaker ? { ...t, chair: false } : t));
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
  // Chapters that start late or stop early leave part of a meeting without items. Arboga 30 May 2024: the first chapter
  // is item 4, so the tertial report's debate fell under the opening and became "Interpellationer". Hudiksvall 30 March
  // 2026: the chapter clock runs 22 minutes ahead and the platform keeps no chapter past the video's end, so item 19
  // held the rest of the meeting. There the items the chair names are added, and past the chapters' end (coverEnd) the
  // speakers come from the chair's calls, as in a recording without a speaker system.
  const coverEnd = (cal.info.titleOffset ?? 0) > 120 ? dur - cal.info.titleOffset! : Infinity;
  if (agendaFrom === "chapters") {
    const numOf = (raw: string) => Number(itemNumber(raw).n) || null;
    const first = agenda[0], last = agenda[agenda.length - 1], firstN = numOf(first.raw), lastN = numOf(last.raw) ?? 0;
    const heard = inferAgenda(segs);
    const before = firstN && firstN > 1 ? heard.filter(h => h.start < first.start - 30 && (numOf(h.raw) ?? 0) < firstN) : [];
    const after = heard.filter(h => h.start > Math.max(coverEnd, last.start + 60) && (numOf(h.raw) ?? Infinity) > lastN);
    agenda.unshift(...before); agenda.push(...after);
  }
  // A chapter for the opening's procedure that starts after the chair announced it moves to the announcement (Kalix 27
  // April 2026: "Precis, då är det upprop" at 0:25, the chapter at 0:38:38, so the roll call and a dispute about a seat
  // fell under the information item before it). Only within 20 minutes, and never past the item before it.
  if (agendaFrom === "chapters") {
    const ANNOUNCE = "(?:^|[.!?,]\\s+)(?:(?:ja|och|så|precis|okej|bra)[,.!]?\\s+)*(?:(?:då|nu)\\s+(?:är det|blir det|har vi|går vi (?:in på|vidare till|över till|till)|tar vi|kommer vi till|börjar vi med)|vi börjar (?:nu |då )?med|dags för)\\s+(?:ett\\s+|en\\s+|punkten\\s+)?";
    const KINDS = [
      { title: /^upprop/iu, said: "upprop(?:et)?" },
      { title: /^(?:val av (?:två )?)?justera?(?:re|ing)/iu, said: "(?:val av (?:två )?)?justerare|justering(?:en)?" },
      { title: /dagordning|föredragningslist/iu, said: "(?:fastställande av |godkännande av )?(?:dagordning(?:en)?|föredragningslista(?:n)?)" },
    ];
    for (let i = 1; i < agenda.length; i++) {
      const a = agenda[i], k = KINDS.find(x => x.title.test(a.raw.replace(/^\s*[\d.:)§ ]+/u, "")));
      if (!k) continue;
      const lo = Math.max(agenda[i - 1].start + 30, a.start - 1200), re = new RegExp(ANNOUNCE + "(?:" + k.said + ")\\b", "iu");
      const said = segs.find(x => x.s >= lo && x.s < a.start - 10 && re.test(x.t));
      if (said) { console.log(`  ${id}: "${a.raw}" moves to the chair's announcement at ${Math.round(said.s)} s (chapter ${Math.round(a.start)} s)`); a.start = said.s; }
    }
  }
  for (const f of AGENDA_FIXES.filter(f => f.meeting === id)) {
    if (agendaFrom !== "inferred") throw new Error(`${id}: data/agenda-fixes.json: the agenda is not read from the chair's words`);
    if (f.at === undefined) {
      // A fix with "from" replaces a title the recogniser garbled ("Avsäg samt Finlandsval"); without it, the item is untitled.
      const raw = (t: string) => f.n ? `${f.n}. ${t}` : t, was = raw(f.from ?? `Punkt ${f.n}`);
      const a = agenda.find(x => x.raw === was);
      if (!a) throw new Error(`${id}: data/agenda-fixes.json: no item "${was}" (the reader may title it differently now)`);
      a.raw = raw(f.title);
    } else {
      if (agenda.some(x => Math.abs(x.start - f.at!) < 20)) throw new Error(`${id}: data/agenda-fixes.json: an item already starts near ${f.at} s`);
      agenda.push({ start: f.at, raw: f.n ? `${f.n}. ${f.title}` : f.title });
      agenda.sort((a, b) => a.start - b.start);
    }
  }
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
  // Past the chapters' end every call starts a turn: named when it names a member, without a name otherwise ("Gunnar
  // Karlstedt, Kristdemokraterna." is not on Hudiksvall's member list, and his words ran on under Ulrica Högbergh's name).
  const tailStarts: number[] = [];
  if (speakersFrom === "chapters" && coverEnd < dur) {
    for (const c of findCalls(segs, people)) {
      const next = segs[c.at + 1];
      if (!next || segs[c.at].s < coverEnd) continue;
      chairStarts.push(segs[c.chairFrom].s);
      if (!c.member || next.s - segs[c.at].e > 45) { chairStarts.push(next.s); continue; }
      if (!spk.some(x => Math.abs(x.start - next.s) < 2)) spk.push({ start: next.s, sp: memberSpeaker(c.member) });
    }
    // Calls the call finder does not place ("Varsågod Ulrika.", "Ordet till Kenth Sjöberg"): named when the meeting has one
    // speaker of that name, otherwise the words after them are no one's.
    const knownSp = [...new Map(spk.filter(x => x.sp.matched).map(x => [x.sp.key, x.sp])).values()];
    for (let k = 0; k + 1 < segs.length; k++) {
      if (segs[k].s < coverEnd || !TAIL_CALL.test(segs[k].t)) continue;
      const next = segs[k + 1], tg = targetOf(segs[k].t), hits = tg ? knownSp.filter(sp => nameHit(sp.label ?? sp.name, tg)) : [];
      chairStarts.push(segs[k].s);
      if (spk.some(x => Math.abs(x.start - next.s) < 2)) continue;
      if (hits.length === 1) spk.push({ start: next.s, sp: hits[0] }); else { chairStarts.push(next.s); tailStarts.push(next.s); }
    }
    spk.sort((a, b) => a.start - b.start);
  }

  let chairTakeoverCount = 0;
  if (process.env.NO_CHAIR_SPLIT !== "1") {
    // An unnamed turn after a call past the chapters' end is a speech too: the chair's decision can take it over.
    const extra = chairTakeovers(segs, [...spk.map(x => x.start), ...tailStarts], [...chairStarts.filter(c => !tailStarts.includes(c)), ...agenda.map(a => a.start)]);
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
  // Whom a call names (the cold user's re-check of 39bcd87 and design review pass 6): the speaker of the meeting, else the
  // member of the kommun, an ersättare too (Pernilla Persson's first speech, Gävle 23 November 2026), whose name fits the
  // call best (`nameFit`); a full name before a near one, a lone first name only among the meeting's speakers. Two that fit
  // as well name no one, and a party said with the name must be theirs (two Ove Bengtsson in Laholm, C and S).
  const known = new Map<string, string>();
  for (const item of kept) for (const t of item.turns) if (t.speaker && t.label && !t.hidden) known.set(t.speaker, t.label.replace(/\s+-\s+Replik$/i, ""));
  // A party as said, against a member's abbreviation, else their party's name ("Arbetarepartiet-Socialdemokraterna").
  const ABBR: [RegExp, string][] = [[/^socialdem/, "S"], [/^moderat/, "M"], [/^sverigedem/, "SD"], [/^center/, "C"], [/^v[ae]nster/, "V"], [/^kristdem/, "KD"], [/^liberal/, "L"], [/^miljop/, "MP"]];
  const sameParty = (said: string, abbr?: string, partyName?: string) => {
    const p = fold(said), ab = ABBR.find(([re]) => re.test(p))?.[1];
    return ab && abbr ? ab === abbr : !partyName || fold(partyName).replace(/ /g, "").includes(p.slice(0, 6));
  };
  const NOT_NAME = /(?:erna|partiet)$|^(?:Först|Sist|Då|Och|Tack|Tackar|Nu|Sen|Sedan|Därefter|Varsågod|Varsågoda|Ja|Nej|Okej|Ordet|Vi|Jag|Där|Här|Så|Fru|Herr|Ordförande|Genmäle|Slutreplik|Replik|Repliken|Välkommen|Kommunalrådet|Oppositionsrådet|Interpellanten|Motionären|Ledamoten|Ersättaren)$/u;
  // First names of people the chair called by full name who are neither the meeting's speakers nor the kommun's members, the
  // name said the same way at least twice in the meeting (a one-off is Whisper's garble: "David Fran" for David Sandrén).
  const strangers = new Set<string>(), said = segs.map(x => x.t).join(" ");
  for (const x of segs) for (const m of x.t.matchAll(/[^.!?…]+[.!?…]*/g)) {
    const tg = targetOf(m[0].trim()), ws = (tg?.match(/\p{Lu}\p{Ll}+/gu) ?? []).filter(w => !NOT_NAME.test(w));
    if (ws.length < 2 || said.split(`${ws[0]} ${ws[1]}`).length < 3) continue;
    if (![...known.values()].some(l => nameFit(ws, l) >= 2) && !people.some(p => nameFit(ws, p.name) >= 2)) strangers.add(fold(ws[0]));
  }
  const who: Who = (name, said = "") => {
    const ws = (name.match(/\p{Lu}\p{Ll}+/gu) ?? []).filter(w => !NOT_NAME.test(w)), i = said.indexOf(name);
    const party = i >= 0 ? said.slice(i + name.length, i + name.length + 30).match(/(?:\p{Lu}\p{Ll}+|(?:socialdem|moderat|sverigedem|center|vänster|kristdem|liberal|miljö)\p{Ll}*)(?:erna|partiet)(?!\p{L})/u)?.[0] : undefined;
    const ok = (abbr?: string, partyName?: string) => !party || sameParty(party, abbr, partyName);
    const ks = [...known].map(([sp, label]) => ({ sp, label, f: ok(speakers[sp]?.party, speakers[sp]?.partyName) ? nameFit(ws, label) : 0 }));
    const rs = people.map(m => ({ m, f: ok(m.party, m.partyName) ? nameFit(ws, m.name) : 0 }));
    for (const lvl of [3, 2]) {
      const k = ks.filter(x => x.f === lvl);
      if (k.length === 1) return { speaker: k[0].sp, label: k[0].label };
      if (k.length > 1) return null;
      const r = rs.filter(x => x.f === lvl);
      if (r.length > 1) return null;
      if (r.length === 1) {
        const sp = memberSpeaker(r[0].m);
        speakers[sp.key] ??= { ...sp, seconds: 0, turns: 0 };
        known.set(sp.key, sp.label);
        return { speaker: sp.key, label: sp.label };
      }
    }
    const k1 = ks.filter(x => x.f === 1);
    if (ws.length === 1 && strangers.has(fold(ws[0]))) return null;
    return k1.length === 1 ? { speaker: k1[0].sp, label: k1[0].label } : null;
  };
  for (const item of kept) item.turns = chairEdges(splitMidCalls(item.turns, segs, who), segs, who);
  // The roll call is the chair's, with the members answering and any dispute about a seat: no one's speech (Kalix 27 April
  // 2026, 14 minutes shown as one "Talare utan namn").
  for (const item of kept) if (/^upprop\b/iu.test(item.title)) for (const t of item.turns) if (!t.speaker && !t.hidden && t.chair !== false) t.chair = true;
  applyCuts(id, kept);
  for (const item of kept) {
    const T = item.turns;
    for (let i = T.length - 2; i >= 1; i--) {
      const u = T[i], nx = T[i + 1], pv = T[i - 1];
      if (u.speaker || u.chair === true || u.hidden || !u.text || wordCount(u.text) >= 80 || !nx.speaker || !nx.label || nx.hidden || Math.abs(nx.start - u.end) > 1) continue;
      if (!pv.chair || pv.speaker || Math.abs(u.start - pv.end) > 1) continue;
      let j = i - 1; while (j > 0 && T[j - 1].chair && !T[j - 1].speaker && Math.abs(T[j].start - T[j - 1].end) <= 1) j--;
      const calls = T.slice(j, i).flatMap(c => c.text.match(/[^.!?…]+[.!?…]*/g) ?? []).map(x => targetOf(x.trim())).filter((x): x is string => !!x);
      const last = calls.at(-1);
      if (!last || nameFit((last.match(/\p{Lu}\p{Ll}+/gu) ?? []).slice(0, 2), nx.label) < 1) continue;
      T.splice(i, 2, { ...nx, start: u.start, text: `${u.text} ${nx.text}` });
    }
  }
  // The speaker system can name the chair's microphone ("Elin Sjölander Landerdahl, ordförande (M)", Västervik 16 June
  // 2026): what is said into it is the chair's procedure, not the member's speech (cold user's should 20, 3 Dec). Only a
  // label naming the meeting's chair counts, not "kommunstyrelsens ordförande", held by a speaker whose turns are mostly short.
  for (const [key, sp] of Object.entries(speakers)) {
    if (!/,\s*(?:[123]:e\s+|förste\s+|andre\s+)?(?:vice\s+)?ordförande\s*(?:\(|$)/iu.test(sp.label ?? "")) continue;
    const mine = kept.flatMap(i => i.turns).filter(t => t.speaker === key);
    if (mine.length < 10 || mine.filter(t => t.end - t.start < 30).length < mine.length / 2) continue;
    for (const item of kept) item.turns = item.turns.map(t => (t.speaker === key ? { ...t, speaker: null, label: null, chair: true } : t));
  }
  // A speaker whose every turn went to the chair or to no name is not one of the meeting's speakers ("N talare").
  const used = new Set(kept.flatMap(i => i.turns.map(t => t.speaker)));
  for (const key of Object.keys(speakers)) if (!used.has(key)) delete speakers[key];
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
    // speaker "" is a turn without a name (a vote read out under no one, Hudiksvall 23 February 2026 § 11).
    const whose = (t: Turn) => (c.speaker ? !!t.label?.startsWith(c.speaker) : !t.speaker && !t.label && !t.hidden);
    for (const item of items) { const k = item.turns.findIndex(t => whose(t) && Math.abs(t.start - c.at) <= 2); if (k >= 0) { hit = { item, k }; break; } }
    // CUTS_REPORT=1 (while revising the rules): list every entry that no longer matches, then go on.
    const stale = (why: string) => { if (process.env.CUTS_REPORT !== "1") throw new Error(why); console.log("STALE " + why); };
    if (!hit) { stale(`${id}: data/chair-cuts.json: no turn by ${c.speaker} at ${c.at}`); continue; }
    const t = hit.item.turns[hit.k];
    const marks = (c.split ?? []).map(([m, as]) => ({ i: t.text.indexOf(m), as }));
    if (marks.some(x => x.i <= 0)) { stale(`${id}: data/chair-cuts.json: a split's text is not in ${c.speaker}'s turn at ${c.at}`); continue; }
    const time = (i: number) => t.start + (t.end - t.start) * i / t.text.length;
    const bounds = [{ i: 0, as: c.first ?? "speaker" }, ...marks.sort((a, b) => a.i - b.i)];
    const pieces: Turn[] = bounds.map((b, j) => {
      const e = j + 1 < bounds.length ? bounds[j + 1].i : t.text.length;
      const piece: Turn = { ...t, start: time(b.i), end: time(e), text: t.text.slice(b.i, e).trim() };
      if (b.as === "speaker") return piece;
      const { chair: _c, ...rest } = piece;
      return b.as === "chair" ? { ...rest, speaker: null, label: null, chair: true } : { ...rest, speaker: null, label: null };
    });
    // A part dropped between two of the same kind joins them: one turn, without the recogniser's junk.
    const parts: Turn[] = [], kinds: string[] = [];
    let gap = false;
    pieces.forEach((p, j) => {
      const as = bounds[j].as, k = parts.length - 1;
      if (as === "drop") { gap = true; return; }
      if (!p.text) return;
      if (gap && k >= 0 && kinds[k] === as) parts[k] = { ...parts[k], end: p.end, text: parts[k].text + " " + p.text };
      else { parts.push(p); kinds.push(as); }
      gap = false;
    });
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
