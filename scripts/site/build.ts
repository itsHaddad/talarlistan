// Builds the static site into dist/ from data/meetings/*.json and the reference data.
// Usage: bun scripts/site/build.ts [--no-search]
import { readdirSync, mkdirSync, cpSync, existsSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { esc, page, party, partyColor, SITE } from "./html";
import { TOPICS } from "../lib/topics";
import { slugify, dateSv, clock, shortKommun } from "../lib/text";
import type { Meeting, Item, Turn } from "../build-meetings";

const OUT = "dist";
const files = new Map<string, string>();
const put = (path: string, html: string) => files.set(path.endsWith("/") ? path + "index.html" : path, html);

// ---------- data ----------
const kommuner = JSON.parse(await Bun.file("data/kommuner.json").text()) as { code: string; name: string; lan: string; pop: number }[];
const members = JSON.parse(await Bun.file("data/ledamoter.json").text()) as Record<string, { kommun: string; people: { name: string; party: string; partyName: string; role: string }[] }>;
const meetings: Meeting[] = existsSync("data/meetings")
  ? readdirSync("data/meetings").filter(f => f.endsWith(".json")).map(f => JSON.parse(require("node:fs").readFileSync(join("data/meetings", f), "utf8")))
  : [];
meetings.sort((a, b) => b.date.localeCompare(a.date) || a.kommun.name.localeCompare(b.kommun.name));
const topicLabel = new Map(TOPICS.map(t => [t.slug, t.label]));
const kSlug = (code: string) => slugify(kommuner.find(k => k.code === code)?.name ?? code);
const meetingPath = (m: Meeting) => `/kommun/${m.kommun.slug}/${m.date}/`;
const personPath = (kslug: string, name: string) => `/kommun/${kslug}/politiker/${slugify(name)}/`;
const words = (s: string) => (s ? s.split(/\s+/).length : 0);
// Glue a number to its unit ("13 talare", "2 h 16 min", "23 november 2026") so a line never breaks inside it.
const nb = (s: string) => s.replace(/ /g, "\u00a0");
const speakingTurns = (i: Item) => i.turns.filter(t => t.speaker && !t.hidden);
// Text without a sure name: 60 words or more is a speech and stays in the running order; shorter is the
// chair's procedure and folds away at the end of the item.
const UNNAMED_SPEECH = 60;
const unnamedSpeech = (t: Turn) => !t.speaker && !t.hidden && words(t.text) >= UNNAMED_SPEECH;
const speechTurns = (i: Item) => i.turns.filter(t => (t.speaker && !t.hidden) || (!i.procedural && unnamedSpeech(t)));
const debated = (i: Item) => speechTurns(i).length > 0;
const nf = new Intl.NumberFormat("sv-SE");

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
const plural = (n: number, one: string, many: string) => `${nf.format(n)} ${n === 1 ? one : many}`;
function windSummary(c: NonNullable<ReturnType<typeof windCounts>>): string {
  return [c.samrad && `${c.samrad} i samråd`, c.inne && `${c.inne} med ansökan inne`, c.overklagad && `${c.overklagad} överklagade`, c.beviljad && `${c.beviljad} beviljade, inte byggda`, c.avslag && `${plural(c.avslag, "avslag", "avslag")} sedan ${REFUSED_SINCE}`, c.verk && plural(c.verk, "verk i drift", "verk i drift")].filter(Boolean).join(" · ");
}

// People per kommun: who spoke, with their turns.
type Said = { m: Meeting; item: Item; turn: Turn };
const people = new Map<string, { key: string; name: string; party: string | null; partyName: string | null; role: string | null; matched: boolean; kommun: Meeting["kommun"]; said: Said[]; seconds: number }>();
for (const m of meetings) for (const item of m.items) for (const turn of item.turns) {
  if (!turn.speaker || turn.hidden) continue;
  const sp = m.speakers[turn.speaker];
  if (!sp) continue;
  const id = m.kommun.code + ":" + sp.key;
  const p = people.get(id) ?? { key: sp.key, name: sp.name, party: sp.party, partyName: sp.partyName, role: sp.role, matched: sp.matched, kommun: m.kommun, said: [], seconds: 0 };
  p.said.push({ m, item, turn }); p.seconds += turn.end - turn.start;
  people.set(id, p);
}
const personUrl = (code: string, key: string) => { const p = people.get(code + ":" + key); return p ? personPath(p.kommun.slug, p.name) : null; };

// ---------- shared bits ----------
function paragraphs(text: string, per = 4): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["”]?|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) ?? [text];
  const out: string[] = [];
  for (let i = 0; i < sentences.length; i += per) out.push(sentences.slice(i, i + per).join(" "));
  return out;
}
// "Tack, herr ordförande, ledamöter, åhörare!" opens most speeches; quotes start after it.
const GREETING = /\b(ordförande|ordföranden|ledamöter|åhörare|varsågod|tack(?! vare)|tackar|god morgon|god kväll|god eftermiddag|goddag|hej|presidium|presidiet)\b/i;
function skipGreeting(text: string): string {
  let rest = text.trim();
  for (let k = 0; k < 3; k++) {
    const m = rest.match(/^[^.!?]*[.!?]+\s+/);
    if (!m || m[0].split(/\s+/).length > 12 || !GREETING.test(m[0])) break;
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
const crumbs = (list: [string, string | null][]) =>
  `<nav class="crumbs" aria-label="Brödsmulor">${list.map(([l, h], i) => (i ? '<span aria-hidden="true">›</span>' : "") + (h ? `<a href="${h}">${esc(l)}</a>` : `<span aria-current="page">${esc(l)}</span>`)).join("")}</nav>`;
const topicChips = (slugs: string[], link = true) => slugs.length
  ? `<ul class="chips">${slugs.map(s => `<li>${link ? `<a class="chip" href="/amne/${s}/">${esc(topicLabel.get(s) ?? s)}</a>` : `<span class="chip">${esc(topicLabel.get(s) ?? s)}</span>`}</li>`).join("")}</ul>` : "";
// Some agendas repeat the item's number in its title ("6 Skattesats" as § 6); show it once.
const itemTitle = (i: Item) => (i.n && i.title.startsWith(i.n + " ") ? i.title.slice(i.n.length + 1) : i.title);
const itemLabel = (i: Item) => (i.n ? `§\u00a0${i.n} ` : "") + itemTitle(i);
const minutes = (sec: number) => sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min` : `${Math.max(1, Math.round(sec / 60))} min`;

/** A meeting as a card. On a kommun's own page the kommun is known, so the date is the title. */
function meetingCard(m: Meeting, onKommunPage = false): string {
  const main = m.items.filter(i => !i.procedural && debated(i));
  const top = [...main].sort((a, b) => speechTurns(b).length - speechTurns(a).length).slice(0, 3).sort((a, b) => a.start - b.start);
  const shown = top.length ? top : m.items.filter(i => !i.procedural).slice(0, 3);
  const topics = [...new Set(m.items.flatMap(i => i.topics))].slice(0, 4);
  const nSpk = Object.values(m.speakers).filter(s => s.matched || s.party).length;
  const title = onKommunPage ? nb(dateSv(m.date)) : esc(shortKommun(m.kommun.name));
  const meta = onKommunPage ? `Kommunfullmäktige · ${nb(`${nSpk} talare`)} · ${nb(minutes(m.durationSec))}` : `Kommunfullmäktige, ${nb(dateSv(m.date))} · ${nb(`${nSpk} talare`)} · ${nb(minutes(m.durationSec))}`;
  return `<article class="card">
<h3><a href="${meetingPath(m)}">${title}</a></h3>
<div class="meta">${meta}</div>
${shown.length ? `<ul class="items">${shown.map(i => `<li>${esc(itemTitle(i))}</li>`).join("")}</ul>` : ""}
${topicChips(topics, false)}
</article>`;
}

// ---------- meeting page ----------
const NAMES_FROM: Record<Meeting["speakersFrom"], string> = {
  chapters: "Talarnas namn kommer från fullmäktiges talarsystem i sändningen.",
  inferred: "Namnen kommer från ordförandens ord när ordet lämnas över. Där det är osäkert står inget namn.",
  none: "Sändningen visar inte vem som talar, så inläggen står utan namn.",
};
function turnHtml(m: Meeting, t: Turn, idx: number): string {
  const sp = t.speaker ? m.speakers[t.speaker] : null;
  const id = `t-${Math.round(t.start)}`;
  const time = `<span class="t">${clock(t.start)}</span>`;
  if (t.hidden === "public") return `<div class="turn hidden" id="${id}"><h3>Allmänheten ${time}</h3><div class="say"><p>Inlägg från allmänheten publiceras inte.</p></div></div>`;
  if (t.hidden === "unidentified") return `<div class="turn hidden" id="${id}"><h3>${esc(sp?.name ?? "Talare")} ${time}</h3><div class="say"><p>Talare utanför fullmäktige publiceras inte.</p></div></div>`;
  if (!t.text) return "";
  const url = sp ? personUrl(m.kommun.code, sp.key) : null;
  const who = sp
    ? `${url ? `<a class="who" href="${url}">${esc(sp.name)}</a>` : esc(sp.name)} ${party(sp.party, sp.partyName)}`
    : `<span class="who unnamed">Talare utan namn</span>`;
  const paras = paragraphs(t.text);
  const n = words(t.text);
  const body = n <= 90
    ? paras.map(p => `<p>${esc(p)}</p>`).join("")
    : `<p>${esc(excerpt(t.text))}</p><details><summary><span class="open">Läs hela inlägget (${nf.format(n)}\u00a0ord)</span><span class="close">Visa mindre</span></summary>${paras.map(p => `<p>${esc(p)}</p>`).join("")}</details>`;
  const chairBit = !sp && words(t.text) < UNNAMED_SPEECH;
  // id + data-pagefind-title make every speech its own search hit that links straight to it (#t-…).
  const label = chairBit ? "Ordföranden och övrigt" : sp ? `${sp.name}${sp.party ? ` (${sp.party})` : ""}` : "Talare utan namn";
  return `<div class="turn${sp ? "" : chairBit ? " chair" : " unnamed"}" id="${id}" data-pagefind-title="${esc(`${label}, ${clock(t.start)}`)}"><h3>${chairBit ? "Ordföranden och övrigt" : who} ${time}</h3><div class="say">${body}</div></div>`;
}

function itemHtml(m: Meeting, i: Item, idx: number): string {
  const id = `p-${i.n ? i.n.replace(/\./g, "-") : idx}`;
  const spk = speakingTurns(i);
  if (!debated(i) && (i.procedural || !i.turns.some(t => t.text))) {
    return `<section class="item procedural" id="${id}"><h2 class="small"><span class="num">${i.n ? "§\u00a0" + esc(i.n) : ""}</span> ${esc(itemTitle(i))}</h2></section>`;
  }
  const names = [...new Set(spk.map(t => m.speakers[t.speaker!]?.name))].filter(Boolean);
  const shownUnnamed = (t: Turn) => !i.procedural && unnamedSpeech(t);
  const chairOnly = i.turns.filter(t => !t.speaker && !t.hidden && t.text && !shownUnnamed(t));
  const turns = i.turns.filter(t => t.speaker || t.hidden || shownUnnamed(t)).map((t, k) => turnHtml(m, t, k)).join("");
  const chair = chairOnly.length
    ? `<details class="procedural"><summary>Ordförandens ord och korta inpass (${nf.format(chairOnly.reduce((n, t) => n + words(t.text), 0))}\u00a0ord)</summary>${chairOnly.map((t, k) => turnHtml(m, t, k)).join("")}</details>` : "";
  return `<section class="item" id="${id}" data-pagefind-title="${esc(itemLabel(i))}">
<header><h2>${i.n ? `<span class="num">§\u00a0${esc(i.n)}</span> ` : ""}<span>${esc(itemTitle(i))}</span></h2>
<div class="when" data-pagefind-ignore>${clock(i.start)} in i sändningen${names.length ? ` · ${nb(`${names.length} talare`)}` : ""}</div>
<div data-pagefind-ignore>${topicChips(i.topics)}</div></header>
${turns || (chair ? "" : `<p class="empty">Ingen debatt i den här punkten.</p>`)}
${chair}
</section>`;
}

function meetingPage(m: Meeting) {
  const kname = shortKommun(m.kommun.name);
  const spk = Object.values(m.speakers).filter(s => s.matched || s.party);
  const debatedItems = m.items.filter(debated);
  const toc = m.items.map((i, idx) => {
    const id = `p-${i.n ? i.n.replace(/\./g, "-") : idx}`;
    const n = speechTurns(i).length;
    return `<li><a href="#${id}"><span class="num">${i.n ? esc(i.n) : ""}</span><span>${esc(itemTitle(i))}</span>${n ? `<span class="cnt">${n}\u00a0inlägg</span>` : ""}</a></li>`;
  }).join("");
  const topics = [...new Set(m.items.flatMap(i => i.topics))];
  const desc = `Vad som sades i ${kname}s kommunfullmäktige ${dateSv(m.date)}: ${debatedItems.slice(0, 3).map(itemTitle).join(", ")}. ${spk.length} talare.`;
  const body = `<div class="wrap">
${crumbs([["Kommuner", "/kommuner/"], [kname, `/kommun/${m.kommun.slug}/`], [dateSv(m.date), null]])}
<div class="head" data-pagefind-ignore>
<h1>Kommunfullmäktige i ${esc(kname)}, <span class="nw">${dateSv(m.date)}</span></h1>
<ul class="facts"><li><strong>${m.items.length}</strong> punkter</li><li><strong>${debatedItems.length}</strong> med debatt</li><li><strong>${spk.length}</strong> talare</li><li><strong>${nb(minutes(m.durationSec))}</strong> inspelning</li></ul>
</div>
<div class="note read" data-pagefind-ignore><p>Texten är maskinellt utskriven från kommunens inspelning och kan innehålla fel. ${NAMES_FROM[m.speakersFrom ?? "chapters"]} <a href="${esc(m.source.page)}" rel="noopener">Lyssna på inspelningen</a> innan du citerar. Tiderna visar var i sändningen inlägget börjar.</p></div>
${topics.length ? `<div data-pagefind-ignore style="margin-bottom:1.5rem">${topicChips(topics)}</div>` : ""}
<div class="layout">
<aside class="toc" data-pagefind-ignore><h2>Dagordning</h2><ol>${toc}</ol></aside>
<div class="read" data-pagefind-body>
<div hidden data-pagefind-ignore>
<span data-pagefind-meta="title">${esc(kname)}, ${dateSv(m.date)}</span>
<span data-pagefind-filter="Kommun">${esc(kname)}</span>
${topics.map(t => `<span data-pagefind-filter="Ämne">${esc(topicLabel.get(t))}</span>`).join("")}
${[...new Set(spk.map(s => s.party).filter(Boolean))].map(p => `<span data-pagefind-filter="Parti">${esc(p)}</span>`).join("")}
</div>
${m.items.map((i, idx) => itemHtml(m, i, idx)).join("\n")}
</div>
</div>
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
${debates.length ? `<p>Vindkraft i fullmäktige: ${debates.map(({ m, i }) => `<a href="${meetingPath(m)}#p-${i.n ? i.n.replace(/\./g, "-") : m.items.indexOf(i)}">${esc(itemLabel(i))}</a> (${dateSv(m.date)})`).join(", ")}.</p>` : ""}
<p class="small muted">${windSource()} <a href="/amne/vindkraft/">Vindkraft i alla kommuner</a>.</p>
</section>`;
}
function seatsHtml(code: string): string {
  const list = members[code]?.people.filter(p => p.role === "ledamot") ?? [];
  if (!list.length) return "";
  const by = new Map<string, { n: number; name: string }>();
  for (const p of list) by.set(p.party, { n: (by.get(p.party)?.n ?? 0) + 1, name: p.partyName });
  const sorted = [...by].sort((a, b) => b[1].n - a[1].n);
  return `<section class="section"><h2>Mandat 2026–2030</h2>
<div class="seats" role="img" aria-label="${esc(sorted.map(([p, v]) => `${v.name} ${v.n}`).join(", "))}">${sorted.map(([p, v]) => `<span style="width:${(v.n / list.length) * 100}%;--pc:${partyColor(p)}" title="${esc(v.name)}: ${v.n}"></span>`).join("")}</div>
<ul class="legend">${sorted.map(([p, v]) => `<li>${party(p, v.name)} ${esc(v.name)} <span class="muted">${v.n}</span></li>`).join("")}</ul>
<p class="small muted" style="margin-top:.6rem">${list.length} ledamöter. Källa: Valmyndigheten.</p></section>`;
}

function kommunPage(code: string, ms: Meeting[]) {
  const k = ms[0].kommun; const kname = shortKommun(k.name);
  const ppl = [...people.values()].filter(p => p.kommun.code === code).sort((a, b) => b.seconds - a.seconds);
  const topicCount = new Map<string, number>();
  for (const m of ms) for (const i of m.items) for (const t of i.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const body = `<div class="wrap">
${crumbs([["Kommuner", "/kommuner/"], [kname, null]])}
<div class="head"><h1>${esc(kname)}s kommunfullmäktige</h1>
<p class="sub">${ms.length === 1 ? "1 möte transkriberat" : `${ms.length} möten transkriberade`} · ${nb(`${ppl.length} talare`)}</p></div>
<section class="section"><h2>Möten</h2><div class="grid">${ms.map(m => meetingCard(m, true)).join("")}</div></section>
${ppl.length ? `<section class="section"><h2>Talare</h2><ul class="list">${ppl.slice(0, 40).map(p => `<li><span><a href="${personPath(k.slug, p.name)}">${esc(p.name)}</a> ${party(p.party, p.partyName)}</span><span class="r">${nb(`${p.said.length} inlägg`)} · ${nb(minutes(p.seconds))}</span></li>`).join("")}</ul>${ppl.length > 40 ? `<p class="small muted">Och ${ppl.length - 40} till.</p>` : ""}</section>` : ""}
${topicCount.size ? `<section class="section"><h2>Ämnen</h2><ul class="chips big">${[...topicCount].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li><a class="chip" href="/amne/${t}/">${esc(topicLabel.get(t))} <span class="n">${n}</span></a></li>`).join("")}</ul></section>` : ""}
${windSection(code, ms)}
${seatsHtml(code)}
</div>`;
  put(`/kommun/${k.slug}/`, page({ path: `/kommun/${k.slug}/`, title: `${kname}s kommunfullmäktige`, description: `Vad som sägs i ${kname}s kommunfullmäktige: möten, talare och ämnen, med text från inspelningarna.`, body, section: "/kommuner/" }));
}

// ---------- person page ----------
function personPage(p: typeof people extends Map<any, infer V> ? V : never) {
  const kname = shortKommun(p.kommun.name);
  const path = personPath(p.kommun.slug, p.name);
  const role = p.role === "ledamot" ? `Ledamot i kommunfullmäktige 2026–2030` : p.role === "ersättare" ? `Ersättare i kommunfullmäktige 2026–2030` : "";
  const topicCount = new Map<string, number>();
  for (const s of p.said) for (const t of s.item.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const said = [...p.said].sort((a, b) => b.m.date.localeCompare(a.m.date) || a.turn.start - b.turn.start);
  const nMeetings = new Set(p.said.map(s => s.m.id)).size;
  const body = `<div class="wrap read">
${crumbs([["Kommuner", "/kommuner/"], [kname, `/kommun/${p.kommun.slug}/`], [p.name, null]])}
<div class="head" data-pagefind-body>
<span data-pagefind-filter="Kommun" hidden>${esc(kname)}</span>${p.party ? `<span data-pagefind-filter="Parti" hidden>${esc(p.party)}</span>` : ""}
<div class="person-head"><h1>${esc(p.name)}</h1>${party(p.party, p.partyName)}</div>
<p class="sub">${p.partyName ? esc(p.partyName) + ", " : ""}${esc(kname)}${role ? `. ${role}.` : ""}</p>
<ul class="facts"><li><strong>${p.said.length}</strong> inlägg</li><li><strong>${nb(minutes(p.seconds))}</strong> talartid</li><li><strong>${nMeetings}</strong> ${nMeetings === 1 ? "möte" : "möten"}</li></ul>
</div>
${topicCount.size ? `<div style="margin-bottom:1.5rem">${topicChips([...topicCount].sort((a, b) => b[1] - a[1]).map(([t]) => t))}</div>` : ""}
<h2>Inlägg</h2>
${said.map(s => `<div class="quote"><div class="src"><a href="${meetingPath(s.m)}#t-${Math.round(s.turn.start)}">${dateSv(s.m.date)} · ${esc(itemLabel(s.item))}</a></div><p>${esc(excerpt(skipGreeting(s.turn.text), 60))}</p></div>`).join("")}
<p class="small muted">Texten är maskinellt transkriberad. Hela inläggen finns på mötessidorna.</p>
</div>`;
  put(path, page({ path, title: `${p.name}${p.party ? ` (${p.party})` : ""}, ${kname}`, description: `Vad ${p.name}${p.party ? ` (${p.party})` : ""} har sagt i ${kname}s kommunfullmäktige: ${p.said.length} inlägg.`, body, section: "/kommuner/" }));
}

// ---------- topic pages ----------
function topicPage(slug: string) {
  const label = topicLabel.get(slug)!;
  const hits: { m: Meeting; i: Item }[] = [];
  for (const m of meetings) for (const i of m.items) if (i.topics.includes(slug) && debated(i)) hits.push({ m, i });
  const extra = slug === "vindkraft" ? windBlock() : "";
  const after = slug === "vindkraft" ? windKommuner() : "";
  const body = `<div class="wrap read">
${crumbs([["Ämnen", "/amne/"], [label, null]])}
<div class="head"><h1>${esc(label)}</h1>${hits.length ? `<p class="sub">${plural(hits.length, "debatt", "debatter")} i ${plural(new Set(hits.map(h => h.m.kommun.code)).size, "kommun", "kommuner")}</p>` : ""}</div>
${extra}
${hits.map(({ m, i }) => topicQuote(m, i, slug)).join("") || `<p class="empty">Inga debatter i det här ämnet än.</p>`}
${after}
</div>`;
  put(`/amne/${slug}/`, page({ path: `/amne/${slug}/`, title: `${label} i kommunfullmäktige`, description: `Debatter om ${label.toLowerCase()} i Sveriges kommunfullmäktige, med vad politikerna sa.`, body, section: "/amne/" }));
  return hits.length;
}
/** One debate on a topic: where it was, and the named speech where the topic comes up the most. */
function topicQuote(m: Meeting, i: Item, slug: string): string {
    const ts = speakingTurns(i);
    // The named speech where the topic comes up the most, shown around its first mention; otherwise the
    // first real speech, after its courtesies.
    const topic = TOPICS.find(t => t.slug === slug)!;
    const re = topic.text ?? topic.title;
    const all = new RegExp(re.source, re.flags.includes("u") ? "giu" : "gi");
    const count = (t: Turn) => t.text.match(all)?.length ?? 0;
    const best = [...ts].sort((a, b) => count(b) - count(a))[0];
    const unnamed = speechTurns(i).filter(t => !t.speaker).sort((a, b) => count(b) - count(a))[0];
    const pick = best && count(best) > 0 ? best : unnamed && count(unnamed) > 0 ? unnamed : ts.find(t => words(t.text) > 25) ?? ts[0];
    const sp = pick?.speaker ? m.speakers[pick.speaker] : null;
    const quote = pick ? (count(pick) > 0 ? kwic(pick.text, re) : esc(excerpt(skipGreeting(pick.text), 45))) : null;
    // Everyone else who said it, once each, linked to where they said it.
    const seen = new Set([pick?.speaker]);
    const others = ts.filter(t => t !== pick && count(t) > 0 && !seen.has(t.speaker) && seen.add(t.speaker)).map(t => {
      const o = m.speakers[t.speaker!];
      return `<a href="${meetingPath(m)}#t-${Math.round(t.start)}">${esc(o.name)}</a>${o.party ? ` (${esc(o.party)})` : ""}`;
    });
    // Count every speech shown on the meeting page, named or not, so a debate never reads "0 inlägg".
    const nSpeeches = speechTurns(i).length;
    return `<div class="quote"><div class="src"><a href="${meetingPath(m)}#p-${i.n ? i.n.replace(/\./g, "-") : m.items.indexOf(i)}">${esc(shortKommun(m.kommun.name))}, ${nb(dateSv(m.date))} · ${esc(itemLabel(i))}</a> · ${nb(plural(nSpeeches, "inlägg", "inlägg"))}</div>${pick && quote ? `<p><a class="who${sp ? "" : " unnamed"}" href="${meetingPath(m)}#t-${Math.round(pick.start)}">${sp ? esc(sp.name) : "Talare utan namn"}</a>${sp ? " " + party(sp.party, sp.partyName) : ""}: ${quote}</p>` : ""}${others.length ? `<p class="also">Tog också upp det: ${others.join(", ")}.</p>` : ""}</div>`;
}
/** The newest wind debate, as an example of what an alert holds. */
function windExample(): string {
  for (const m of meetings) for (const i of m.items) if (i.topics.includes("vindkraft") && debated(i)) return topicQuote(m, i, "vindkraft");
  return "";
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
${rows.length > TOP ? `<details class="more"><summary>Visa alla ${rows.length} kommuner</summary><ul class="list">${rows.slice(TOP).map(li).join("")}</ul></details>` : ""}
</section>`;
}

// ---------- index pages ----------
function homePage() {
  const nItems = meetings.reduce((n, m) => n + m.items.filter(debated).length, 0);
  const nTurns = meetings.reduce((n, m) => n + m.items.reduce((k, i) => k + speakingTurns(i).length, 0), 0);
  const covered = new Set(meetings.map(m => m.kommun.code));
  const topicCount = new Map<string, number>();
  for (const m of meetings) for (const i of m.items) if (debated(i)) for (const t of i.topics) topicCount.set(t, (topicCount.get(t) ?? 0) + 1);
  const body = `<div class="wrap">
<section class="hero">
<h1>Vad sades i fullmäktige?</h1>
<p class="lead">Talarlistan gör debatterna i Sveriges kommunfullmäktige sökbara. Se vem som sa vad i vilken fråga, med länk till kommunens egen inspelning.</p>
<form class="search" action="/sok/" method="get" role="search"><label class="sr" for="q">Sök i debatterna</label><input id="q" name="q" type="search" placeholder="Sök på ord, frågor eller namn" autocomplete="off"><button class="btn" type="submit">Sök</button></form>
<div class="stats"><span><b>${nf.format(meetings.length)}</b> möten</span><span><b>${nf.format(covered.size)}</b> kommuner</span><span><b>${nf.format(nTurns)}</b> inlägg</span><span><b>${nf.format(nItems)}</b> debatterade punkter</span></div>
</section>
<section class="section"><h2>Senaste mötena</h2><div class="grid">${meetings.slice(0, 9).map(m => meetingCard(m)).join("")}</div>
<p class="more"><a href="/kommuner/">Alla kommuner</a></p></section>
<section class="section"><h2>Ämnen</h2><ul class="chips big">${[...topicCount].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li><a class="chip" href="/amne/${t}/">${esc(topicLabel.get(t))} <span class="n">${n}</span></a></li>`).join("")}</ul></section>
<section class="section read"><h2>Så fungerar det</h2>
<p>Kommunerna sänder sina fullmäktigemöten på webben. Talarlistan hämtar inspelningarna och låter en svensk taligenkänningsmodell från Kungliga biblioteket skriva ut vad som sägs. Namnen kommer från fullmäktiges talarsystem, eller från ordförandens ord när ordet lämnas över. Varje inlägg har en tid, så att du kan lyssna på originalet.</p>
<p class="more"><a href="/om/">Mer om metoden och vad den inte klarar</a></p></section>
<section class="section read"><h2>För organisationer</h2>
<p>Får du veta för sent när din fråga tas upp i en kommun? Vi bevakar debatterna och mejlar dig när frågan kommer upp. <a href="/bevakning/">Läs om bevakning</a>.</p></section>
</div>`;
  put("/", page({ path: "/", title: SITE.name, description: "Sök i vad som sägs i Sveriges kommunfullmäktige. Vem sa vad, i vilken fråga, med länk till inspelningen.", body, jsonld: { "@context": "https://schema.org", "@type": "WebSite", name: SITE.name, url: SITE.url, potentialAction: { "@type": "SearchAction", target: `${SITE.url}/sok/?q={q}`, "query-input": "required name=q" } } }));
}

function kommunerPage() {
  const byCode = new Map<string, Meeting[]>();
  for (const m of meetings) byCode.set(m.kommun.code, [...(byCode.get(m.kommun.code) ?? []), m]);
  const lans = [...new Set(kommuner.map(k => k.lan))].sort((a, b) => a.localeCompare(b, "sv"));
  const body = `<div class="wrap">
${crumbs([["Kommuner", null]])}
<div class="head"><h1>Kommuner</h1><p class="sub">${byCode.size} av 290 kommuner är med. Fler läggs till varje vecka.</p></div>
${lans.map(lan => `<section class="section"><h2>${esc(lan)}</h2><ul class="list">${kommuner.filter(k => k.lan === lan).sort((a, b) => a.name.localeCompare(b.name, "sv")).map(k => {
    const ms = byCode.get(k.code);
    return `<li>${ms ? `<a href="/kommun/${kSlug(k.code)}/">${esc(k.name)}</a>` : `<span class="muted">${esc(k.name)}</span>`}<span class="r">${ms ? `${ms.length} ${ms.length === 1 ? "möte" : "möten"}, senast ${dateSv(ms[0].date)}` : "Inte med än"}</span></li>`;
  }).join("")}</ul></section>`).join("")}
</div>`;
  put("/kommuner/", page({ path: "/kommuner/", title: "Kommuner", description: "Alla Sveriges 290 kommuner och vilka fullmäktigemöten som finns på Talarlistan.", body, section: "/kommuner/" }));
}

function topicsIndex(counts: Map<string, number>) {
  const body = `<div class="wrap read">
${crumbs([["Ämnen", null]])}
<div class="head"><h1>Ämnen</h1><p class="sub">Punkterna på dagordningen sorterade efter ämne.</p></div>
<ul class="list">${TOPICS.map(t => `<li><a href="/amne/${t.slug}/">${esc(t.label)}</a><span class="r">${counts.get(t.slug) ?? 0} debatter</span></li>`).join("")}</ul>
</div>`;
  put("/amne/", page({ path: "/amne/", title: "Ämnen", description: "Debatter i kommunfullmäktige sorterade efter ämne: budget, skola, bostäder, vindkraft och mer.", body, section: "/amne/" }));
}

function searchPage() {
  const body = `<div class="wrap read">
${crumbs([["Sök", null]])}
<div class="head"><h1>Sök i debatterna</h1><p class="sub">Sök på ord, frågor eller namn. Filtrera på kommun, ämne och parti.</p></div>
<div id="search"></div>
</div>`;
  put("/sok/", page({
    path: "/sok/", title: "Sök", description: "Sök i vad som sägs i Sveriges kommunfullmäktige.", body, section: "/sok/", noindex: true,
    head: `<link rel="stylesheet" href="/pagefind/pagefind-ui.css">`,
    scripts: `<script src="/pagefind/pagefind-ui.js"></script><script>
window.addEventListener("DOMContentLoaded",function(){var ui=new PagefindUI({element:"#search",showSubResults:true,showImages:false,showEmptyFilters:false,resetStyles:false,excerptLength:28,translations:{placeholder:"Sök på ord, frågor eller namn",search_label:"Sök i debatterna",many_results:"[COUNT] träffar för ”[SEARCH_TERM]”",one_result:"1 träff för ”[SEARCH_TERM]”",zero_results:"Inga träffar för ”[SEARCH_TERM]”",load_more:"Visa fler träffar"}});var q=new URLSearchParams(location.search).get("q");if(q)ui.triggerSearch(q);});
</script>`,
  }));
}

function prose(path: string, title: string, description: string, html: string, section?: string) {
  put(path, page({ path, title, description, section, body: `<div class="wrap read prose">${crumbs([[title, null]])}<div class="head"><h1>${esc(title)}</h1></div>${html}</div>` }));
}

// ---------- build ----------
const byKommun = new Map<string, Meeting[]>();
for (const m of meetings) byKommun.set(m.kommun.code, [...(byKommun.get(m.kommun.code) ?? []), m]);
for (const m of meetings) meetingPage(m);
for (const [code, ms] of byKommun) kommunPage(code, ms);
for (const p of people.values()) if (p.matched || p.party) personPage(p);
const tcounts = new Map<string, number>();
for (const t of TOPICS) tcounts.set(t.slug, topicPage(t.slug));
topicsIndex(tcounts);
homePage();
kommunerPage();
searchPage();
const { aboutHtml, offerHtml, privacyHtml } = await import("./prose");
prose("/om/", "Om Talarlistan", "Hur Talarlistan fungerar: inspelningar, taligenkänning, talarnamn och vad metoden inte klarar.", aboutHtml(meetings.length, byKommun.size, windMeta?.fetched ?? null), "/om/");
prose("/bevakning/", "Bevakning för organisationer", "Få veta när din fråga tas upp i ett kommunfullmäktige, med vad som sades och av vem.", offerHtml(SITE.api, windExample()));
prose("/integritet/", "Integritet och rättelser", "Hur Talarlistan hanterar personuppgifter och hur du begär en rättelse.", privacyHtml());
put("/404.html", page({ path: "/404.html", title: "Sidan finns inte", description: "Sidan finns inte.", noindex: true, body: `<div class="wrap read"><div class="head" style="margin-top:3rem"><h1>Sidan finns inte</h1><p class="sub">Den kan ha flyttats. <a href="/">Till startsidan</a> eller <a href="/sok/">sök</a>.</p></div></div>` }));

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
for (const [p, html] of files) { const f = join(OUT, p); mkdirSync(dirname(f), { recursive: true }); await Bun.write(f, html); }
cpSync("site/assets", join(OUT, "assets"), { recursive: true });
const urls = [...files.keys()].filter(p => !p.includes("404") && !p.startsWith("/sok/")).map(p => p.replace(/index\.html$/, ""));
await Bun.write(join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE.url}${u}</loc></url>`).join("\n")}\n</urlset>\n`);
await Bun.write(join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE.url}/sitemap.xml\n`);
// Which commit is live: Vercel builds from an upload without .git, so the deploy passes BUILD_COMMIT
// (bunx vercel deploy --build-env BUILD_COMMIT=$(git rev-parse HEAD)); a local build asks git.
const gitHead = () => { const p = Bun.spawnSync(["git", "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" }); return p.exitCode === 0 ? p.stdout.toString().trim() : null; };
await Bun.write(join(OUT, "build.txt"), (process.env.BUILD_COMMIT || gitHead() || "unknown") + "\n");
console.log(`${files.size} pages: ${meetings.length} meetings, ${byKommun.size} kommuner, ${[...people.values()].filter(p => p.matched || p.party).length} people`);

if (!process.argv.includes("--no-search")) {
  const p = Bun.spawnSync(["bunx", "pagefind@1", "--site", OUT, "--force-language", "sv"], { stdout: "pipe", stderr: "pipe" });
  console.log(p.stdout.toString().split("\n").filter(l => /Indexed|Total|pages|Error|error/i.test(l)).slice(-6).join("\n") || p.stderr.toString().slice(-800));
  if (p.exitCode !== 0) { console.error("pagefind failed: the search would be missing"); process.exit(1); }
}
