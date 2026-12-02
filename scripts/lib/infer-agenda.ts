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
// A move phrase right before the item word, or the item word opening the sentence.
const MOVE_BEFORE = String.raw`(?:(?:går|gå|tar|kommer|övergår)\s+(?:vi\s+)?(?:då\s+|nu\s+|därmed\s+|vidare\s+och\s+)*(?:in\s+på|vidare\s+(?:till|med)|över\s+till|till|upp)|(?:är|befinner)\s+vi\s+(?:nu\s+|då\s+)*(?:på|vid)|vidare\s+till|^(?:och\s+)?(?:då\s+|nu\s+)?)\s*`;
const NUMBERED = new RegExp(MOVE_BEFORE + String.raw`(?:dagordningens\s+)?(?:punkt|ärende|paragraf)\s+(?:nummer\s+)?${NUM}\b(.*)`, "i");
const NEXT = new RegExp(MOVE_BEFORE + String.raw`(?:nästa\s+(?:ärende|punkt)|punkten|ärendet)\b(.*)`, "i");
const DANGLING = /(?:går\s+vi\s+(?:då\s+|nu\s+)?vidare\s+till|vidare\s+till|går\s+vi\s+(?:då\s+|nu\s+)?in\s+på)\s*$/i;
const ITEM_OPEN = /^(?:ärende(?:t)?|punkt(?:en)?)\s*[,:]?\s*(.*)$/i;
const HEADING = /^(val|fyllnadsval|kompletteringsval|motion|medborgarförslag|interpellation|fråga|frågor|politikers frågor|budget|mål och budget|taxa|taxor|avgift|avsägelse|entledigande|revidering|ändring|antagande|detaljplan|översiktsplan|årsredovisning|delårsrapport|ansvarsfrihet|reglemente|policy|riktlinjer|försäljning|köp|förvärv|bildande|investering|information|anmälan|anmälningar|rapport|svar|godkännande|fastställande|arvode|borgen|lån|uppdrag|plan|program|strategi|redovisning|beslut|förslag|upphävande|samverkansavtal|avtal|ny |nytt |nya )/i;

function titleFrom(rest: string): string | null {
  const r = rest.replace(/^[\s,.:–-]+/, "").replace(/^på\s+listan\s*,?\s*/i, "");
  const m = r.match(/^(?:som\s+(?:är|heter|gäller)|vilket\s+är|det\s+vill\s+säga|gäller|och\s+det\s+är|det\s+är|:)?\s*(.+?)(?:[.?!]|$)/i);
  const t = m?.[1]?.trim().replace(/[,;]+$/, "");
  // Agenda headings do not start with a verb or "om", and do not talk about "vi" or "jag".
  if (!t || t.split(/\s+/).length < 2 || /^(och|men|så|då|vi|jag|här|om|ska|skall|kan|har|är|blir|bör|måste|kommer|var|det|den|att)\b/i.test(t)) return null;
  if (/\b(vi|jag|ni|du|man|vår|vårt|våra|min|mitt|mina|oss)\b/i.test(t)) return null;
  return t.charAt(0).toUpperCase() + t.slice(1).replace(/\s+/g, " ").slice(0, 90);
}

function headingFrom(segs: Seg[], k: number): string | null {
  const next = segs[k + 1], after = segs[k + 2];
  if (!next || next.s - segs[k].e > 15) return null;
  let h = next.t.trim();
  const open = h.match(ITEM_OPEN);
  if (open) return titleFrom(open[1]);
  if (!HEADING.test(h) || h.split(/\s+/).length > 22) return null;
  if (!/[.?!]$/.test(h) && after && /^[a-zåäö]/.test(after.t.trim()) && after.t.split(/\s+/).length <= 12) h += " " + after.t.trim();
  return titleFrom(h);
}

const bare = (rest: string) => !rest.replace(/[\s.,:;!?–-]/g, "");

export function inferAgenda(segs: Seg[]): { start: number; raw: string }[] {
  const out: { start: number; raw: string; n: number | null }[] = [];
  let lastN = 0;
  for (let k = 0; k < segs.length; k++) {
    const s = segs[k], t = s.t.trim();
    if (out.length && s.s - out.at(-1)!.start < 20) continue;
    let n: number | null = null, title: string | null = null, hit = false;
    const num = t.match(NUMBERED);
    if (num) {
      const v = /^\d+$/.test(num[1]) ? Number(num[1]) : WORDS[num[1].toLowerCase()];
      if (!v || v <= lastN || v > lastN + 15 || v > 80) continue;
      n = v; hit = true;
      title = titleFrom(num[2]) ?? (bare(num[2]) ? headingFrom(segs, k) : null);
    } else {
      const nx = t.match(NEXT);
      if (nx) { hit = true; title = titleFrom(nx[1]) ?? (bare(nx[1]) ? headingFrom(segs, k) : null); }
      else if (DANGLING.test(t) && segs[k + 1] && ITEM_OPEN.test(segs[k + 1].t.trim())) { hit = true; title = headingFrom(segs, k); }
      // An unnumbered move needs a title, or it is too likely to be talk about "the next item".
      if (hit && !title) continue;
    }
    if (!hit) continue;
    if (n) lastN = n;
    out.push({ start: s.s, raw: n ? `${n}. ${title ?? `Punkt ${n}`}` : title!, n });
  }
  return out.map(({ start, raw }) => ({ start, raw }));
}
