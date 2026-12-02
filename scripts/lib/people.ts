// Speaker labels from the council's speaker system ("Therez Almerfors (M)") matched against
// Valmyndigheten's list of members and substitutes for that kommun.
export type Member = { name: string; party: string; partyName: string; role: "ledamot" | "ersättare" };
export type Speaker = { key: string; name: string; party: string | null; partyName: string | null; role: string | null; matched: boolean; label: string };

const ROLE_WORDS = /\b(replik|kommunstyrelsens|ordf[oö]rande|vice|1:e|2:e|förste|andre|kommundirekt[oö]r|kommunchef|revisor|ekonomichef|stadsdirekt[oö]r|f[oö]rvaltningschef|ers[aä]ttare|ledamot|interpellant|fr[aå]gest[aä]llare|svar|sekreterare)\b/gi;

export function norm(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ").trim();
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** Parses "Anna Andersson (S)", "Replik Anna Andersson (S)", "Anna Andersson, M". Null when it is not a person. */
export function parseLabel(label: string): { name: string; party: string | null } | null {
  let s = label.replace(/\s+/g, " ").trim();
  if (/^(\d+(\.\d+)*\.?|§\s*\d+)\s/.test(s)) return null; // an agenda item
  // "Christer Lidgard (C) - Replik", "Filip Karkiainen (S) - Ordningsfråga": the suffix says what kind of turn.
  s = s.replace(/^(.*\([A-ZÅÄÖa-zåäö0-9:+/]{1,8}\))\s*[-–:,]\s*[\p{L}][\p{L} ]{1,30}$/u, "$1");
  let party: string | null = null;
  const pm = s.match(/\(([A-ZÅÄÖa-zåäö0-9:+/]{1,8})\)\s*$/) ?? s.match(/,\s*([A-ZÅÄÖ]{1,4})\s*$/);
  if (pm) { party = pm[1].toUpperCase(); s = s.slice(0, pm.index).trim(); }
  s = s.replace(ROLE_WORDS, " ").replace(/[:,–-]+/g, " ").replace(/\s+/g, " ").trim();
  const words = s.split(" ").filter(Boolean);
  if (words.length < 2 || words.length > 5) return null;
  if (!words.every(w => /^[A-ZÅÄÖÉÜ][\p{L}'-]+$/u.test(w) || /^[A-ZÅÄÖ]\.?$/.test(w) || /^(af|von|de|van|al|el|bin)$/i.test(w))) return null;
  if (words.filter(w => w.replace(".", "").length > 1).length < 2) return null;
  return { name: words.join(" "), party };
}

export function matchSpeaker(label: string, members: Member[]): Speaker | null {
  const p = parseLabel(label);
  if (!p) return null;
  const n = norm(p.name);
  const pool = p.party ? members.filter(m => m.party.toUpperCase() === p.party) : members;
  const tryIn = (list: Member[]) => {
    let hit = list.find(m => norm(m.name) === n);
    if (hit) return hit;
    const [first, ...rest] = n.split(" ");
    const last = rest.at(-1) ?? "";
    // Same last name and first name, ignoring middle names on either side.
    hit = list.find(m => { const mn = norm(m.name).split(" "); return mn.at(-1) === last && mn[0] === first; });
    if (hit) return hit;
    const close = list.map(m => ({ m, d: lev(norm(m.name), n) })).filter(x => x.d <= (n.length > 12 ? 2 : 1)).sort((a, b) => a.d - b.d);
    return close.length === 1 || (close.length > 1 && close[0].d < close[1].d) ? close[0].m : undefined;
  };
  const m = tryIn(pool) ?? (p.party ? tryIn(members) : undefined);
  if (m) return { key: norm(m.name).replace(/ /g, "-") + "-" + m.party.toLowerCase(), name: m.name, party: m.party, partyName: m.partyName, role: m.role, matched: true, label };
  return { key: n.replace(/ /g, "-") + (p.party ? "-" + p.party.toLowerCase() : ""), name: p.name, party: p.party, partyName: null, role: null, matched: false, label };
}
