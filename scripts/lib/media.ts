// One entry point for every video platform: page URL in, stream, title, chapters and captions out.
import { qcMedia, type Chapter } from "./quickchannel";

export type Media = {
  platform: "quickchannel" | "mediaflow";
  page: string; mediaid: string; title: string; description: string;
  hls: string | null; mp4: string | null; captions: string | null; poster: string | null;
  chapters: Chapter[]; live: boolean; duration: number | null;
};

/** Screen9 video sites (halmstad.screen9.tv/media/<id>/…) play the same media id through Quickchannel. */
export function canonicalUrl(url: string): string {
  const s9 = url.match(/screen9\.tv\/media\/([A-Za-z0-9_-]{22})(?:[/?#]|$)/);
  return s9 ? `https://qcnl.tv/p/${s9[1]}` : url;
}

export function platformOf(url: string): Media["platform"] | null {
  url = canonicalUrl(url);
  if (/play\.quickchannel\.com\/play\/|qcnl\.tv\/p\//.test(url)) return "quickchannel";
  if (/(play|live)\.mediaflow(pro)?\.com\/|m\.mediaflow\.com\/json\//.test(url)) return "mediaflow";
  return null;
}

async function mfMedia(url: string): Promise<Media | null> {
  const id = url.match(/\/([0-9A-Z]{10})(?:[/?#]|$)/)?.[1];
  if (!id) return null;
  const r = await fetch(`https://m.mediaflow.com/json/${id}`);
  if (!r.ok) return null;
  const j: any = await r.json();
  return {
    platform: "mediaflow", page: `https://play.mediaflow.com/ovp/11/${id}`, mediaid: id,
    title: String(j.title ?? ""), description: "",
    hls: j.hlss?.[0]?.src ?? null, mp4: j.mp4s?.sort((a: any, b: any) => a.size - b.size)[0]?.src ?? null,
    captions: j.subtitles?.find((s: any) => /^sv/.test(s.lang))?.src ?? null, poster: j.poster ?? null,
    chapters: (j.chapters ?? []).map((c: any) => ({ title: String(c.title ?? c.text ?? ""), start: Number(c.start ?? c.time ?? 0), level: 0 })),
    live: j.type === "EVENT" ? !(j.finished && (j.hlss ?? []).length) : j.type !== "VOD", duration: Number(j.duration) || null,
  };
}

export async function getMedia(url: string): Promise<Media | null> {
  url = canonicalUrl(url);
  const p = platformOf(url);
  if (p === "quickchannel") { const m = await qcMedia(url); return m ? { ...m, platform: "quickchannel", duration: null } : null; }
  if (p === "mediaflow") return mfMedia(url);
  return null;
}
