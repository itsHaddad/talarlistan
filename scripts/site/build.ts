// Builds the static site into dist/ from data/meetings/*.json and the reference data.
// Usage: bun scripts/site/build.ts [--no-search]
import { readdirSync, mkdirSync, cpSync, existsSync, rmSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { esc, page, party, partyKey, partyName, NATIONAL, SITE, THEME_SCRIPT, setStatus } from "./html";
import { TOPICS } from "../lib/topics";
import { slugify, dateSv, clock, shortKommun } from "../lib/text";
import type { Meeting, Item, Turn } from "../build-meetings";
import { aboutHtml, offerBody, privacyHtml, CONTACT } from "./prose";

const OUT = "dist";
const files = new Map<string, string>();
const noIndex = new Set<string>();
const put = (path: string, html: string) => files.set(path.endsWith("/") ? path + "index.html" : path, html);

// ---------- data ----------
const kommuner = JSON.parse(await Bun.file("data/kommuner.json").text()) as { code: string; name: string; lan: string; pop: number }[];
const members = JSON.parse(await Bun.file("data/ledamoter.json").text()) as Record<string, { kommun: string; people: { name: string; party: string; partyName: string; role: string }[] }>;
const meetings: Meeting[] = existsSync("data/meetings")
  ? readdirSync("data/meetings").filter(f => f.endsWith(".json")).map(f => JSON.parse(readFileSync(join("data/meetings", f), "utf8")))
  : [];
meetings.sort((a, b) => b.date.localeCompare(a.date) || a.kommun.name.localeCompare(b.kommun.name));
// A break can split one agenda item into two chapters in a row: join them again.
for (const m of meetings) {
  const out: Item[] = [];
  for (const i of m.items) {
    const prev = out[out.length - 1];
    if (prev && prev.n && prev.n === i.n && prev.title === i.title) {
      prev.turns.push(...i.turns); prev.end = i.end; prev.topics = [...new Set([...prev.topics, ...i.topics])];
      prev.procedural = prev.procedural && i.procedural; prev.publicQuestions = prev.publicQuestions || i.publicQuestions;
    } else out.push(i);
  }
  m.items = out;
}
// The speech recogniser sometimes writes HTML entities into the text ("50&nbsp;miljoner", "Ernest &amp; Young").
// The text is plain: decode them once here, before anything escapes it (twice, for "&amp;nbsp;").
const ENTITY: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITY[e]);
for (const m of meetings) for (const i of m.items) for (const t of i.turns) if (t.text) t.text = decode(decode(t.text));
// An item taken up again later in the meeting (often for the decision) is its continuation.
const again = new Set<Item>();
for (const m of meetings) { const seen = new Set<string>(); for (const i of m.items) { const key = `${i.n}|${i.title}`; if (i.n && seen.has(key)) again.add(i); seen.add(key); } }
const topicLabel = new Map(TOPICS.map(t => [t.slug, t.label]));
const kSlug = (code: string) => slugify(kommuner.find(k => k.code === code)?.name ?? code);
const words = (s: string) => (s ? s.split(/\s+/).length : 0);
// Glue a number to its unit ("13 talare", "2 h 16 min", "23 november 2026") so a line never breaks inside it.
const nb = (s: string) => s.replace(/ /g, "\u00a0");
const nf = new Intl.NumberFormat("sv-SE");
const plural = (n: number, one: string, many: string) => `${nf.format(n)} ${n === 1 ? one : many}`;
const minutes = (sec: number) => sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min` : `${Math.max(1, Math.round(sec / 60))} min`;
// Speaking time: the speech in the turn (build-meetings' spoke), not its span, which can hold a break.
const dur = (t: Turn) => Math.max(0, t.spoke ?? t.end - t.start);
const span = (sec: number) => (sec < 59.5 ? `${Math.max(1, Math.round(sec))} s` : minutes(sec));
// A turn without text prints nothing (turnHtml), so lists, counts and links leave it out too (design review pass 3, D1).
const speakingTurns = (i: Item) => i.turns.filter(t => t.speaker && !t.hidden && t.text);
// Text without a sure name: 60 words or more is a speech and stays in the running order; shorter is the
// chair's procedure and folds away at the end of the item.
const UNNAMED_SPEECH = 60;
const unnamedSpeech = (t: Turn) => !t.speaker && !t.hidden && !t.chair && words(t.text) >= UNNAMED_SPEECH;
const speechTurns = (i: Item) => i.turns.filter(t => (t.speaker && !t.hidden && t.text) || (!i.procedural && unnamedSpeech(t)));
// A debate needs a named speech. Without one, the text is the chair reading out the proposal (195 of 394
// such items on 3 December 2026), unless the recording names no one at all.
const nameless = new Set<Item>();
for (const m of meetings) if (m.speakersFrom === "none") for (const i of m.items) nameless.add(i);
const debated = (i: Item) => speakingTurns(i).length > 0 || (nameless.has(i) && speechTurns(i).length > 0);
const pk = (m: Meeting, t: Turn) => (t.speaker && m.speakers[t.speaker] ? partyKey(m.speakers[t.speaker].party) : "u");
const order = (p: string | null) => { const k = (NATIONAL as readonly string[]).indexOf((p ?? "").toUpperCase()); return k < 0 ? 99 : k; };

// ---------- paths ----------
// Every debated agenda item has its own page (/kommun/<k>/<datum>/<nr>-<titel>/); the meeting page is the agenda.
// Old links to the meeting page keep working: #p-<nr> is the agenda row, #t-<sekund> is forwarded by app.js.
const meetingPath = (m: Meeting) => `/kommun/${m.kommun.slug}/${m.date}/`;
const personPath = (kslug: string, name: string) => `/kommun/${kslug}/politiker/${slugify(name)}/`;
// Some agendas repeat the item's number in its title ("6 Skattesats" as § 6); show it once.
const bareTitle = (i: Item) => (i.n && i.title.startsWith(i.n + " ") ? i.title.slice(i.n.length + 1) : i.title);
const itemTitle = (i: Item) => (again.has(i) ? `${bareTitle(i)} (fortsättning)` : bareTitle(i));
const itemLabel = (i: Item) => (i.n ? `§\u00a0${i.n} ` : "") + itemTitle(i);
// Ids and page names are unique within a meeting even when the agenda repeats a number.
const anchors = new Map<Item, string>();
for (const m of meetings) {
  const used = new Set<string>();
  for (const [k, i] of m.items.entries()) {
    const base = `p-${i.n ? i.n.replace(/\./g, "-") : k}`;
    let a = base, n = 2;
    while (used.has(a)) a = `${base}-${n++}`;
    used.add(a); anchors.set(i, a);
  }
}
const anchorOf = (_m: Meeting, i: Item) => anchors.get(i)!;
// At most 60 characters, cut between words.
const cut60 = (s: string) => { if (s.length <= 60) return s; const k = s.slice(0, 61).lastIndexOf("-"); return (k > 30 ? s.slice(0, k) : s.slice(0, 60)).replace(/-+$/, ""); };
const slugOf = new Map<Item, string>();
for (const m of meetings) {
  const used = new Set<string>();
  for (const [k, i] of m.items.entries()) {
    if (!debated(i)) continue;
    const base = `${i.n ? i.n.replace(/\./g, "-") : k + 1}-${cut60(slugify(bareTitle(i))) || "punkt"}${again.has(i) ? "-fortsattning" : ""}`;
    let s = base, n = 2;
    while (used.has(s)) s = `${base}-${n++}`;
    used.add(s); slugOf.set(i, s);
  }
}
const itemPath = (m: Meeting, i: Item) => (slugOf.has(i) ? `${meetingPath(m)}${slugOf.get(i)}/` : `${meetingPath(m)}#${anchorOf(m, i)}`);
// A debate too long for one page (UiStandard 19) is split into parts: /…/<punkt>/, /…/<punkt>/del-2/, …
const partOf = new Map<Turn, number>();
const partsOf = new Map<Item, Turn[][]>();
const partPath = (m: Meeting, i: Item, k: number) => `${itemPath(m, i)}${k ? `del-${k + 1}/` : ""}`;
// Turn anchors: the second the turn starts, unique within its item. A chair's call and the speech after it can start in
// the same second (6 pages had a repeated anchor in build 0fb79cd, 36 once the chair's words were cut out at sentences).
const idOf = new Map<Turn, number>();
const tid = (m: Meeting, t: Turn): number => {
  if (!idOf.has(t)) for (const i of m.items) { let last = -Infinity; for (const x of [...i.turns].sort((a, b) => a.start - b.start)) { const v = Math.max(Math.round(x.start), last + 1); idOf.set(x, v); last = v; } }
  return idOf.get(t) ?? Math.round(t.start);
};
const turnUrl = (m: Meeting, i: Item, t: Turn) => `${partPath(m, i, partOf.get(t) ?? 0)}#t-${tid(m, t)}`;
// [from, to, path] per page of an item, for app.js to forward #t-<second> links to the page that has the speech.
const rangesOf = (m: Meeting, i: Item, parts: Turn[][]): [number, number, string][] => parts.length < 2
  ? [[Math.floor(i.start), Math.ceil(i.end), itemPath(m, i)]]
  : parts.map((p, k) => [Math.floor(k ? p[0].start : i.start), k < parts.length - 1 ? Math.floor(parts[k + 1][0].start) : Math.ceil(i.end), partPath(m, i, k)]);
const itemOf = (m: Meeting, t: Turn) => m.items.find(i => i.turns.includes(t))!;

// Wind power per kommun from Vindbrukskollen (Länsstyrelserna, open data): scripts/wind.ts.
type WindProject = { id: string; name: string; status: string; developer: string | null; turbines: number | null; applied: string | null; decided: string | null; outcome: string | null };
const wind: Record<string, { projects: WindProject[]; turbines: Record<string, number> }> = existsSync("data/wind.json") ? JSON.parse(await Bun.file("data/wind.json").text()) : {};
const windMeta: { fetched: string } | null = existsSync("data/wind.meta.json") ? JSON.parse(await Bun.file("data/wind.meta.json").text()) : null;
const WIND_ORDER = ["Överklagad", "Tillståndsansökan inlämnad", "Samråd inför tillståndsansökan", "Tillståndsansökan beviljad", "Tillståndsansökan avslagen"];
const WIND_LABEL: Record<string, string> = { "Överklagad": "Överklagad", "Tillståndsansökan inlämnad": "Ansökan inne", "Samråd inför tillståndsansökan": "Samråd", "Tillståndsansökan beviljad": "Tillstånd beviljat", "Tillståndsansökan avslagen": "Avslag" };
const REFUSED_SINCE = "2021";
function windCounts(code: string) {
  const w = wind[code];
  if (!w) return null;
  const c = { samrad: 0, inne: 0, overklagad: 0, beviljad: 0, avslag: 0, verk: w.turbines["Uppförd"] ?? 0 };
  for (const p of w.projects) {
    if (p.status === "Samråd inför tillståndsansökan") c.samrad++;
    else if (p.status === "Tillståndsansökan inlämnad") c.inne++;
    else if (p.status === "Överklagad") c.overklagad++;
    else if (p.status === "Tillståndsansökan beviljad") c.beviljad++;
    else if (p.status === "Tillståndsansökan avslagen" && (p.decided ?? "") >= REFUSED_SINCE) c.avslag++;
  }
  return c;
}
const windSource = () => `Källa: <a href="https://vbk.lansstyrelsen.se/">Vindbrukskollen</a>, Länsstyrelserna${windMeta ? `, hämtad ${dateSv(windMeta.fetched)}` : ""}.`;
function windSummary(c: NonNullable<ReturnType<typeof windCounts>>): string {
  return [c.samrad && `${c.samrad} i samråd`, c.inne && `${c.inne} med ansökan inne`, c.overklagad && `${c.overklagad} överklagade`, c.beviljad && `${c.beviljad} beviljade, inte byggda`, c.avslag && `${plural(c.avslag, "avslag", "avslag")} sedan ${REFUSED_SINCE}`, c.verk && plural(c.verk, "verk i drift", "verk i drift")].filter(Boolean).join(" · ");
}

// People per kommun: who spoke, with their turns.
type Said = { m: Meeting; item: Item; turn: Turn };
const people = new Map<string, { key: string; name: string; party: string | null; partyName: string | null; role: string | null; matched: boolean; kommun: Meeting["kommun"]; said: Said[]; seconds: number }>();
for (const m of meetings) for (const item of m.items) for (const turn of item.turns) {
  if (!turn.speaker || turn.hidden || !turn.text) continue;
  const sp = m.speakers[turn.speaker];
  if (!sp) continue;
  const id = m.kommun.code + ":" + sp.key;
  const p = people.get(id) ?? { key: sp.key, name: sp.name, party: sp.party, partyName: sp.partyName, role: sp.role, matched: sp.matched, kommun: m.kommun, said: [], seconds: 0 };
  p.said.push({ m, item, turn }); p.seconds += dur(turn);
  people.set(id, p);
}
const listed = (p: { matched: boolean; party: string | null }) => p.matched || !!p.party;
const personUrl = (code: string, key: string) => { const p = people.get(code + ":" + key); return p && listed(p) ? personPath(p.kommun.slug, p.name) : null; };

// ---------- text helpers ----------
// A long speech is printed once: its opening sentences (up to n words), then the rest in a fold. Before, the
// opening was printed twice, as the excerpt and again inside the fold (11 KB of the six-hour Ystad debate).
/** The opening of a long speech: whole sentences, cut at the sentence end nearest n words between word 30 and 90,
 * with at least 20 words left for the fold. A speech with no such cut is printed whole (design review pass 3: 16 of
 * 2,395 openings stopped mid-sentence and the rest went on in lower case). */
function splitHead(text: string, n = 55): [string, string] {
  const sentences = text.match(/[^.!?]+[.!?]+["”]?|[^.!?]+$/g)?.map(x => x.trim()).filter(Boolean) ?? [text];
  const total = words(text);
  let w = 0, best = -1, bestW = 0;
  for (let k = 0; k < sentences.length - 1; k++) {
    w += words(sentences[k]);
    if (w > 90) break;
    if (w >= 30 && total - w >= 20 && (best < 0 || Math.abs(w - n) < Math.abs(bestW - n))) { best = k; bestW = w; }
  }
  return best < 0 ? [text, ""] : [sentences.slice(0, best + 1).join(" "), sentences.slice(best + 1).join(" ")];
}
function paragraphs(text: string, per = 4): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["”]?|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) ?? [text];
  const out: string[] = [];
  for (let i = 0; i < sentences.length; i += per) out.push(sentences.slice(i, i + per).join(" "));
  return out;
}
// "Tack, herr ordförande, ledamöter, åhörare!" opens most speeches; quotes start after it.
const GREETING = /\b(ordförande|ordföranden|ledamöter|åhörare|varsågod|tack(?! vare)|tackar|god morgon|god kväll|god eftermiddag|goddag|hej|presidium|presidiet)\b/i;
const SOUND_CHECK = /^\s*(hör(s|s det|s jag| ni| du| ni mig| du mig)?|hallå|testar|fungerar (det|mikrofonen)|funkar (det|mikrofonen))\b/i;
function skipGreeting(text: string): string {
  let rest = text.trim();
  for (let k = 0; k < 3; k++) {
    const m = rest.match(/^[^.!?]*[.!?]+\s+/);
    if (!m || m[0].split(/\s+/).length > 12 || !(GREETING.test(m[0]) || SOUND_CHECK.test(m[0]))) break;
    rest = rest.slice(m[0].length);
  }
  return rest.length >= 40 ? rest.charAt(0).toUpperCase() + rest.slice(1) : text;
}
/** About n words around the first match of re, from the start of its sentence, the match marked. HTML. */
function kwic(text: string, re: RegExp, n = 45): string | null {
  const m = new RegExp(re.source, re.flags.includes("u") ? "iu" : "i").exec(text);
  if (!m) return null;
  const toks = [...text.matchAll(/\S+/g)].map(t => ({ s: t.index!, e: t.index! + t[0].length, w: t[0] }));
  const ti = toks.findIndex(t => t.e > m.index);
  let a = Math.max(0, ti - 18);
  for (let k = ti - 1; k >= a; k--) if (/[.?!]$/.test(toks[k].w)) { a = k + 1; break; }
  // End at the first sentence end that gives at least 25 words, so the quote stops where the speaker does.
  let b = Math.min(toks.length, Math.max(a + n, ti + 10));
  for (let k = ti; k < Math.min(toks.length, a + n + 15); k++) if (/[.?!]$/.test(toks[k].w) && k - a + 1 >= 25) { b = k + 1; break; }
  // Mark whole words, both ways: \w stops at å, ä and ö ("vindkraftanl|äggningar"), and a match can start
  // inside a compound ("avfalls|taxan").
  let ms = m.index;
  while (ms > toks[ti].s && /\p{L}/u.test(text[ms - 1])) ms--;
  let me = m.index + m[0].length;
  while (me < text.length && /\p{L}/u.test(text[me])) me++;
  return `${a > 0 ? "… " : ""}${esc(text.slice(toks[a].s, ms))}<mark>${esc(text.slice(ms, me))}</mark>${esc(text.slice(me, toks[b - 1].e))}${b < toks.length ? " …" : ""}`;
}
function excerpt(text: string, n = 55): string {
  const w = text.split(/\s+/);
  if (w.length <= n) return text;
  let cut = w.slice(0, n).join(" ");
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  if (stop > cut.length * 0.5) cut = cut.slice(0, stop + 1);
  return cut + " …";
}
// No one-item trails: a top-level page needs no breadcrumb (NN/g).
const crumbs = (list: [string, string | null][]) =>
  `<nav class="crumbs" aria-label="Brödsmulor">${list.map(([l, h], i) => (i ? '<span aria-hidden="true">›</span>' : "") + (h ? `<a href="${h}">${esc(l)}</a>` : `<span aria-current="page">${esc(l)}</span>`)).join("")}</nav>`;
const topicChips = (slugs: string[], link = true) => slugs.length
  ? `<ul class="chips">${slugs.map(s => `<li>${link ? `<a class="chip" href="/amne/${s}/">${esc(topicLabel.get(s) ?? s)}</a>` : `<span class="chip">${esc(topicLabel.get(s) ?? s)}</span>`}</li>`).join("")}</ul>` : "";
const speakerLabel = (m: Meeting, t: Turn) => { const sp = t.speaker ? m.speakers[t.speaker] : null; return sp ? `${sp.name}${sp.party ? ` (${sp.party})` : ""}` : "Talare utan namn"; };
const NOTE = (m: Meeting) => `<div class="note" data-pagefind-ignore><p>Maskinellt utskrivet från kommunens inspelning, så fel förekommer. <a href="${esc(m.source.page)}" rel="noopener">Lyssna på inspelningen</a> innan du citerar. <a href="/om/#namn">Så kommer namnen fram</a>.</p></div>`;

// ---------- pictures of a debate ----------
/** Speaking time per party as one stacked bar, in the order the parties sit (V to SD, then local parties). */
function shareBar(m: Meeting, turns: Turn[], label: string | null): string {
  const by = new Map<string, number>();
  for (const t of turns) if (t.speaker && !t.hidden) { const p = m.speakers[t.speaker]?.party ?? ""; by.set(p, (by.get(p) ?? 0) + dur(t)); }
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  if (!total) return "";
  const parts = [...by].sort((a, b) => order(a[0]) - order(b[0]) || b[1] - a[1]);
  const aria = label ? `role="img" aria-label="${esc(`${label}: ${parts.map(([p, s]) => `${partyName(p) || "utan parti"} ${minutes(s)}`).join(", ")}`)}"` : `aria-hidden="true"`;
  return `<div class="share" ${aria}>${parts.map(([p, s]) => `<span data-party="${partyKey(p)}" style="--w:${(s / total).toFixed(4)}"></span>`).join("")}</div>`;
}
/** The whole meeting as lanes, one per party in the order the parties sit: every speech where it happened.
 *  The lane, not the colour, tells the parties apart (V and S, KD and M are nearly the same colour). */
function timeline(m: Meeting): string {
  const D = m.durationSec || Math.max(1, ...m.items.flatMap(i => i.turns.map(t => t.end)));
  const turns = m.items.flatMap(speechTurns);
  if (!turns.length) return "";
  const lanes = new Map<string, { label: string; title: string; key: string; s: number; ts: Turn[] }>();
  for (const t of turns) {
    const sp = t.speaker ? m.speakers[t.speaker] : null;
    const id = sp?.party ?? (sp ? "–" : "?");
    const lane = lanes.get(id) ?? (sp?.party
      ? { label: sp.party, title: partyName(sp.party, sp.partyName), key: partyKey(sp.party), s: 0, ts: [] }
      : sp ? { label: "utan parti", title: "Talare utan parti", key: "x", s: 0, ts: [] } : { label: "utan namn", title: "Talare utan namn", key: "u", s: 0, ts: [] });
    lane.s += dur(t); lane.ts.push(t); lanes.set(id, lane);
  }
  const rank = (id: string) => (id === "?" ? 1000 : id === "–" ? 999 : order(id));
  const list = [...lanes].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].s - a[1].s).map(([, v]) => v);
  const rows = list.map(v => `<span class="p" data-party="${v.key}" title="${esc(v.title)}">${esc(v.label)}</span><span class="track">${v.ts.map(t => `<span data-party="${v.key}" style="--x:${(t.start / D).toFixed(4)};--w:${(dur(t) / D).toFixed(4)}"></span>`).join("")}</span><span class="lt">${nb(minutes(v.s))}</span>`).join("");
  const aria = `Vem som hade ordet under mötets ${minutes(D)}. Talartid: ${list.map(v => `${v.title} ${minutes(v.s)}`).join(", ")}.`;
  return `<section class="timeline-wrap grow" aria-labelledby="tl-h"><h2 id="tl-h">Vem som hade ordet</h2>
<div class="lanes" role="img" aria-label="${esc(aria)}">${rows}<span></span><span class="axis" aria-hidden="true"><span>0:00</span><span>${clock(D / 2)}</span><span>${clock(D)}</span></span><span></span></div>
</section>`;
}
/** The talarlista of one debate: one row per speech, a bar sized by speaking time. HTML list items. */
/** A speaking order's rows: consecutive speeches by the same person are one row, their time summed, linking to the
 * first (Ystad § 17 listed Jennie Littgren at 1 s, 9 s and 20 s in a row; design review pass 3). */
function runs(ts: Turn[]): { t: Turn; sec: number }[] {
  const rows: { t: Turn; sec: number }[] = [];
  for (const t of ts) {
    const last = rows[rows.length - 1];
    if (last && t.speaker && last.t.speaker === t.speaker) last.sec += dur(t); else rows.push({ t, sec: dur(t) });
  }
  return rows;
}
function stripRows(m: Meeting, ts: Turn[], link: (t: Turn) => string, max = Infinity, skip = 0): string {
  const rows = runs(ts);
  const longest = Math.max(1, ...rows.map(r => r.sec));
  return rows.slice(skip, max).map(({ t, sec }, k) => {
    const sp = t.speaker ? m.speakers[t.speaker] : null;
    const who = sp ? `<span class="nm">${esc(sp.name)}</span>${party(sp.party, sp.partyName)}` : `<span class="nm muted">Talare utan namn</span>`;
    return `<li><a href="${link(t)}"><span class="who">${who}</span><span class="bar"><span data-party="${pk(m, t)}" style="--w:${(sec / longest).toFixed(3)};--i:${k}"></span></span><span class="t">${nb(span(sec))}</span></a></li>`;
  }).join("");
}

// ---------- cards ----------
/** A meeting as a card. On a kommun's own page the kommun is known, so the date is the title. */
function meetingCard(m: Meeting, onKommunPage = false): string {
  const main = m.items.filter(i => !i.procedural && debated(i));
  const top = [...main].sort((a, b) => speechTurns(b).length - speechTurns(a).length).slice(0, 3).sort((a, b) => a.start - b.start);
  const shown = top.length ? top : m.items.filter(i => !i.procedural).slice(0, 3);
  const nSpk = Object.values(m.speakers).filter(s => s.matched || s.party).length;
  const title = onKommunPage ? nb(dateSv(m.date)) : esc(shortKommun(m.kommun.name));
  const meta = onKommunPage ? `${nb(`${nSpk} talare`)} · ${nb(minutes(m.durationSec))}` : `${nb(dateSv(m.date))} · ${nb(`${nSpk} talare`)} · ${nb(minutes(m.durationSec))}`;
  return `<article class="card">
<h3><a href="${meetingPath(m)}">${title}</a></h3>
<div class="meta">${meta}</div>
${shown.length ? `<ul class="items">${shown.map(i => `<li>${esc(itemTitle(i))}</li>`).join("")}</ul>` : ""}
${shareBar(m, m.items.flatMap(i => i.turns), "Talartid per parti")}
</article>`;
}

// ---------- item page (one debate) ----------
const NAMES_FROM: Record<Meeting["speakersFrom"], string> = {
  chapters: "Namnen kommer från fullmäktiges talarsystem.",
  inferred: "Namnen kommer från ordförandens ord när ordet lämnas över.",
  none: "Sändningen visar inte vem som talar.",
};
function turnHtml(m: Meeting, t: Turn): string {
  const sp = t.speaker ? m.speakers[t.speaker] : null;
  const id = `t-${tid(m, t)}`;
  const time = `<span class="t">${clock(t.start)}</span>`;
  if (t.hidden === "public") return `<div class="turn hidden" id="${id}"><h3>Allmänheten ${time}</h3><div class="say"><p>Inlägg från allmänheten publiceras inte.</p></div></div>`;
  if (t.hidden === "unidentified") return `<div class="turn hidden" id="${id}"><h3>${esc(sp?.name ?? "Talare")} ${time}</h3><div class="say"><p>Talare utanför fullmäktige publiceras inte.</p></div></div>`;
  if (!t.text) return "";
  const url = sp ? personUrl(m.kommun.code, sp.key) : null;
  const who = sp
    ? `${url ? `<a class="who" href="${url}">${esc(sp.name)}</a>` : esc(sp.name)} ${party(sp.party, sp.partyName)}`
    : `<span class="who unnamed">Talare utan namn</span>`;
  const text = t.text.replace(/^(\P{L}*)(\p{Ll})/u, (_, lead, c) => lead + c.toUpperCase());
  const n = words(text);
  const [head, rest] = n <= 90 ? [text, ""] : splitHead(text);
  const body = !rest
    ? paragraphs(text).map(p => `<p>${esc(p)}</p>`).join("")
    : `<p>${esc(head)}<span class="cont"> …</span></p><details><summary><span class="open">Läs hela inlägget (${nf.format(n)}\u00a0ord)</span><span class="close">Visa mindre</span></summary>${paragraphs(rest).map(p => `<p>${esc(p)}</p>`).join("")}</details>`;
  // The chair's words moved out of members' turns, and turns without a name that are mostly procedure, are the chair's.
  // A member's words after a call are marked chair: false and stay "Talare utan namn" (design review pass 5, B8).
  const chairBit = !sp && (t.chair === true || (t.chair !== false && words(t.text) < UNNAMED_SPEECH));
  const label = chairBit ? "Ordföranden och övrigt" : speakerLabel(m, t);
  return `<div class="turn${sp ? "" : chairBit ? " chair" : " unnamed"}"${sp ? ` data-party="${partyKey(sp.party)}"` : ""} id="${id}" data-pagefind-title="${esc(`${label}, ${clock(t.start)}`)}"><h3>${chairBit ? "Ordföranden och övrigt" : who} ${time}</h3><div class="say">${body}</div></div>`;
}

// UiStandard 19: HTML + CSS + first JS under 120 KB compressed. A debate whose page would be heavier is split at
// speech boundaries into the fewest parts that fit (Ystad's six-hour budget debate, 19 November 2026: 132 KB). The
// speaking order stays whole on part 1 and links into the other parts.
const gz = (b: string | Uint8Array) => gzipSync(typeof b === "string" ? Buffer.from(b) : b, { level: 6 }).length;
const PAGE_GZ = 120 * 1024 - gz(readFileSync("site/assets/style.css")) - gz(readFileSync("site/assets/app.js")) - 2048; // headers and margin
function chunks<T>(xs: T[], size: (x: T) => number, n: number): T[][] {
  const total = xs.reduce((sum, x) => sum + size(x), 0), out: T[][] = [[]];
  let acc = 0;
  for (const x of xs) { if (out.length < n && out[out.length - 1].length && acc >= (total * out.length) / n) out.push([]); out[out.length - 1].push(x); acc += size(x); }
  return out;
}
function itemPage(m: Meeting, i: Item, prev: Item | undefined, next: Item | undefined) {
  const kname = shortKommun(m.kommun.name);
  const ts = speechTurns(i), isSpeech = new Set(ts);
  const nSpk = new Set(speakingTurns(i).map(t => t.speaker)).size;
  const shownUnnamed = (t: Turn) => !i.procedural && unnamedSpeech(t);
  const chairOnly = i.turns.filter(t => !t.speaker && !t.hidden && t.text && !shownUnnamed(t));
  const shown = i.turns.filter(t => t.speaker || t.hidden || shownUnnamed(t));
  const html = new Map([...shown, ...chairOnly].map(t => [t, turnHtml(m, t)]));
  const parties = [...new Set(speakingTurns(i).map(t => m.speakers[t.speaker!]?.party).filter(Boolean) as string[])];
  const pager = prev || next ? `<nav class="pager" aria-label="Andra punkter på mötet">${prev ? `<a class="prev" href="${itemPath(m, prev)}"><span class="dir">Föregående punkt</span><span>${esc(itemLabel(prev))}</span></a>` : ""}${next ? `<a class="next" href="${itemPath(m, next)}"><span class="dir">Nästa punkt</span><span>${esc(itemLabel(next))}</span></a>` : ""}</nav>` : "";
  const render = (parts: Turn[][], k: number) => {
    const n = parts.length, path = partPath(m, i, k);
    const from = k ? parts[k][0].start : -Infinity, to = k < n - 1 ? parts[k + 1][0].start : Infinity;
    const chairs = chairOnly.filter(t => t.start >= from && t.start < to);
    const chair = chairs.length
      ? `<details class="procedural"><summary>Ordförandens ord och korta inpass (${nf.format(chairs.reduce((sum, t) => sum + words(t.text), 0))}\u00a0ord)</summary>${chairs.map(t => html.get(t)).join("")}</details>` : "";
    const turns = parts[k].map(t => html.get(t)).join("");
    const link = (t: Turn) => `${(partOf.get(t) ?? 0) === k ? "" : partPath(m, i, partOf.get(t) ?? 0)}#t-${tid(m, t)}`;
    const before = parts.slice(0, k).flat().filter(t => isSpeech.has(t)).length, here = parts[k].filter(t => isSpeech.has(t)).length;
    const partLine = n > 1 ? `<p class="small muted">Del ${k + 1} av ${n}: inlägg ${before + 1}–${before + here} av ${ts.length}.</p>` : "";
    const partNav = n > 1 ? `<nav class="pager" aria-label="Delar av debatten">${k ? `<a class="prev" href="${partPath(m, i, k - 1)}"><span class="dir">Föregående del</span><span>Del ${k} av ${n}</span></a>` : ""}${k < n - 1 ? `<a class="next" href="${partPath(m, i, k + 1)}"><span class="dir">Nästa del</span><span>Del ${k + 2} av ${n}</span></a>` : ""}</nav>` : "";
    const ranges = n > 1 ? JSON.stringify(rangesOf(m, i, parts).filter((_, j) => j !== k)) : "";
    const label = `${itemLabel(i)}${k ? `, del ${k + 1}` : ""}`;
    // Desktop (design review pass 3, E1): the speeches in a reading column, the speaking order in a rail beside them
    // that stays in view. Phone: the same blocks in this order, the speaking order above the speeches as before. Every
    // part has the rail; a row links to the part that holds its speech.
    // A later part's rail starts at that part's first speaker; "Visa alla" shows the whole order in place of the ten.
    const rows = runs(ts), railFrom = k ? Math.max(0, rows.findIndex(r => (partOf.get(r.t) ?? 0) === k)) : 0;
    const rail = ts.length > 1 ? `<aside class="rail strip gap grow" aria-labelledby="tl"><h2 id="tl">Talare i ordning</h2>${rows.length > 12
      ? `<ol class="window"${railFrom ? ` start="${railFrom + 1}"` : ""}>${stripRows(m, ts, link, railFrom + 10, railFrom)}</ol><details class="more"><summary><span class="open">Visa alla ${ts.length} inlägg</span><span class="close">Visa färre</span></summary><ol>${stripRows(m, ts, link)}</ol></details>`
      : `<ol>${stripRows(m, ts, link)}</ol>`}</aside>` : "";
    // One speech has no speaking order. On a desktop its rail shows the meeting's biggest other debates instead, or the
    // kommun's other meetings when this is the meeting's only debate (a quarter of all debates have one speech); a phone
    // has the crumbs and the pager for that, so it is hidden there.
    const more = rail ? [] : m.items.filter(x => x !== i && slugOf.has(x)).sort((a, b) => speechTurns(b).length - speechTurns(a).length || a.start - b.start).slice(0, 6);
    const sibs = rail || more.length ? [] : (byKommun.get(m.kommun.code) ?? []).filter(x => x !== m).slice(0, 6);
    const related = more.length
      ? `<aside class="rail related grow" aria-labelledby="mer-h"><h2 id="mer-h" class="h-label">Fler debatter på mötet</h2><ul class="list">${more.map(x => `<li><span><a href="${itemPath(m, x)}">${esc(itemLabel(x))}</a></span><span class="r">${nb(plural(speechTurns(x).length, "inlägg", "inlägg"))}</span>${shareBar(m, x.turns, null)}</li>`).join("")}</ul><p class="more"><a href="${meetingPath(m)}">Hela mötet</a></p></aside>`
      : sibs.length
      ? `<aside class="rail related grow" aria-labelledby="mer-h"><h2 id="mer-h" class="h-label">Fler möten i ${esc(kname)}</h2><ul class="list">${sibs.map(x => `<li><span><a href="${meetingPath(x)}">${nb(dateSv(x.date))}</a></span><span class="r">${nb(plural(x.items.filter(debated).length, "debatterad punkt", "debatterade punkter"))}</span>${shareBar(x, x.items.flatMap(t => t.turns), null)}</li>`).join("")}</ul><p class="more"><a href="/kommun/${m.kommun.slug}/">Alla möten i ${esc(kname)}</a></p></aside>`
      : "";
    const body = `<div class="wrap read">
${crumbs([["Kommuner", "/kommuner/"], [kname, `/kommun/${m.kommun.slug}/`], [dateSv(m.date), meetingPath(m)], ...(i.n ? [[`§\u00a0${i.n}`, k ? partPath(m, i, 0) : null] as [string, string | null]] : []), ...(k ? [[`Del ${k + 1}`, null] as [string, string | null]] : [])])}
<div class="item-body${rail || related ? "" : " solo"}">
<div class="item-head">
<div class="head" data-pagefind-ignore>
<p class="kicker">Kommunfullmäktige i ${esc(kname)}, ${nb(dateSv(m.date))}</p>
<h1>${esc(itemTitle(i))}</h1>
<ul class="facts"><li><strong>${ts.length}</strong> inlägg</li>${nSpk ? `<li><strong>${nSpk}</strong> talare</li>` : ""}<li><strong>${nb(minutes(Math.max(60, i.end - i.start)))}</strong> i inspelningen, från ${clock(i.start)}</li></ul>
${partLine}
</div>
${NOTE(m)}
${i.topics.length && !k ? `<div class="gap" data-pagefind-ignore>${topicChips(i.topics)}</div>` : ""}
</div>
${rail}
<div class="speeches">
<div class="item" data-pagefind-body>
<div hidden data-pagefind-ignore>
<span data-pagefind-meta="title">${esc(`${label} – ${kname}, ${dateSv(m.date)}`)}</span>
<span data-pagefind-filter="Kommun">${esc(kname)}</span>
${i.topics.map(t => `<span data-pagefind-filter="Ämne">${esc(topicLabel.get(t))}</span>`).join("")}
${parties.map(p => `<span data-pagefind-filter="Parti">${esc(partyName(p, m.speakers[speakingTurns(i).find(t => m.speakers[t.speaker!]?.party === p)!.speaker!]?.partyName))}</span>`).join("")}
</div>
${turns || (chair ? "" : `<p class="empty">Ingen debatt i den här punkten.</p>`)}
${chair}
</div>
${partNav}
<p class="small muted">${NAMES_FROM[m.speakersFrom ?? "chapters"]} Tiderna visar var i inspelningen inlägget börjar.</p>
${pager}
</div>
${related}
</div>${ranges ? `\n<script type="application/json" id="items">${ranges.replace(/</g, "\\u003c")}</script>` : ""}
</div>`;
    const first = ts.find(t => t.speaker) ?? ts[0];
    const desc = `${itemTitle(i)} i ${kname}s kommunfullmäktige ${dateSv(m.date)}${n > 1 ? `, del ${k + 1} av ${n}` : ""}: ${plural(ts.length, "inlägg", "inlägg")}${first ? `, bland annat ${speakerLabel(m, first)}` : ""}.`;
    const title = `${itemTitle(i)}${n > 1 ? ` (del ${k + 1} av ${n})` : ""} – ${kname}s kommunfullmäktige ${dateSv(m.date)}`;
    const crumbsLd = [["Kommuner", "/kommuner/"], [kname, `/kommun/${m.kommun.slug}/`], [dateSv(m.date), meetingPath(m)], [itemTitle(i), partPath(m, i, 0)], ...(k ? [[`Del ${k + 1}`, path]] : [])];
    return { path, html: page({ path, title, description: desc, body, section: "/kommuner/", jsonld: { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbsLd.map(([name, u], j) => ({ "@type": "ListItem", position: j + 1, name, item: SITE.url + u })) } }) };
  };
  for (let n = 1; ; n++) {
    const parts = n === 1 ? [shown] : chunks(shown, t => html.get(t)!.length, n);
    for (const [k, p] of parts.entries()) for (const t of p) partOf.set(t, k);
    for (const t of chairOnly) partOf.set(t, Math.max(0, parts.findIndex((p, k) => k === parts.length - 1 || t.start < parts[k + 1][0].start)));
    const pages = parts.map((_, k) => render(parts, k));
    if (pages.every(p => gz(p.html) <= PAGE_GZ) || n >= Math.min(8, shown.length)) {
      for (const p of pages) put(p.path, p.html);
      partsOf.set(i, parts);
      return;
    }
  }
}

// ---------- meeting page (the agenda) ----------
function meetingPage(m: Meeting) {
  const kname = shortKommun(m.kommun.name);
  const spk = Object.values(m.speakers).filter(s => s.matched || s.party);
  const withPage = m.items.filter(i => slugOf.has(i));
  withPage.forEach((i, k) => itemPage(m, i, withPage[k - 1], withPage[k + 1]));
  const row = (i: Item) => {
    const n = slugOf.has(i) ? speechTurns(i).length : 0;
    const names = [...new Set(speakingTurns(i).map(t => m.speakers[t.speaker!]).filter(Boolean).map(s => `${s.name}${s.party ? ` (${s.party})` : ""}`))];
    const who = names.length ? `<span class="who">${esc(names.slice(0, 3).join(", "))}${names.length > 3 ? ` och ${names.length - 3} till` : ""}</span>` : "";
    const inner = `<span class="num">${i.n ? `§\u00a0${esc(i.n)}` : ""}</span><span class="title">${esc(itemTitle(i))}</span>${n ? `<span class="cnt">${nb(plural(n, "inlägg", "inlägg"))}</span>` : ""}${who}${slugOf.has(i) ? shareBar(m, i.turns, null) : ""}`;
    return `<li id="${anchorOf(m, i)}">${slugOf.has(i) ? `<a class="row" href="${itemPath(m, i)}">${inner}</a>` : `<div class="row quiet">${inner}</div>`}</li>`;
  };
  // Two or more points in a row without debate are one item, two columns wide on a wide screen, so a run of one-line rows
  // does not leave half the page empty (design review pass 4, B3: Tanum has 31 in a row, Halmstad 28; pass 5, B3: a run of
  // two at the end of Halmstad 2026-10-15 and Sunne 2026-11-23 left 360 px of one side empty).
  const out: string[] = []; let run: string[] = [];
  const flush = () => { if (run.length >= 2) out.push(`<li class="quiet-run"><ol>${run.join("")}</ol></li>`); else out.push(...run); run = []; };
  for (const i of m.items) { if (slugOf.has(i)) { flush(); out.push(row(i)); } else run.push(row(i)); }
  flush();
  const rows = out.join("");
  const topics = [...new Set(m.items.flatMap(i => i.topics))];
  const debatedItems = m.items.filter(debated);
  const desc = `Vad som sades i ${kname}s kommunfullmäktige ${dateSv(m.date)}: ${debatedItems.slice(0, 3).map(itemTitle).join(", ")}. ${spk.length} talare.`;
  const map = JSON.stringify(m.items.filter(i => slugOf.has(i)).flatMap(i => rangesOf(m, i, partsOf.get(i) ?? [])));
  const body = `<div class="wrap">
${crumbs([["Kommuner", "/kommuner/"], [kname, `/kommun/${m.kommun.slug}/`], [dateSv(m.date), null]])}
<div class="meeting-top">
<div class="head">
<h1>Kommunfullmäktige i ${esc(kname)}, <span class="nw">${dateSv(m.date)}</span></h1>
<ul class="facts"><li><strong>${m.items.length}</strong> punkter</li><li><strong>${debatedItems.length}</strong> med debatt</li><li><strong>${spk.length}</strong> talare</li><li><strong>${nb(minutes(m.durationSec))}</strong> inspelning</li></ul>
</div>
<div class="read">${NOTE(m)}</div>
</div>
${timeline(m)}
<section aria-labelledby="ag"><h2 id="ag" class="sr">Dagordning</h2><ol class="agenda">${rows}</ol></section>
${topics.length ? `<section class="section"><h2>Ämnen på mötet</h2>${topicChips(topics)}</section>` : ""}
<script type="application/json" id="items">${map.replace(/</g, "\\u003c")}</script>
</div>`;
  put(meetingPath(m), page({
    path: meetingPath(m), title: `Kommunfullmäktige i ${kname}, ${dateSv(m.date)}`, description: desc, body, section: "/kommuner/",
    jsonld: { "@context": "https://schema.org", "@type": "Event", name: `Kommunfullmäktige i ${kname}`, startDate: m.date, location: { "@type": "Place", name: `${kname} kommun` }, recordedIn: { "@type": "VideoObject", url: m.source.page } },
  }));
}

// ---------- kommun page ----------
function windSection(code: string, ms: Meeting[]): string {
  const c = windCounts(code);
  if (!c) return "";
  const list = wind[code].projects.filter(p => WIND_ORDER.includes(p.status) && (p.status !== "Tillståndsansökan avslagen" || (p.decided ?? "") >= REFUSED_SINCE))
    .sort((a, b) => WIND_ORDER.indexOf(a.status) - WIND_ORDER.indexOf(b.status) || (b.decided ?? b.applied ?? "").localeCompare(a.decided ?? a.applied ?? ""));
  if (!list.length && !c.verk) return "";
  const debates = ms.flatMap(m => m.items.filter(i => i.topics.includes("vindkraft") && debated(i)).map(i => ({ m, i })));
  const SHOW = 12;
  return `<section class="section" id="vindkraft"><h2>Vindkraft</h2>
<p class="sub">${windSummary(c)}</p>
${list.length ? `<ul class="list">${list.slice(0, SHOW).map(p => `<li><span>${esc(p.name)}${p.developer && !/ej registrerad|saknas/i.test(p.developer) ? ` <span class="muted">· ${esc(p.developer.trim())}</span>` : ""}</span><span class="r">${WIND_LABEL[p.status]}${p.status === "Tillståndsansökan avslagen" && p.decided ? ` ${p.decided.slice(0, 4)}` : ""}${p.turbines ? ` · ${plural(p.turbines, "verk", "verk")}` : ""}</span></li>`).join("")}</ul>${list.length > SHOW ? `<p class="small muted">Och ${list.length - SHOW} till.</p>` : ""}` : ""}
${debates.length ? `<p>Vindkraft i fullmäktige: ${debates.map(({ m, i }) => `<a href="${itemPath(m, i)}">${esc(itemLabel(i))}</a> (${dateSv(m.date)})`).join(", ")}.</p>` : ""}
<p class="small muted">${windSource()} <a href="/amne/vindkraft/">Vindkraft i alla kommuner</a>.</p>
</section>`;
}
function seatsHtml(code: string): string {
  const list = members[code]?.people.filter(p => p.role === "ledamot") ?? [];
  if (!list.length) return "";
  const by = new Map<string, { n: number; name: string }>();
  for (const p of list) by.set(p.party, { n: (by.get(p.party)?.n ?? 0) + 1, name: p.partyName });
  // Left to right as the blocs sit (V to SD), local parties after, so the bar reads politically, not by size.
  const sorted = [...by].sort((a, b) => order(a[0]) - order(b[0]) || b[1].n - a[1].n);
  return `<section class="section grow"><h2>Mandat 2026–2030</h2>
<div class="seats" role="img" aria-label="${esc(sorted.map(([p, v]) => `${partyName(p, v.name)} ${v.n}`).join(", "))}">${sorted.map(([p, v]) => `<span data-party="${partyKey(p)}" style="--w:${(v.n / list.length).toFixed(4)}" title="${esc(partyName(p, v.name))}: ${v.n}"></span>`).join("")}</div>
<ul class="legend">${sorted.map(([p, v]) => `<li>${party(p, v.name)} ${esc(partyName(p, v.name))} <span class="muted">${v.n}</span></li>`).join("")}</ul>
<p class="small muted more">${list.length} ledamöter. Källa: Valmyndigheten.</p></section>`;
}

function kommunPage(code: string, ms: Meeting[]) {
  const k = ms[0].kommun; const kname = shortKommun(k.name);
  const ppl = [...people.values()].filter(p => p.kommun.code === code && listed(p)).sort((a, b) => b.seconds - a.seconds);
  const topicCount = new Map<string, number>();
  for (const m of ms) for (const i of m.items) if (debated(i)) for (const t of i.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const longest = Math.max(1, ...ppl.map(p => p.seconds));
  const body = `<div class="wrap">
${crumbs([["Kommuner", "/kommuner/"], [kname, null]])}
<div class="head"><h1>${esc(kname)}s kommunfullmäktige</h1>
<p class="sub">${ms.length === 1 ? "1 möte utskrivet" : `${ms.length} möten utskrivna`} · ${nb(`${ppl.length} talare`)}</p></div>
<section class="section"><h2>Möten</h2><div class="grid">${ms.map(m => meetingCard(m, true)).join("")}</div></section>
${ppl.length ? `<section class="section grow"><h2>Talare</h2><p class="small muted">Talartid på mötena här, längst först.</p><ol class="rank">${ppl.slice(0, 25).map((p, k) => `<li><a href="${personPath(p.kommun.slug, p.name)}"><span class="who"><span class="nm">${esc(p.name)}</span>${party(p.party, p.partyName)}</span><span class="bar"><span data-party="${partyKey(p.party)}" style="--w:${(p.seconds / longest).toFixed(3)};--i:${k}"></span></span><span class="v">${nb(span(p.seconds))}</span></a></li>`).join("")}</ol>${ppl.length > 25 ? `<details class="more"><summary><span class="open">Visa alla ${ppl.length} talare</span><span class="close">Visa färre</span></summary><ul class="list">${ppl.slice(25).map(p => `<li><span><a href="${personPath(k.slug, p.name)}">${esc(p.name)}</a> ${party(p.party, p.partyName)}</span><span class="r">${nb(plural(p.said.length, "inlägg", "inlägg"))} · ${nb(minutes(p.seconds))}</span></li>`).join("")}</ul></details>` : ""}</section>` : ""}
${topicCount.size ? `<section class="section"><h2>Ämnen</h2><ul class="chips big">${[...topicCount].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li><a class="chip" href="/amne/${t}/">${esc(topicLabel.get(t))} <span class="n">${n}</span></a></li>`).join("")}</ul></section>` : ""}
${windSection(code, ms)}
${seatsHtml(code)}
</div>`;
  put(`/kommun/${k.slug}/`, page({ path: `/kommun/${k.slug}/`, title: `${kname}s kommunfullmäktige`, description: `Vad som sägs i ${kname}s kommunfullmäktige: möten, talare och ämnen, med text från inspelningarna.`, body, section: "/kommuner/" }));
}

// ---------- person page ----------
const SHOW_QUOTES = 20;
/** A long list of quotes: the first rows shown, the rest one tap away. */
function quoteList(rows: string[], more: string): string {
  if (!rows.length) return "";
  return `<div class="quotes">${rows.slice(0, SHOW_QUOTES).join("")}${rows.length > SHOW_QUOTES ? `<details class="more"><summary><span class="open">${esc(more)} (${rows.length - SHOW_QUOTES})</span><span class="close">Visa färre</span></summary>${rows.slice(SHOW_QUOTES).join("")}</details>` : ""}</div>`;
}
function personPage(p: typeof people extends Map<any, infer V> ? V : never) {
  const kname = shortKommun(p.kommun.name);
  const path = personPath(p.kommun.slug, p.name);
  const role = p.role === "ledamot" ? `Ledamot i kommunfullmäktige 2026–2030` : p.role === "ersättare" ? `Ersättare i kommunfullmäktige 2026–2030` : "";
  const topicCount = new Map<string, number>();
  for (const s of p.said) for (const t of s.item.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const said = [...p.said].sort((a, b) => b.m.date.localeCompare(a.m.date) || a.turn.start - b.turn.start);
  const perMeeting = new Map<string, { m: Meeting; s: number; n: number }>();
  for (const s of p.said) { const v = perMeeting.get(s.m.id) ?? { m: s.m, s: 0, n: 0 }; v.s += dur(s.turn); v.n++; perMeeting.set(s.m.id, v); }
  const pm = [...perMeeting.values()].sort((a, b) => b.m.date.localeCompare(a.m.date));
  const longest = Math.max(1, ...pm.map(v => v.s));
  // Desktop (design review pass 3, E1): the bars and topics in a rail beside the quotes; phone order as before.
  const body = `<div class="wrap read">
${crumbs([["Kommuner", "/kommuner/"], [kname, `/kommun/${p.kommun.slug}/`], [p.name, null]])}
<div class="item-body">
<div class="item-head">
<div class="head" data-pagefind-body>
<div hidden data-pagefind-ignore><span data-pagefind-filter="Kommun">${esc(kname)}</span>${p.party ? `<span data-pagefind-filter="Parti">${esc(partyName(p.party, p.partyName))}</span>` : ""}</div>
<div class="person-head"><h1>${esc(p.name)}</h1>${party(p.party, p.partyName)}</div>
<p class="sub">${p.party ? esc(partyName(p.party, p.partyName)) + ", " : ""}${esc(kname)}${role ? `. ${role}.` : ""}</p>
<ul class="facts"><li><strong>${p.said.length}</strong> inlägg</li><li><strong>${nb(minutes(p.seconds))}</strong> talartid</li><li><strong>${pm.length}</strong> ${pm.length === 1 ? "möte" : "möten"}</li></ul>
</div>
</div>
<div class="rail">
${pm.length > 1
  ? `<section class="grow gap" aria-labelledby="ps"><h2 id="ps" class="sr h-label">Talartid per möte</h2><ol class="rank">${pm.map((v, k) => `<li><a href="${meetingPath(v.m)}"><span class="nm">${nb(dateSv(v.m.date))}</span><span class="bar"><span data-party="${partyKey(p.party)}" style="--w:${(v.s / longest).toFixed(3)};--i:${k}"></span></span><span class="v">${nb(span(v.s))}</span></a></li>`).join("")}</ol></section>`
  // One meeting so far: a chart of one bar says nothing, so show that meeting's speeches in order, each sized by its length.
  : `<section class="grow gap" aria-labelledby="ps"><h2 id="ps" class="h-label">Inläggen ${nb(dateSv(pm[0].m.date))}</h2><ol class="rank">${said.map((s, k) => `<li><a href="${turnUrl(s.m, s.item, s.turn)}"><span class="nm">${s.item.n ? `§ ${esc(s.item.n)} · ` : ""}${clock(s.turn.start)}</span><span class="bar"><span data-party="${partyKey(p.party)}" style="--w:${(dur(s.turn) / Math.max(1, ...said.map(x => dur(x.turn)))).toFixed(3)};--i:${k}"></span></span><span class="v">${nb(span(dur(s.turn)))}</span></a></li>`).join("")}</ol></section>`}
${topicCount.size ? `<section class="gap" aria-labelledby="pt"><h2 id="pt" class="sr h-label">Ämnen</h2>${topicChips([...topicCount].sort((a, b) => b[1] - a[1]).map(([t]) => t))}</section>` : ""}
</div>
<div class="column">
<h2>Inlägg</h2>
${quoteList(said.map(s => `<div class="quote"><div class="src"><a href="${turnUrl(s.m, s.item, s.turn)}">${nb(dateSv(s.m.date))} · ${esc(itemLabel(s.item))}</a> <span class="t">${clock(s.turn.start)}</span></div><p>${esc(excerpt(skipGreeting(s.turn.text), 60))}</p></div>`), "Visa fler inlägg")}
<p class="small muted">Maskinellt utskrivet. Hela inläggen finns på punkternas sidor.</p>
</div>
</div>
</div>`;
  put(path, page({ path, title: `${p.name}${p.party ? ` (${p.party})` : ""}, ${kname}`, description: `Vad ${p.name}${p.party ? ` (${p.party})` : ""} har sagt i ${kname}s kommunfullmäktige: ${plural(p.said.length, "inlägg", "inlägg")}.`, body, section: "/kommuner/" }));
}

// ---------- topic pages ----------
/** Topic pages without kommun bars (no debate yet, or debates in one kommun only): built again with the other topics' bars. */
const railless = new Set<string>();
function topicPage(slug: string, counts?: Map<string, number>) {
  const label = topicLabel.get(slug)!;
  const hits: { m: Meeting; i: Item }[] = [];
  for (const m of meetings) for (const i of m.items) if (i.topics.includes(slug) && debated(i)) hits.push({ m, i });
  const extra = slug === "vindkraft" ? windBlock() : "";
  const after = slug === "vindkraft" ? windKommuner() : "";
  const perK = new Map<string, { name: string; slug: string; n: number }>();
  for (const { m } of hits) { const v = perK.get(m.kommun.code) ?? { name: shortKommun(m.kommun.name), slug: m.kommun.slug, n: 0 }; v.n++; perK.set(m.kommun.code, v); }
  const ranked = [...perK.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "sv"));
  const top = ranked[0]?.n ?? 1;
  const rank = ranked.length > 1 ? `<section class="grow gap" aria-labelledby="pk"><h2 id="pk">Debatter per kommun</h2><ol class="rank">${ranked.slice(0, 12).map((v, k) => `<li><a href="/kommun/${v.slug}/"><span class="nm">${esc(v.name)}</span><span class="bar"><span style="--w:${(v.n / top).toFixed(3)};--i:${k}"></span></span><span class="v">${nf.format(v.n)}</span></a></li>`).join("")}</ol>${ranked.length > 12 ? `<p class="small muted">Och ${plural(ranked.length - 12, "kommun", "kommuner")} till.</p>` : ""}</section>` : "";
  // Desktop (design review pass 3, E1): the kommun bars in a rail beside the quotes. Before a topic's first debate the
  // rail holds the other topics' bars, after the message in the source so that a phone reads the message first. With
  // debates in one kommun only there are no kommun bars, so a desktop gets the other topics' bars too (a phone, as before,
  // does not). Those pages are built again once every topic's count is known.
  if (!rank && !counts) railless.add(slug);
  const others = !rank && counts ? otherTopics(counts, slug) : "";
  const body = `<div class="wrap read">
${crumbs([["Ämnen", "/amne/"], [label, null]])}
<div class="item-body${rank || others ? "" : " solo"}">
<div class="item-head">
<div class="head"><h1>${esc(label)}</h1>${hits.length ? `<p class="sub">${plural(hits.length, "debatt", "debatter")} i ${plural(perK.size, "kommun", "kommuner")}</p>` : ""}</div>
${extra}
</div>
${rank ? `<div class="rail">${rank}</div>` : ""}
<div class="column">
${hits.length ? `<h2>Vad som sades</h2>${quoteList(hits.map(({ m, i }) => topicQuote(m, i, slug)), "Visa fler debatter")}` : `<p class="empty">Inga debatter om ${esc(label.toLowerCase())} än. Talarlistan lägger till nya möten varje vecka. Vill du få veta när ämnet tas upp, <a href="/bevakning/">läs om bevakning</a>.</p>`}
${after}
</div>
${others ? `<div class="rail${hits.length ? " related" : ""}">${others}</div>` : ""}
</div>
</div>`;
  const path = `/amne/${slug}/`;
  if (!hits.length) noIndex.add(path);
  put(path, page({ path, title: `${label} i kommunfullmäktige`, description: `Debatter om ${label.toLowerCase()} i Sveriges kommunfullmäktige, med vad politikerna sa.`, body, section: "/amne/", noindex: !hits.length }));
  return hits.length;
}
/** The best turn for a topic in one debate, and the quote from it. */
function topicPick(m: Meeting, i: Item, slug: string) {
  const ts = speakingTurns(i);
  const topic = TOPICS.find(t => t.slug === slug)!;
  const re = topic.text ?? topic.title;
  const all = new RegExp(re.source, re.flags.includes("u") ? "giu" : "gi");
  const count = (t: Turn) => t.text.match(all)?.length ?? 0;
  // The named speech where the topic comes up the most, shown around its first mention; otherwise the
  // first real speech, after its courtesies.
  const best = [...ts].sort((a, b) => count(b) - count(a))[0];
  const unnamed = speechTurns(i).filter(t => !t.speaker).sort((a, b) => count(b) - count(a))[0];
  const pick = best && count(best) > 0 ? best : unnamed && count(unnamed) > 0 ? unnamed : ts.find(t => words(t.text) > 25) ?? ts[0];
  const quote = pick ? (count(pick) > 0 ? kwic(pick.text, re) : esc(excerpt(skipGreeting(pick.text), 45))) : null;
  return { ts, pick, quote, count };
}
/** One debate on a topic: where it was, and the named speech where the topic comes up the most. */
function topicQuote(m: Meeting, i: Item, slug: string): string {
  const { ts, pick, quote, count } = topicPick(m, i, slug);
  const sp = pick?.speaker ? m.speakers[pick.speaker] : null;
  // Everyone else who said it, once each, linked to where they said it.
  const seen = new Set([pick?.speaker]);
  const others = ts.filter(t => t !== pick && count(t) > 0 && !seen.has(t.speaker) && seen.add(t.speaker)).map(t => {
    const o = m.speakers[t.speaker!];
    return `<a href="${turnUrl(m, i, t)}">${esc(o.name)}</a>${o.party ? ` (${esc(o.party)})` : ""}`;
  });
  const nSpeeches = speechTurns(i).length;
  return `<div class="quote"><div class="src"><a href="${itemPath(m, i)}">${esc(shortKommun(m.kommun.name))}, ${nb(dateSv(m.date))} · ${esc(itemLabel(i))}</a> · ${nb(plural(nSpeeches, "inlägg", "inlägg"))}</div>${pick && quote ? `<p><a class="who${sp ? "" : " unnamed"}" href="${turnUrl(m, i, pick)}">${sp ? esc(sp.name) : "Talare utan namn"}</a>${sp ? " " + party(sp.party, sp.partyName) : ""} <span class="t">${clock(pick.start)}</span>: ${quote}</p>` : ""}${others.length ? `<p class="also">Tog också upp det: ${others.join(", ")}.</p>` : ""}</div>`;
}

// ---------- the example alert on /bevakning/ ----------
// Pinned: a debate where parties disagree about a named wind park, quoted verbatim from the transcript.
// Each quote is checked against the speaker's own text at build time and left out if it is not there.
const MAIL_PIN = { meeting: "katrineholm-2026-11-16", item: "5", quotes: [
  { who: "Eva Callhammar", text: "Vi säger nej till den planerade vindkraftsparken i Ramsjöhult" },
  { who: "Tony Rosendahl", text: "Och det är också av stor vikt, vill jag poängtera, att vindkraften, där den byggs ut, också förenas med lokal nytta." },
] };
function windMail(): string {
  const m = meetings.find(x => x.id === MAIL_PIN.meeting);
  const i = m?.items.find(x => x.n === MAIL_PIN.item);
  if (!m || !i || !slugOf.has(i)) { console.warn("bevakning: the pinned example is missing; no example shown"); return ""; }
  const topic = TOPICS.find(t => t.slug === "vindkraft")!;
  const re = new RegExp((topic.text ?? topic.title).source, "iu");
  const mentions = speechTurns(i).filter(t => re.test(t.text));
  const parties = [...new Set(mentions.map(t => m.speakers[t.speaker ?? ""]?.party).filter(Boolean) as string[])].sort((a, b) => order(a) - order(b));
  // The words the alert matched are marked, as they would be in the real mail; the hits run in the meeting's order.
  const word = new RegExp((topic.text ?? topic.title).source, "giu");
  const hits = MAIL_PIN.quotes.map(q => {
    const t = speakingTurns(i).find(t => m.speakers[t.speaker!]?.name === q.who && t.text.includes(q.text));
    if (!t) { console.warn(`bevakning: pinned quote not found for ${q.who}`); return null; }
    const sp = m.speakers[t.speaker!];
    const end = /[.!?]$/.test(q.text) ? "" : " …";
    return { t, html: `<div class="src"><b>${esc(sp.name)}</b> ${party(sp.party, sp.partyName)} <a href="${turnUrl(m, i, t)}" aria-label="${esc(`Inlägget vid ${clock(t.start)} i inspelningen`)}">${clock(t.start)}</a></div><p>”${esc(q.text).replace(word, w => `<mark>${w}</mark>`)}${end}”</p>` };
  }).filter(h => h !== null).sort((a, b) => a.t.start - b.t.start).map((h, k) => `<div class="hit" style="--i:${k}">${h.html}</div>`);
  if (!hits.length) return "";
  const kname = shortKommun(m.kommun.name);
  const day = dateSv(m.date).replace(/ \d{4}$/, "");
  return `<article class="mail" data-demo aria-label="Exempel på ett larm">
<header><span>Från: <b>Talarlistan</b></span><span>Ämne: <b>Vindkraft i ${esc(kname)}: ${plural(mentions.length, "inlägg", "inlägg")} i fullmäktige ${esc(day)}</b></span></header>
<div class="body">
<p>Vindkraft nämndes under ${esc(itemLabel(i))}.${parties.length ? ` Partier som tog upp det: ${parties.map(p => esc(p)).join(", ")}.` : ""}</p>
${hits.join("\n")}
<a href="${itemPath(m, i)}">Läs hela debatten</a>
</div>
</article>`;
}
function windBlock(): string {
  return `<div class="note"><p><strong>Kommunerna avgör.</strong> Ett vindkraftsprojekt får bara tillstånd om kommunen tillstyrker det (miljöbalken 16 kap. 4 §). Under 2025 sa kommunerna nej till 43 av de 46 projekt de tog ställning till, enligt <a href="https://mb.cision.com/Public/155/4317738/84b17ae511624e72.pdf">Westander Klimat och Energis genomgång</a> från februari 2026. Här syns vad som sägs när frågan tas upp i fullmäktige. <a href="/bevakning/">Bevakning för projektörer</a>.</p></div>`;
}
function windKommuner(): string {
  const rows = Object.keys(wind).map(code => ({ code, k: kommuner.find(k => k.code === code), c: windCounts(code)! }))
    .filter(r => r.k && r.c.samrad + r.c.inne + r.c.overklagad > 0)
    .sort((a, b) => (b.c.samrad + b.c.inne + b.c.overklagad) - (a.c.samrad + a.c.inne + a.c.overklagad) || a.k!.name.localeCompare(b.k!.name, "sv"));
  if (!rows.length) return "";
  const covered = new Set(meetings.map(m => m.kommun.code));
  const li = (r: (typeof rows)[number]) => `<li><span>${covered.has(r.code) ? `<a href="/kommun/${kSlug(r.code)}/#vindkraft">${esc(r.k!.name)}</a>` : esc(r.k!.name)}</span><span class="r">${windSummary(r.c)}</span></li>`;
  const TOP = 25;
  return `<section class="section"><h2>Var projekten finns</h2>
<p class="small muted">${rows.length} kommuner har vindkraftsprojekt i samråd, med ansökan inne eller överklagade. Länkade kommuner har fullmäktige på Talarlistan. ${windSource()}</p>
<ul class="list">${rows.slice(0, TOP).map(li).join("")}</ul>
${rows.length > TOP ? `<details class="more"><summary><span class="open">Visa alla ${rows.length} kommuner</span><span class="close">Visa färre</span></summary><ul class="list">${rows.slice(TOP).map(li).join("")}</ul></details>` : ""}
</section>`;
}

// ---------- index pages ----------
const count = (n: number) => `<b class="count" data-to="${n}"><span class="ghost" aria-hidden="true">${nf.format(n)}</span><span class="val">${nf.format(n)}</span></b>`;
/** The newest debate worth showing: the most debated item of the newest meeting that has one with 4 or more speeches. */
function latestStrip(): string {
  for (const m of meetings) {
    const i = [...m.items].filter(x => slugOf.has(x) && !x.procedural).sort((a, b) => speechTurns(b).length - speechTurns(a).length)[0];
    if (!i || speechTurns(i).filter(t => t.speaker).length < 4) continue;
    const ts = speechTurns(i);
    // The picture shows who had the floor: named speeches of 15 seconds or more, in order (the chair's
    // reading and split-off seconds stay on the debate's own page). A phone shows the first four.
    const rows = ts.filter(t => t.speaker && dur(t) >= 15);
    const MAX = 8;
    const named = ts.filter(t => t.speaker && words(t.text) > 40);
    const q = named.find(t => /[.!?]/.test(skipGreeting(t.text))) ?? named[0];
    const qsp = q?.speaker ? m.speakers[q.speaker] : null;
    return `<section class="strip latest grow" data-demo aria-labelledby="latest-h">
<h2 id="latest-h">Senast i fullmäktige</h2>
<p class="ctx"><a href="${itemPath(m, i)}">${esc(itemTitle(i))}</a><span class="when">${esc(shortKommun(m.kommun.name))}, ${nb(dateSv(m.date))} · ${nb(plural(ts.length, "inlägg", "inlägg"))}</span></p>
<ol>${stripRows(m, rows, t => turnUrl(m, i, t), MAX)}</ol>
<p class="rest"><a href="${itemPath(m, i)}">Alla ${nb(plural(ts.length, "inlägg", "inlägg"))} i debatten</a></p>
${q && qsp ? `<blockquote><p>”${esc(excerpt(skipGreeting(q.text), 32))}”</p><footer>${esc(qsp.name)} ${party(qsp.party, qsp.partyName)} · <a href="${turnUrl(m, i, q)}">Läs inlägget</a></footer></blockquote>` : ""}
</section>`;
  }
  return "";
}
function homePage(nTurns: number, nKommuner: number) {
  const topicCount = new Map<string, number>();
  for (const m of meetings) for (const i of m.items) if (debated(i)) for (const t of i.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const body = `<div class="wrap">
<section class="hero">
<div class="intro">
<h1>Vad sades i fullmäktige?</h1>
<p class="lead">Debatterna i Sveriges kommunfullmäktige, sökbara: vem som sa vad, i vilken fråga, med tid i kommunens inspelning.</p>
<form class="search" action="/sok/" method="get" role="search"><label class="sr" for="q">Sök i debatterna</label><input id="q" name="q" type="search" placeholder="Sök på ord, frågor eller namn" autocomplete="off"><button class="btn" type="submit">Sök</button></form>
</div>
${latestStrip()}
<ul class="stats"><li>${count(meetings.length)} möten</li><li>${count(nKommuner)} kommuner</li><li>${count(nTurns)} inlägg</li></ul>
<section class="recent grow" aria-labelledby="recent-h"><h2 id="recent-h">Senaste mötena</h2><ul class="list">${meetings.slice(0, 3).map(meetingRow).join("")}</ul>
<p class="more"><a href="/moten/">Alla möten</a></p></section>
</section>
<section class="section"><h2>Ämnen</h2><ul class="chips big">${[...topicCount].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li><a class="chip" href="/amne/${t}/">${esc(topicLabel.get(t))} <span class="n">${n}</span></a></li>`).join("")}</ul></section>
<div class="pair">
<section class="section"><h2>Så fungerar det</h2>
<p>Kommunerna sänder sina fullmäktigemöten på webben. Talarlistan hämtar inspelningarna och skriver ut vad som sägs med maskinell taligenkänning. Namnen kommer från fullmäktiges talarsystem, eller från ordförandens ord när ordet lämnas över. Varje inlägg har en tid, så att du kan lyssna på originalet.</p>
<p class="more"><a href="/om/">Mer om metoden och vad den inte klarar</a></p></section>
<section class="section"><h2>För organisationer</h2>
<p>Följer du en fråga i många kommuner? Vi bevakar debatterna och mejlar dig inom en vecka efter mötet: vem som sa vad, med länk till debatten.</p>
<p class="more"><a href="/bevakning/">Läs om bevakning</a></p></section>
</div>
</div>`;
  put("/", page({ path: "/", title: SITE.name, description: "Sök i vad som sägs i Sveriges kommunfullmäktige. Vem sa vad, i vilken fråga, med länk till inspelningen.", body, jsonld: { "@context": "https://schema.org", "@type": "WebSite", name: SITE.name, url: SITE.url, potentialAction: { "@type": "SearchAction", target: `${SITE.url}/sok/?q={q}`, "query-input": "required name=q" } } }));
}

/** A meeting as a list row: where, when, how many items were debated, and its speaking time per party (as the cards
 *  show it), so a list shows who talked, not only when. On /moten/ and under the figures on the home page. */
function meetingRow(m: Meeting): string {
  const n = m.items.filter(debated).length;
  return `<li><span><a href="${meetingPath(m)}">${esc(shortKommun(m.kommun.name))}</a></span><span class="r">${nb(dateSv(m.date))} · ${nb(plural(n, "debatterad punkt", "debatterade punkter"))}</span>${shareBar(m, m.items.flatMap(i => i.turns), "Talartid per parti")}</li>`;
}
function meetingsPage() {
  const body = `<div class="wrap read">
<div class="head top-gap"><h1>Alla möten</h1><p class="sub">${plural(meetings.length, "möte", "möten")}, det senaste först.</p></div>
<ul class="list cols grow">${meetings.map(meetingRow).join("")}</ul>
</div>`;
  put("/moten/", page({ path: "/moten/", title: "Alla möten", description: "Alla kommunfullmäktigemöten på Talarlistan, det senaste först.", body }));
}

function kommunerPage(byCode: Map<string, Meeting[]>) {
  const lans = [...new Set(kommuner.map(k => k.lan))].sort((a, b) => a.localeCompare(b, "sv"));
  const covered = kommuner.filter(k => byCode.has(k.code)).sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const body = `<div class="wrap">
<div class="head top-gap"><h1>Kommuner</h1><p class="sub">${byCode.size} av 290 kommuner är med. Fler läggs till varje vecka.</p></div>
<section class="section"><h2>Med på Talarlistan</h2><ul class="chips big">${covered.map(k => { const ms = byCode.get(k.code)!; return `<li><a class="chip" href="/kommun/${kSlug(k.code)}/">${esc(k.name)} <span class="n">${ms.length}</span></a></li>`; }).join("")}</ul>
<p class="small muted more">Saknas din kommun? <a href="mailto:${CONTACT}?subject=${encodeURIComponent("Lägg till en kommun")}">Skriv till oss</a>, så lägger vi till den om inspelningarna går att hämta.</p></section>
<section class="section grow" aria-labelledby="lan-h"><h2 id="lan-h">Täckning per län</h2><ol class="rank">${lans.map((lan, k) => { const all = kommuner.filter(x => x.lan === lan); const cov = all.filter(x => byCode.has(x.code)).length; return `<li><span class="row"><span class="nm">${esc(lan)}</span><span class="bar">${cov ? `<span style="--w:${(cov / Math.max(1, all.length)).toFixed(3)};--i:${k}"></span>` : ""}</span><span class="v">${cov} av ${all.length}</span></span></li>`; }).join("")}</ol></section>
<section class="section"><h2>Alla kommuner efter län</h2>
<div class="lans">${lans.map(lan => `<details class="more"><summary><span class="open">${esc(lan)} (${kommuner.filter(k => k.lan === lan).filter(k => byCode.has(k.code)).length} av ${kommuner.filter(k => k.lan === lan).length})</span><span class="close">${esc(lan)}</span></summary><ul class="list">${kommuner.filter(k => k.lan === lan).sort((a, b) => a.name.localeCompare(b.name, "sv")).map(k => {
    const ms = byCode.get(k.code);
    return `<li>${ms ? `<a href="/kommun/${kSlug(k.code)}/">${esc(k.name)}</a>` : `<span class="muted">${esc(k.name)}</span>`}<span class="r">${ms ? `${plural(ms.length, "möte", "möten")}, senast ${nb(dateSv(ms[0].date))}` : "Inte med än"}</span></li>`;
  }).join("")}</ul></details>`).join("")}</div>
</section>
</div>`;
  put("/kommuner/", page({ path: "/kommuner/", title: "Kommuner", description: "Alla Sveriges 290 kommuner och vilka fullmäktigemöten som finns på Talarlistan.", body, section: "/kommuner/" }));
}

/** The most debated topics as ranked bars, for a topic page that has no debate yet or no kommun bars. */
function otherTopics(counts: Map<string, number>, skip: string): string {
  const has = TOPICS.map(t => ({ t, n: counts.get(t.slug) ?? 0 })).filter(v => v.n > 0 && v.t.slug !== skip).sort((a, b) => b.n - a.n).slice(0, 6);
  const top = Math.max(1, ...has.map(v => v.n));
  return has.length ? `<section class="grow gap" aria-labelledby="else-h"><h2 id="else-h" class="h-label">Debatterade punkter i andra ämnen</h2><ol class="rank">${has.map((v, k) => `<li><a href="/amne/${v.t.slug}/"><span class="nm">${esc(v.t.label)}</span><span class="bar"><span style="--w:${(v.n / top).toFixed(3)};--i:${k}"></span></span><span class="v">${nf.format(v.n)}</span></a></li>`).join("")}</ol></section>` : "";
}

function topicsIndex(counts: Map<string, number>) {
  const body = `<div class="wrap read">
<div class="head top-gap"><h1>Ämnen</h1><p class="sub">Debatterade punkter per ämne, flest först.</p></div>
${(() => {
  // The topics as ranked bars: what the fullmäktige spend their debates on. Topics without a debate yet are named under them.
  const has = TOPICS.map(t => ({ t, n: counts.get(t.slug) ?? 0 })).filter(v => v.n > 0).sort((a, b) => b.n - a.n);
  const none = TOPICS.filter(t => !(counts.get(t.slug) ?? 0));
  const top = Math.max(1, ...has.map(v => v.n));
  return `<section class="grow gap wide"><h2 class="sr">Debatter per ämne</h2><ol class="rank cols">${has.map((v, k) => `<li><a href="/amne/${v.t.slug}/"><span class="nm">${esc(v.t.label)}</span><span class="bar"><span style="--w:${(v.n / top).toFixed(3)};--i:${k}"></span></span><span class="v">${nf.format(v.n)}</span></a></li>`).join("")}</ol>${none.length ? `<p class="small muted">Inga debatter än: ${none.map(t => esc(t.label)).join(", ")}.</p>` : ""}</section>`;
})()}
</div>`;
  put("/amne/", page({ path: "/amne/", title: "Ämnen", description: "Debatter i kommunfullmäktige sorterade efter ämne: budget, skola, bostäder, vindkraft och mer.", body, section: "/amne/" }));
}

/** The topics of debated items, most debated first, as chips with counts (/sok/'s start panel and the 404). */
function topicCountChips(): string {
  const topicCount = new Map<string, number>();
  for (const m of meetings) for (const i of m.items) if (debated(i)) for (const t of i.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  return `<ul class="chips big">${[...topicCount].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li><a class="chip" href="/amne/${t}/">${esc(topicLabel.get(t))} <span class="n">${n}</span></a></li>`).join("")}</ul>`;
}

function searchPage(byCode: Map<string, Meeting[]>) {
  // Every kommun with its page, or null when it is not covered yet: app.js says so above the hits when the query names
  // one (cold-user round, 2026-12-03: "Ånge" gave 97 hits from other kommuner and never said Ånge is not covered).
  const list = kommuner.map(k => [k.name, byCode.has(k.code) ? `/kommun/${kSlug(k.code)}/` : null]);
  // Before a query, ways in where the results will be: searches to try, the latest meetings, the topics (design review
  // pass 5, B10: the empty page was a field over 70% blank ground at 1920 × 1080). The style sheet hides them once Pagefind
  // shows its results, and the wrapper keeps the window's height, so the footer never moves.
  const tries = ["budget", "vindkraft", "skola", "äldreomsorg", "bostäder"];
  const start = `<section class="search-start" aria-label="Förslag">
<div><h2>Prova</h2><ul class="chips big">${tries.map(q => `<li><a class="chip" href="/sok/?q=${encodeURIComponent(q)}">${q}</a></li>`).join("")}</ul>
<h2>Senast debatterat</h2><ul class="list">${meetings.slice(0, 5).map(meetingRow).join("")}</ul></div>
<div><h2>Ämnen</h2>${topicCountChips()}</div>
</section>`;
  const body = `<div class="wrap read">
<div class="head top-gap"><h1>Sök i debatterna</h1><p class="sub">Sök på ord, frågor eller namn. Filtrera på kommun, ämne och parti.</p></div>
<div class="search-wrap"><div id="search" data-kommuner="${esc(JSON.stringify(list))}"></div>
${start}</div>
<noscript><p>Sökningen behöver JavaScript. Bläddra bland <a href="/kommuner/">kommunerna</a>, <a href="/amne/">ämnena</a> eller <a href="/moten/">alla möten</a> i stället.</p></noscript>
</div>`;
  put("/sok/", page({
    path: "/sok/", title: "Sök", description: "Sök i vad som sägs i Sveriges kommunfullmäktige.", body, section: "/sok/", noindex: true,
    head: `<link rel="stylesheet" href="/pagefind/pagefind-ui.css"><link rel="modulepreload" href="/pagefind/pagefind.js">`,
    scripts: `<script src="/pagefind/pagefind-ui.js"></script>`,
  }));
}

// Desktop (design review pass 3, E1): the text in a reading column and its sections in a rail beside it that stays in
// view. Every h2 gets an id for the rail; the ones other pages link to (/om/#namn, /integritet/#rattelse) keep theirs.
// The rail is an <aside>, not a <nav>: the empty-side checks (Qa.ts, the review's emptySide()) skip every <nav> as the
// site's own chrome, so a <nav> rail could never count as filling the side. A phone reads the text as before.
function prose(path: string, title: string, description: string, html: string, section?: string) {
  const toc: [string, string][] = [];
  const used = new Set<string>();
  const text = html.replace(/<h2(?: id="([^"]*)")?>([^<]*)<\/h2>/g, (_, id: string | undefined, label: string) => {
    const base = id || slugify(label) || "avsnitt";
    let a = base, n = 2;
    while (used.has(a)) a = `${base}-${n++}`;
    used.add(a); toc.push([a, label]);
    return `<h2 id="${a}">${label}</h2>`;
  });
  const rail = toc.length > 1 ? `<aside class="rail toc" aria-labelledby="toc-h"><h2 id="toc-h" class="h-label">På den här sidan</h2><ol>${toc.map(([a, label]) => `<li><a href="#${a}">${label}</a></li>`).join("")}</ol></aside>` : "";
  put(path, page({ path, title, description, section, body: `<div class="wrap read prose"><div class="item-body${rail ? "" : " solo"}"><div class="item-head"><div class="head top-gap"><h1>${esc(title)}</h1></div></div>
${rail}
<div class="column">${text}</div></div></div>` }));
}

// ---------- build ----------
const byKommun = new Map<string, Meeting[]>();
for (const m of meetings) byKommun.set(m.kommun.code, [...(byKommun.get(m.kommun.code) ?? []), m]);
const nTurns = meetings.reduce((n, m) => n + m.items.reduce((k, i) => k + speakingTurns(i).length, 0), 0);
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
setStatus(`Uppdaterad ${nb(dateSv(today))} · ${nb(plural(meetings.length, "möte", "möten"))} · ${nb(plural(byKommun.size, "kommun", "kommuner"))} · ${nb(plural(nTurns, "inlägg", "inlägg"))}`);
for (const m of meetings) meetingPage(m);
for (const [code, ms] of byKommun) kommunPage(code, ms);
for (const p of people.values()) if (listed(p)) personPage(p);
const tcounts = new Map<string, number>();
for (const t of TOPICS) tcounts.set(t.slug, topicPage(t.slug));
for (const t of TOPICS) if (railless.has(t.slug)) topicPage(t.slug, tcounts);
topicsIndex(tcounts);
homePage(nTurns, byKommun.size);
meetingsPage();
kommunerPage(byKommun);
searchPage(byKommun);
prose("/om/", "Om Talarlistan", "Hur Talarlistan fungerar: inspelningar, taligenkänning, talarnamn och vad metoden inte klarar.", aboutHtml(meetings.length, byKommun.size, windMeta?.fetched ?? null), "/om/");
put("/bevakning/", page({ path: "/bevakning/", title: "Bevakning för organisationer", description: "Få veta när din fråga tas upp i ett kommunfullmäktige, med vad som sades och av vem.", body: offerBody(SITE.api, windMail()) }));
prose("/integritet/", "Integritet och rättelser", "Hur Talarlistan hanterar personuppgifter och hur du begär en rättelse.", privacyHtml());
put("/404.html", page({ path: "/404.html", title: "Sidan finns inte", description: "Sidan finns inte.", noindex: true, body: `<div class="wrap read"><div class="head top-gap"><h1>Sidan finns inte</h1><p class="sub">Den kan ha flyttats eller fått ett nytt namn.</p></div><p class="go"><a class="btn" href="/sok/">Sök i debatterna</a><a class="btn ghost" href="/">Till startsidan</a></p>
<section class="way-on" aria-label="Vägar vidare"><div><h2>Senast debatterat</h2><ul class="list">${meetings.slice(0, 5).map(meetingRow).join("")}</ul></div>
<div><h2>Ämnen</h2>${topicCountChips()}</div></section></div>` }));

// The Content-Security-Policy in vercel.json allows the one inline script by its hash; a changed script must change both.
const themeHash = `'sha256-${createHash("sha256").update(THEME_SCRIPT).digest("base64")}'`;
const vercel = readFileSync("vercel.json", "utf8");
if (vercel.includes("Content-Security-Policy") && !vercel.includes(themeHash)) { console.error(`vercel.json: the CSP lacks the theme script's hash ${themeHash}`); process.exit(1); }

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
for (const [p, html] of files) { const f = join(OUT, p); mkdirSync(dirname(f), { recursive: true }); await Bun.write(f, html); }
cpSync("site/assets", join(OUT, "assets"), { recursive: true });
const urls = [...files.keys()].map(p => p.replace(/index\.html$/, "")).filter(p => !p.includes("404") && !p.startsWith("/sok/") && !noIndex.has(p));
await Bun.write(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE.url}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
await Bun.write(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE.url}/sitemap.xml\n`);
// Which commit is live: Vercel builds from an upload without .git, so the deploy passes BUILD_COMMIT
// (bunx vercel deploy --build-env BUILD_COMMIT=$(git rev-parse HEAD)); a local build asks git.
const gitHead = () => {
  const p = Bun.spawnSync(["git", "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) return null;
  const dirty = Bun.spawnSync(["git", "status", "--porcelain", "--untracked-files=no"], { stdout: "pipe", stderr: "pipe" }).stdout.toString().trim();
  return p.stdout.toString().trim() + (dirty ? "-dirty" : "");
};
await Bun.write(join(OUT, "build.txt"), (process.env.BUILD_COMMIT || gitHead() || "unknown") + "\n");
console.log(`${files.size} pages: ${meetings.length} meetings, ${slugOf.size} debates, ${byKommun.size} kommuner, ${[...people.values()].filter(listed).length} people`);

if (!process.argv.includes("--no-search")) {
  const p = Bun.spawnSync(["bunx", "pagefind@1", "--site", OUT, "--force-language", "sv"], { stdout: "pipe", stderr: "pipe" });
  console.log(p.stdout.toString().split("\n").filter(l => /Indexed|Total|pages|Error|error/i.test(l)).slice(-6).join("\n") || p.stderr.toString().slice(-800));
  if (p.exitCode !== 0) { console.error("pagefind failed: the search would be missing"); process.exit(1); }
}
