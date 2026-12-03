// Topics for agenda items. Titles decide; debate text only adds a topic when it is said often.
// min: how many times the debate must say it for the topic to apply. Common words need 4; a word as
// specific as "vindkraft" counts the first time ("Nej till ytterligare vindkraft" in a budget debate).
// one: what the sentence must also say when the word comes up only once, so a passing mention does not count ("Tillsammans
// med vattenkraft, vindkraft och framtida energiteknik", Gävle 15 June 2026; cold user's should 18, 3 Dec).
export type Topic = { slug: string; label: string; title: RegExp; text?: RegExp; min?: number; one?: RegExp };

export const TOPICS: Topic[] = [
  { slug: "budget", label: "Budget och skatt", title: /budget|skattesats|skatte|ekonomisk plan|delårsrapport|årsredovisning|(?<!miljö)bokslut|ombudgeter|investering|låneram|borgen|taxa|taxor|avgift|tilläggsanslag/i },
  { slug: "skola", label: "Skola och förskola", title: /skol|förskol|gymnasi|elev|utbildning|fritidshem|vuxenutbildning|komvux/i, text: /\b(skolan|förskolan|eleverna|lärarna)\b/gi },
  { slug: "omsorg", label: "Äldreomsorg och omsorg", title: /äldre|särskilt boende|hemtjänst|omsorg|\bLSS\b|funktionsned|vård/i, text: /\b(äldreomsorgen|hemtjänsten|äldreboende)\b/gi },
  { slug: "socialtjanst", label: "Socialtjänst", title: /socialtjänst|ekonomiskt bistånd|försörjningsstöd|barn och unga|individ- och familj|missbruk/i },
  { slug: "bostader", label: "Bostäder och byggande", title: /detaljplan|bostad|bostäder|bygg|exploater|översiktsplan|planprogram|markanvisning|fastighet|stadsbyggnad/i },
  { slug: "trygghet", label: "Trygghet och brott", title: /trygg|brott|polis|kamera|ordningsvakt|våld|kriminal|narkotika|krisberedskap|räddningstjänst/i, text: /\b(tryggheten|brottsligheten|gängen|skjutningar)\b/gi },
  { slug: "vindkraft", label: "Vindkraft", title: /vindkraft|vindbruk|vindpark|vindkraftverk|tillstyrk/i, text: /\bvind(?:kraft|park|bruk)\p{L}*/giu, min: 1,
    one: /(?<!\p{L})(?:nej|stopp\p{L}*|bygg\p{L}*|etabler\p{L}*|utbygg\p{L}*|tillst(?:y|å)\p{L}*|avstyrk\p{L}*|motsätt\p{L}*|emot|medel|pengar|park\p{L}*|projekt\p{L}*)(?!\p{L})/iu },
  { slug: "energi", label: "Energi och klimat", title: /energi|klimat|solcell|solpark|elnät|laddinfrastruktur|fjärrvärme|utsläpp|miljö|biogas|kärnkraft/i, text: /\b(klimatet|elpriset|kärnkraft\w*|solceller)\b/gi },
  { slug: "trafik", label: "Trafik och kollektivtrafik", title: /trafik|buss|järnväg|\btåg|cykel|gata|gator|väg|parkering|hamn|flygplats/i },
  { slug: "vatten", label: "Vatten och avlopp", title: /vatten|avlopp|\bVA\b|dagvatten|reningsverk|avfall|renhåll/i },
  { slug: "naringsliv", label: "Näringsliv och jobb", title: /näringsliv|företag|arbetsmarknad|jobb|etablering|industri|turism|besöksnäring/i },
  { slug: "kultur", label: "Kultur och fritid", title: /kultur|fritid|idrott|bibliotek|simhall|ishall|förening|museum|konst/i },
  { slug: "integration", label: "Integration och migration", title: /integration|nyanlända|flykting|migration|språk|tiggeri|mottagande/i },
  { slug: "gruvor", label: "Gruvor och mineraler", title: /gruv|mineral|\bLKAB\b|bergtäkt|täkt|stadsomvandling/i, text: /\b(gruvan|gruvbrytning\w*|LKAB)\b/gi },
  { slug: "demokrati", label: "Demokrati och styrning", title: /arbetsordning|reglemente|partistöd|arvode|ansvarsfrihet|revision|valnämnd|demokrati|medborgardialog|förtroendevald|organisation|bolagsordning|ägardirektiv/i },
];

export const PROCEDURAL = /^(\d+(\.\d+)*\.?\s*)?(inledning\s*$|innan mötet|före mötet|upprop|anmälningar|nya motioner|inkomna motioner|inkomna medborgarförslag|delgivningar|närvaro|val av justerare|val av protokolljusterare|justering|fastställande av föredragningslista|godkännande av dagordning|anmälan av|meddelanden|avsägelse|fyllnadsval|val av|vissa val|delgivning|inlämnade frågor|kungörelse|information om|tal till|sammanträdet|mötet|ajournering|paus)/i;
// A resident may present their own proposal when it is announced (Töreboda, 30 November 2026).
export const PUBLIC_QUESTIONS = /allmänhetens fråg|medborgarförslag.*(presentation|föredragning)|presentation av medborgarförslag|anmälan (av|om) (nya |inkomna )?medborgarförslag|frågor från allmänheten/i;

export function topicsFor(title: string, text: string): string[] {
  const out = new Set<string>();
  for (const t of TOPICS) {
    if (t.title.test(title)) out.add(t.slug);
    else if (t.text) {
      const hits = [...text.matchAll(t.text)];
      if (hits.length < (t.min ?? 4)) continue;
      if (hits.length === 1 && t.one) {
        // The sentence around the one mention, with a compound read by its tail ("vindkraftsmedel": "medel").
        const h = hits[0], at = h.index ?? 0;
        const a = Math.max(...[".", "?", "!"].map(c => text.lastIndexOf(c, at))) + 1;
        const ends = [".", "?", "!"].map(c => text.indexOf(c, at)).filter(x => x >= 0), b = ends.length ? Math.min(...ends) : text.length;
        const tail = h[0].replace(/^vind(?:kraft|park|bruk)s?/iu, "");
        if (!t.one.test(text.slice(a, at) + " " + tail + " " + text.slice(at + h[0].length, b))) continue;
      }
      out.add(t.slug);
    }
  }
  return [...out];
}
