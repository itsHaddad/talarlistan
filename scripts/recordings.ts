// Council recordings per kommun from the links discovery found (Quickchannel for now).
// Reads each play page's player config: title, date, agenda chapters, speaker chapters, captions.
// Output: data/recordings.json. Usage: bun scripts/recordings.ts [--only 0380,1983]
import { pool } from "./lib/http";
import { getMedia, platformOf } from "./lib/media";

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
export function dateFrom(s: string): string | null {
  const iso = s.match(/(20\d\d)-(\d\d)-(\d\d)/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const sv = s.toLowerCase().match(/(\d{1,2})\s+(januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december),?\s+(20\d\d)/);
  if (sv) return `${sv[3]}-${String(MONTHS.indexOf(sv[2]) + 1).padStart(2, "0")}-${sv[1].padStart(2, "0")}`;
  const num = s.match(/\b(\d{1,2})\/(\d{1,2})\s*(20\d\d)?\b/);
  return num && num[3] ? `${num[3]}-${num[2].padStart(2, "0")}-${num[1].padStart(2, "0")}` : null;
}
const COUNCIL = /fullm[aä]ktige|\bKF\b/i;

const disc = JSON.parse(await Bun.file("data/discovery.json").text()) as { code: string; name: string; platforms: Record<string, string[]> }[];
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
const jobs: { code: string; name: string; url: string }[] = [];
for (const d of disc) {
  if (only && !only.includes(d.code)) continue;
  for (const u of new Set([...(d.platforms.quickchannel ?? []), ...(d.platforms.mediaflow ?? []), ...(d.platforms.screen9 ?? [])])) if (platformOf(u)) jobs.push({ code: d.code, name: d.name, url: u });
}
console.error(`${jobs.length} play links from ${new Set(jobs.map(j => j.code)).size} kommuner`);

let n = 0;
const rows = (await pool(jobs, 8, async j => {
  const m = await getMedia(j.url).catch(() => null);
  if (++n % 50 === 0) console.error(`${n}/${jobs.length}`);
  if (!m) return null;
  const text = `${m.title} ${m.description}`;
  const speakers = m.chapters.filter(c => c.level > 0 || /\([A-ZÅÄÖ]{1,4}\)\s*$/.test(c.title));
  return {
    kommun: j.code, kommunName: j.name, platform: m.platform, page: j.url, mediaid: m.mediaid, duration: m.duration, title: m.title, description: m.description,
    date: dateFrom(text), council: COUNCIL.test(text), live: m.live,
    chapters: m.chapters.length, speakerChapters: speakers.length, captions: !!m.captions, hls: !!m.hls,
  };
})).filter(Boolean) as any[];

// One row per media id (the same recording is often linked twice).
const seen = new Set<string>();
const uniq = rows.filter(r => !seen.has(r.mediaid) && seen.add(r.mediaid));
await Bun.write(only ? "data/raw/recordings-sample.json" : "data/recordings.json", JSON.stringify(uniq, null, 1));
const council = uniq.filter(r => r.council && r.date);
const per = new Map<string, any[]>();
for (const r of council) per.set(r.kommunName, [...(per.get(r.kommunName) ?? []), r]);
console.log(JSON.stringify({ recordings: uniq.length, council: council.length, kommuner: per.size, withSpeakers: [...per].filter(([, v]) => v.some(r => r.speakerChapters > 3)).length, withCaptions: [...per].filter(([, v]) => v.some(r => r.captions)).length }));
for (const [k, v] of [...per].sort()) { const latest = v.sort((a, b) => b.date.localeCompare(a.date))[0]; console.log(`${k}: ${v.length} meetings, latest ${latest.date}, chapters ${latest.chapters}, speakers ${latest.speakerChapters}, captions ${latest.captions}`); }
