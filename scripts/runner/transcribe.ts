// Runs on a GitHub runner: one recording in, one transcript out.
// Fresh stream URL from the play page (its auth token expires), lowest-bandwidth HLS variant, 16 kHz
// mono WAV through ffmpeg, then whisper.cpp with KB-Whisper and Silero VAD.
// Usage: bun scripts/runner/transcribe.ts --id <id> --page <url> [--model small] [--from 0] [--minutes 0] [--out out]
import { qcMedia } from "../lib/quickchannel";
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const arg = (k: string, d = "") => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const id = arg("id"), page = arg("page"), model = arg("model", "small");
const from = Number(arg("from", "0")), minutes = Number(arg("minutes", "0"));
const out = arg("out", "out");
const shard = arg("shard", "");
const beam = arg("beam", "5");
const name = shard ? `${id}.${shard}` : id;
const threads = Number(arg("threads", String(navigator.hardwareConcurrency || 4)));
if (!id || !page) throw new Error("--id and --page are required");
mkdirSync(out, { recursive: true });
const tmp = process.env.RUNNER_TEMP ?? "/tmp";

async function run(cmd: string[], label: string) {
  const t0 = performance.now();
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [so, se] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  if (code !== 0) { console.error(se.slice(-4000)); throw new Error(`${label} exited ${code}`); }
  return { so, se, sec: (performance.now() - t0) / 1000 };
}

async function lowestVariant(master: string): Promise<string> {
  const r = await fetch(master);
  const text = await r.text();
  if (!/#EXT-X-STREAM-INF/.test(text)) return master;
  const lines = text.split("\n");
  let best: { bw: number; uri: string } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/#EXT-X-STREAM-INF:.*BANDWIDTH=(\d+)/);
    if (m && lines[i + 1] && !lines[i + 1].startsWith("#")) {
      const bw = Number(m[1]);
      if (!best || bw < best.bw) best = { bw, uri: new URL(lines[i + 1].trim(), master).href };
    }
  }
  return best?.uri ?? master;
}

const media = await qcMedia(page);
if (!media) throw new Error("no player config at " + page);
const source = media.hls ? await lowestVariant(media.hls) : media.mp4;
if (!source) throw new Error("no stream");
const wav = join(tmp, `${name}.wav`);
const ff = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y"];
if (from) ff.push("-ss", String(from));
ff.push("-i", source);
if (minutes) ff.push("-t", String(minutes * 60));
ff.push("-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav);
const dl = await run(ff, "ffmpeg");
const audioSec = (statSync(wav).size - 44) / 32000;
console.log(`audio ${(audioSec / 60).toFixed(1)} min fetched in ${dl.sec.toFixed(0)} s`);

const bin = join(homedir(), "whisper/bin/whisper-cli");
const w = await run([
  bin, "-m", join(homedir(), `models/kb-whisper-${model}-q5_0.bin`), "-f", wav, "-l", "sv", "-t", String(threads),
  "--vad", "-vm", join(homedir(), "models/ggml-silero-v5.1.2.bin"), "-bs", beam, "-oj", "-of", join(out, name), "-np",
], "whisper");
const rtf = w.sec / audioSec;
console.log(`whisper ${model} beam ${beam}: ${w.sec.toFixed(0)} s for ${(audioSec / 60).toFixed(1)} min, ${(1 / rtf).toFixed(1)}x real time`);

await Bun.write(join(out, `${name}.meta.json`), JSON.stringify({
  id, shard, beam: Number(beam), page: media.page, mediaid: media.mediaid, title: media.title, description: media.description,
  chapters: media.chapters, captions: media.captions, poster: media.poster, from, audioSec, model,
  whisperSec: Math.round(w.sec), fetchSec: Math.round(dl.sec), transcribedAt: new Date().toISOString(),
}, null, 1));
