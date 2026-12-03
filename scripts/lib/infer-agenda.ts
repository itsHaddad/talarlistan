// Agenda items from the transcript, for recordings without agenda chapters. The chair moves on with
// "Då går vi in på punkt 4, vilket är val av kommunstyrelse ...", "Då är vi på ärende nummer 9, vilket
// är fastställande av skattesats", "Vidare till nästa ärende som är VA-taxans anläggningsavgift", "Då är
// vi på punkten Redovisning av partistöd", or "Då går vi vidare till" / "Ärende som heter Samverkansavtal".
// A number is shown only when the chair says it (a guessed § number would be a factual error). Explicit
// numbers must rise. The title comes from "som är / vilket är / som heter", or from the next sentence
// when it reads like an agenda heading.
export type Seg = { s: number; e: number; t: string };

const WORDS: Record<string, number> = { ett: 1, en: 1, etta: 1, två: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, åtta: 8, nio: 9, tio: 10, elva: 11, tolv: 12, tretton: 13, fjorton: 14, femton: 15, sexton: 16, sjutton: 17, arton: 18, nitton: 19, tjugo: 20 };
const NUM = String.raw`(\d{1,2}|ett|en|två|tre|fyra|fem|sex|sju|åtta|nio|tio|elva|tolv|tretton|fjorton|femton|sexton|sjutton|arton|nitton|tjugo)`;
// A move phrase right before the item word, or the item word opening the sentence ("Då är vi inne på ärende 12",
// "Då går vi på ärende 15", Gävle 15 June 2026).
const MOVE_BEFORE = String.raw`(?:(?:går|gå|tar|kommer|övergår)\s+(?:vi\s+)?(?:då\s+|nu\s+|därmed\s+|vidare\s+och\s+)*(?:in\s+på|vidare\s+(?:till|med)|över\s+till|till|upp|på)|(?:är|befinner)\s+vi\s+(?:nu\s+|då\s+|inne\s+|framme\s+)*(?:på|vid)|vidare\s+till|(?:då|nu)\s+har\s+vi\s+(?:då\s+|nu\s+)?|^(?:och\s+)?(?:då\s+|nu\s+)?)\s*`;
// The number ends where its word does ("punkten två.": \b fails after "å" without the u flag).
const NUM_END = String.raw`(?![A-Za-zÅÄÖåäöÉé0-9])`;
const NUMBERED = new RegExp(MOVE_BEFORE + String.raw`(?:dagordningens\s+)?(?:punkt(?:en)?|ärende|paragraf)\s+(?:nummer\s+)?${NUM}${NUM_END}(.*)`, "i");
// The item's number opening the chair's sentence, with its title after a colon, a full stop or "är": "Beslutsärende 1 är
// delårsrapport …", "Beslutsärende 7: Samverkansavtal …" (Nyköping 10 November 2026; Whisper also writes "Slutärende 6.").
const HEAD_NUM = new RegExp(String.raw`(?:^|[.!?]\s+)(?:och\s+|ja,?\s+)?(?:(?:då|nu|vidare)\s+(?:så\s+)?)?(?:har\s+vi\s+(?:(?:nu|då)\s+)?(?:kommit\s+till\s+)?)?(?:\p{L}*ärende|punkt)\s+(?:nummer\s+)?${NUM}${NUM_END}\s*(?:[.:,]|\s+är\b|\s+som\s+är\b|\s+gäller\b|\s+(?=\p{Ll}{4,}))(.*)`, "iu");
const NEXT = new RegExp(MOVE_BEFORE + String.raw`(?:nästa\s+(?:ärende|punkt)|punkten|ärendet)\b(.*)`, "i");
// A number later in a "next item" sentence: "nästa ärende, på föredragningslistan, och det är ärende 5",
// "nästa ärende som är nummer 16".
const INNER_NUM = new RegExp(String.raw`(?:(?:punkt(?:en)?|ärende(?:t)?|paragraf)\s+(?:nummer\s+)?|nummer\s+)${NUM}${NUM_END}(.*)`, "i");
const DANGLING = /(?:går\s+vi\s+(?:då\s+|nu\s+)?vidare\s+till|vidare\s+till|går\s+vi\s+(?:då\s+|nu\s+)?in\s+på)\s*$/i;
const ITEM_OPEN = /^(?:ärende(?:t)?|punkt(?:en)?)\s*[,:]?\s*(.*)$/i;
const HEADING = /^(val|fyllnadsval|kompletteringsval|motion|medborgarförslag|interpellation|fråga|frågor|politikers frågor|budget|mål och budget|taxa|taxor|avgift|avsägelse|entledigande|revidering|ändring|antagande|detaljplan|översiktsplan|årsredovisning|delårsrapport|tertial|miljöbokslut|bokslut|uppföljning|ansvarsfrihet|reglemente|policy|riktlinjer|försäljning|köp|förvärv|bildande|investering|information|anmälan|anmälningar|meddelande|delgivning|rapport|svar|godkännande|fastställande|arvode|borgen|lån|uppdrag|plan|program|strategi|redovisning|beslut|förslag|upphävande|samverkansavtal|avtal|ny |nytt |nya )/i;
// The chair moving on to a kind of item without a number: "Då går vi vidare till medborgarförslag som får tillräckligt
// många röster", "Och då går vi in på mandatperiodens sista behandling av motioner" (Hudiksvall 30 March, Gävle 15 June
// 2026), "Och så meddelande om väckta motioner". Only at the start of a segment, where the chair speaks.
const KINDS = String.raw`motion(?:er(?:na)?|en)?|medborgarförslag(?:en)?|interpellation(?:er(?:na)?|en)?|meddelanden?|anmälningar|delgivningar|frågor(?:na)?|frågestund(?:en)?|valärenden(?:a)?|avsägelser(?:na)?|fyllnadsval(?:en)?|informationsärenden(?:a)?`;
const KIND_MOVE = new RegExp(String.raw`(?:^|[.!?]\s+)(?:(?:ja|och|så|okej)[,.!]?\s+)*(?:(?:då|nu)\s+(?:går|är|tar)\s+vi\s+(?:nu\s+|då\s+|inne\s+|vidare\s+|över\s+)*(?:in\s+på|till|på|upp)\s+((?:[A-Za-zÅÄÖåäöÉé-]+\s+){0,4}(?:${KINDS})${NUM_END}.*)|(?:och\s+)?(?:så|sen|sedan)\s+((?:meddelanden?|anmälningar|delgivningar)\s+(?:om|av|till)\s+.*))$`, "i");
// The chair names the item in the next sentence: "Då är vi inne på miljöbokslut och då är det …", "Det är samma sak där,
// årsredovisning ansvarsfrihet för …" (Gävle 15 June 2026).
const LEAD = /^(?:(?:ja|och|så)[,.!]?\s+)*(?:(?:då|nu)\s+)?(?:är\s+vi\s+(?:nu\s+|då\s+)*(?:inne\s+)?på|det\s+är(?:\s+samma\s+sak\s+(?:där|här),?)?|på\s+(?:föredragnings|dag)(?:listan|ordningen)\s+har\s+vi|det\s+gäller|det\s+handlar\s+om)\s+/i;

const ASIDE = /\b(?:dags för|kaffe|fika|paus|ajourn\p{L}*|rast)\b/iu;

function titleFrom(rest: string, again = true): string | null {
  // The chair's lead-in, in any order: "på föredragningslistan, och det är …", "är då …", "och då handlar det om …".
  let r = rest.replace(/^[\s,.:–-]+/, "");
  for (let k = 0; k < 5; k++) r = r.replace(/^(?:på\s+(?:föredragnings|dag)?(?:listan|ordningen)|och|då|nu|som\s+(?:är|heter|gäller)|som\s+sagt|alltså|vilket\s+är|vilken|vilket|det\s+vill\s+säga|gäller|det\s+är|är\s+det|samma\s+sak\s+(?:där|här)|(?:det\s+)?handlar\s+(?:det\s+)?om|är)(?!\p{L})[\s,:]*/iu, "");
  const m = r.match(/^(.+?)(?:[.?!]|$)/);
  // The heading ends where the chair goes on ("avsägelser samt fyllnadsval och jag ger ordet till …", "interpellation och
  // den lyfter vi bort …").
  const t = m?.[1]?.trim().replace(/,?\s+(?:och|men|så)\s+(?:då|det|den|vi|jag|så|här|nu|ni)(?![A-Za-zÅÄÖåäö]).*$/iu, "").replace(/\s+och\s+de\s+(?:publiceras|ska|kommer|har|är)(?!\p{L}).*$/iu, "").replace(/,?\s+(?:jag|vi)\s+(?:lämnar|ger|öppnar|släpper)\s+ordet(?!\p{L}).*$/iu, "").replace(/[,;]+$/, "").replace(/^["”“'»«]+|["”“'»«]+$/g, "").trim();
  // Agenda headings do not start with a verb, "om" or a preposition, do not end in one ("Svar på"), and do
  // not talk about "vi" or "jag". One word is a heading only when it names a kind of item ("Interpellation").
  if (!t || (t.split(/\s+/).length < 2 && !HEADING.test(t)) || /^(och|men|så|då|vi|jag|här|om|ska|skall|kan|har|är|blir|bör|måste|kommer|var|det|den|att|från|till|av|med|för|nummer|på|i|som|finns|återges)(?!\p{L})/iu.test(t)) return null;
  // An aside about the break ("Strax dags för kaffe.") comes before the heading.
  if (ASIDE.test(t)) return again && m ? titleFrom(r.slice(m[0].length), false) : null;
  // A fragment that breaks off ("ärende åtta: val av. Val av ledamöter …") is often restarted in the next sentence.
  if (/(?:^|\s)(på|om|av|till|för|med|och|i|från|att|som)$/i.test(t)) return again && m ? titleFrom(r.slice(m[0].length), false) : null;
  if (/\b(vi|jag|ni|du|man|vår|vårt|våra|min|mitt|mina|oss)\b/i.test(t)) return null;
  // "en interpellation ställd från …" is the item "Interpellation ställd från …".
  const u = HEADING.test(t.replace(/^(?:en|ett)\s+/i, "")) ? t.replace(/^(?:en|ett)\s+/i, "") : t;
  // A heading past the cap stops at a word, marked as cut (the cap at 90 left Gävle 15 June 2026 § 11 ending "och styr").
  const v = u.replace(/\s+/g, " "), w = v.length <= 160 ? v : v.slice(0, 160).replace(/\s+\S*$/u, "") + "…";
  return w.charAt(0).toUpperCase() + w.slice(1);
}

// `announced`: the chair has just said "vilket är:", so the next line is the heading, whatever its first word.
function headingFrom(segs: Seg[], k: number, announced = false): string | null {
  const next = segs[k + 1], after = segs[k + 2];
  if (!next || next.s - segs[k].e > 15) return null;
  let h = next.t.trim();
  const open = h.match(ITEM_OPEN);
  if (open) return titleFrom(open[1]);
  // "Då går vi till ärende åtta," + "vilket är biblioteksplan 2027 till 2030.": the lead-in opens the next line.
  const said = h.match(/^(?:vilket|som)\s+är[\s,:]+/iu);
  if (said) { h = h.slice(said[0].length); announced = true; }
  // "Då går vi in på ärende 4 av 41." "Då är vi inne på miljöbokslut och …": the chair's lead-in in one of the next two.
  for (const x of [next, after]) {
    if (!x || x.s - segs[k].e > 20) break;
    const lead = x.t.trim().match(LEAD);
    if (lead) { const tt = titleFrom(x.t.trim().slice(lead[0].length)); if (tt) return tt; }
  }
  if ((!announced && !HEADING.test(h)) || h.split(/\s+/).length > 22) return null;
  // The chair trails off and says it again ("Delårsrapport, års..." "Första delårsrapport 2026 med årsprognos för …").
  if (/(?:\.\.\.|…)$/.test(h) && after && after.s - next.e <= 10) { const again = titleFrom(after.t.trim()); if (again) return again; }
  if (!/[.?!]$/.test(h) && after && /^[a-zåäö]/.test(after.t.trim()) && after.t.split(/\s+/).length <= 12) h += " " + after.t.trim();
  return titleFrom(h);
}

const bare = (rest: string) => !rest.replace(/[\s.,:;!?–-]/g, "");
// The sentence breaks off ("ärende åtta: val av."; "ärende nummer 3, som är" + "tertialuppföljning för Arboga kommun",
// Arboga 30 May 2024), so the heading follows in the next one.
const brokenOff = (rest: string) => /(?:^|\s)(på|om|av|till|för|med|och|i|från|att|som|(?:som|vilket|det)\s+är)[\s.,:;!?]*$/i.test(rest);

export function inferAgenda(segs: Seg[]): { start: number; raw: string }[] {
  const out: { start: number; raw: string; n: number | null }[] = [];
  let lastN = 0;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k], t = s.t.trim();
    // A second move within 20 s is the same item named again, unless it names a kind of item ("Då är vi inne på punkten
    // interpellation och den lyfter vi bort …" "Och så meddelande om väckta motioner.", seven seconds apart).
    if (out.length && s.s - out.at(-1)!.start < (KIND_MOVE.test(t) ? 5 : 20)) continue;
    let n: number | null = null, title: string | null = null, hit = false;
    const num = t.match(NUMBERED) ?? t.match(HEAD_NUM);
    // "ärende 4 av 41": the count of items is not part of the title.
    if (num) num[2] = num[2].replace(/^\s*(?:av|utav)\s+\d+(?![0-9])/i, "");
    // "Punkt 2: Att resultatet i delårsrapporten …" is a point of a proposal or a report read out, not the agenda.
    if (num && /^\s*[:,.]?\s*att\s/iu.test(num[2])) continue;
    if (num) {
      const v = /^\d+$/.test(num[1]) ? Number(num[1]) : WORDS[num[1].toLowerCase()];
      // The chair often names an item twice ("Vi går till punkt 9." … "punkten 9 och det är val av …"):
      // the second time can give the untitled item its title.
      const prev = out.at(-1);
      if (v && v === lastN && prev?.n === v && /^\d+\. Punkt \d+$/.test(prev.raw)) { const tt = titleFrom(num[2]); if (tt) prev.raw = `${v}. ${tt}`; continue; }
      if (!v || v <= lastN || v > lastN + 15 || v > 80) continue;
      n = v; hit = true;
      title = titleFrom(num[2]) ?? (bare(num[2]) || brokenOff(num[2]) || ASIDE.test(num[2]) ? headingFrom(segs, k, /(?:vilket\s+är|som\s+är\s*:)[\s.,:;!?]*$|^\s*:\s*$/iu.test(num[2])) : null);
      // A short heading the next line goes on with ("vilken detaljplan" + "för del av Södra viken 18, Climate Arena").
      const go = segs[k + 1];
      if (title && title.split(/\s+/).length <= 3 && !/[.?!:]\s*$/.test(num[2]) && go && go.s - s.e <= 2.5 && /^(?:för|av|om|till|i|med|gällande|avseende|angående)\s/u.test(go.t.trim())) {
        const longer = titleFrom(num[2] + " " + go.t.trim()); if (longer && longer.length > title.length) title = longer;
      }
    } else {
      const nx = t.match(NEXT);
      const inner = nx?.[1].match(INNER_NUM);
      if (nx && inner) {
        const v = /^\d+$/.test(inner[1]) ? Number(inner[1]) : WORDS[inner[1].toLowerCase()];
        if (!v || v <= lastN || v > lastN + 15 || v > 80) continue;
        n = v; hit = true;
        title = titleFrom(inner[2]) ?? (bare(inner[2]) || brokenOff(inner[2]) ? headingFrom(segs, k) : null);
      } else if (nx) { hit = true; title = titleFrom(nx[1]) ?? (bare(nx[1]) || brokenOff(nx[1]) ? headingFrom(segs, k) : null); }
      else if (DANGLING.test(t) && segs[k + 1] && ITEM_OPEN.test(segs[k + 1].t.trim())) { hit = true; title = headingFrom(segs, k); }
      else { const km = t.match(KIND_MOVE); if (km) { hit = true; title = titleFrom(km[1] ?? km[2]); } }
      // An unnumbered move needs a title, or it is too likely to be talk about "the next item".
      if (hit && !title && !n) continue;
    }
    if (!hit) continue;
    if (n) lastN = n;
    out.push({ start: s.s, raw: n ? `${n}. ${title ?? `Punkt ${n}`}` : title!, n });
  }
  return out.map(({ start, raw }) => ({ start, raw }));
}
