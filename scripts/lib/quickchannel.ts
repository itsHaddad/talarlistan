// Quickchannel (Screen9) recordings: the play page carries a player config with the HLS stream,
// an MP4, the agenda as chapters and, for many kommuner, a Swedish caption track.
import { get } from "./http";

export type Chapter = { title: string; start: number; level: number };
export type QcMedia = {
  page: string; token: string | null; mediaid: string; title: string; description: string;
  hls: string | null; mp4: string | null; captions: string | null; poster: string | null;
  chapters: Chapter[]; live: boolean;
};

export function parseConfig(html: string): any | null {
  const i = html.indexOf("config = {");
  if (i < 0) return null;
  let d = 0, j = i + 9, inStr = false, esc = false;
  for (; j < html.length; j++) {
    const ch = html[j];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") d++;
    else if (ch === "}") { d--; if (d === 0) break; }
  }
  try { return JSON.parse(html.slice(i + 9, j + 1)); } catch { return null; }
}

export async function qcMedia(url: string): Promise<QcMedia | null> {
  const r = await get(url, { timeout: 30 });
  if (r.status !== 200) return null;
  const c = parseConfig(r.body);
  if (!c?.mediaid) return null;
  const src: any[] = Array.isArray(c.src) ? c.src : [];
  const track = c.plugins?.captions?.tracks?.find((t: any) => /^sv/i.test(t.srclang ?? "sv")) ?? c.plugins?.captions?.tracks?.[0];
  return {
    page: r.url,
    token: r.url.match(/qcnl\.tv\/p\/([\w-]+)/)?.[1] ?? null,
    mediaid: c.mediaid,
    title: c.plugins?.title?.title ?? "",
    description: c.plugins?.title?.description ?? "",
    hls: src.find(s => /mpegurl/i.test(s.type))?.src ?? null,
    mp4: src.find(s => /mp4/i.test(s.type))?.src ?? null,
    captions: track?.src ?? null,
    poster: c.poster ?? null,
    chapters: (c.plugins?.chapters?.cuepoints ?? []).map((p: any) => ({ title: String(p.title ?? "").replace(/\s+/g, " ").trim(), start: Number(p.startTime) || 0, level: Number(p.level) || 0 })),
    live: !!c.plugins?.liveux,
  };
}

/** Total length of an HLS stream in seconds: the lowest-bandwidth variant's segment durations summed. */
export async function hlsDuration(master: string): Promise<number> {
  const t = await (await fetch(master)).text();
  let variant = master;
  if (/#EXT-X-STREAM-INF/.test(t)) {
    const lines = t.split("\n");
    let best = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/#EXT-X-STREAM-INF:.*BANDWIDTH=(\d+)/);
      if (m && Number(m[1]) < best && lines[i + 1] && !lines[i + 1].startsWith("#")) { best = Number(m[1]); variant = new URL(lines[i + 1].trim(), master).href; }
    }
  }
  const v = variant === master ? t : await (await fetch(variant)).text();
  return [...v.matchAll(/#EXTINF:([\d.]+)/g)].reduce((s, m) => s + Number(m[1]), 0);
}
