// Runs on a GitHub runner: one recording in, one transcript out.
// Fresh stream URL from the play page (its auth token expires), lowest-bandwidth HLS variant, 16 kHz
// stereo through ffmpeg, the channel that carries speech as mono WAV, then whisper.cpp with KB-Whisper and Silero VAD.
// Usage: bun scripts/runner/transcribe.ts --id <id> --page <url> [--model small] [--from 0] [--minutes 0] [--out out]
import { getMedia } from "../lib/media";
import { mkdirSync } from "node:fs";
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

const media = await getMedia(page);
if (!media) throw new Error("no player config at " + page);
const source = media.hls ? await lowestVariant(media.hls) : media.mp4;
if (!source) throw new Error("no stream");
// Stereo first, mono chosen here. Some kommuner send one channel phase-inverted, so the plain mono mix
// cancels to near silence (Haparanda 2026-11-23: 4.4 h, zero words), and some put the microphones on one
// channel only. Measure left, right and their mix, keep the one that carries the signal, and lift quiet
// recordings so the 99.9th percentile peak sits near full scale (gain at most 20x).
const raw = join(tmp, `${name}.s16`);
const wav = join(tmp, `${name}.wav`);
const ff = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y"];
if (from) ff.push("-ss", String(from));
ff.push("-i", source);
if (minutes) ff.push("-t", String(minutes * 60));
ff.push("-vn", "-ac", "2", "-ar", "16000", "-f", "s16le", "-c:a", "pcm_s16le", raw);
const dl = await run(ff, "ffmpeg");

const pcm = new Int16Array(await Bun.file(raw).arrayBuffer());
const frames = pcm.length >> 1;
let sl = 0, sr = 0, sm = 0;
for (let i = 0; i < frames; i += 4) { const l = pcm[2 * i], r = pcm[2 * i + 1], m = (l + r) / 2; sl += l * l; sr += r * r; sm += m * m; }
const k = Math.max(1, Math.ceil(frames / 4));
const rms = { left: Math.sqrt(sl / k), right: Math.sqrt(sr / k), mix: Math.sqrt(sm / k) };
const loud = Math.max(rms.left, rms.right), quiet = Math.min(rms.left, rms.right);
const pick: "mix" | "left" | "right" = quiet < 0.1 * loud || rms.mix < 0.5 * loud ? (rms.left >= rms.right ? "left" : "right") : "mix";
const mono = new Int16Array(frames);
for (let i = 0; i < frames; i++) { const l = pcm[2 * i], r = pcm[2 * i + 1]; mono[i] = pick === "mix" ? (l + r) >> 1 : pick === "left" ? l : r; }
const hist = new Uint32Array(32769);
for (let i = 0; i < frames; i++) hist[Math.abs(mono[i])]++;
let acc = 0, p999 = 32768;
for (let v = 0; v <= 32768; v++) { acc += hist[v]; if (acc >= frames * 0.999) { p999 = Math.max(1, v); break; } }
const gain = Math.min(20, Math.max(1, (0.9 * 32767) / p999));
if (gain > 1.05) for (let i = 0; i < frames; i++) mono[i] = Math.max(-32768, Math.min(32767, Math.round(mono[i] * gain)));
const header = new DataView(new ArrayBuffer(44));
const tag = (o: number, s: string) => { for (let j = 0; j < 4; j++) header.setUint8(o + j, s.charCodeAt(j)); };
tag(0, "RIFF"); header.setUint32(4, 36 + frames * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 1, true); header.setUint32(24, 16000, true);
header.setUint32(28, 32000, true); header.setUint16(32, 2, true); header.setUint16(34, 16, true); tag(36, "data"); header.setUint32(40, frames * 2, true);
await Bun.write(wav, new Blob([header.buffer, mono.buffer]));
const audioSec = frames / 16000;
const audio = { pick, gain: Number(gain.toFixed(2)), rms: { left: Math.round(rms.left), right: Math.round(rms.right), mix: Math.round(rms.mix) } };
console.log(`audio ${(audioSec / 60).toFixed(1)} min fetched in ${dl.sec.toFixed(0)} s; channels ${JSON.stringify(audio.rms)} -> ${pick}, gain ${audio.gain}`);

const bin = join(homedir(), "whisper/bin/whisper-cli");
// Under a second of audio: the shard starts past the end of a recording shorter than its stated length
// (Heby 2026-11-24, shard 03 at 2 h). Whisper cannot read an empty WAV, and one failed shard leaves the whole
// meeting out of the merge, so an empty shard is an empty transcript.
const empty = frames < 16000;
if (empty) await Bun.write(join(out, `${name}.json`), JSON.stringify({ transcription: [] }));
const w = empty ? { sec: 0 } : await run([
  bin, "-m", join(homedir(), `models/kb-whisper-${model}-q5_0.bin`), "-f", wav, "-l", "sv", "-t", String(threads),
  "--vad", "-vm", join(homedir(), "models/ggml-silero-v5.1.2.bin"), "-bs", beam, "-oj", "-of", join(out, name), "-np",
], "whisper");
const rtf = w.sec / Math.max(1, audioSec);
if (!empty) console.log(`whisper ${model} beam ${beam}: ${w.sec.toFixed(0)} s for ${(audioSec / 60).toFixed(1)} min, ${(1 / rtf).toFixed(1)}x real time`);

await Bun.write(join(out, `${name}.meta.json`), JSON.stringify({
  id, shard, beam: Number(beam), platform: media.platform, page: media.page, mediaid: media.mediaid, title: media.title, description: media.description,
  chapters: media.chapters, captions: media.captions, poster: media.poster, from, audioSec, audio, model,
  whisperSec: Math.round(w.sec), fetchSec: Math.round(dl.sec), transcribedAt: new Date().toISOString(),
}, null, 1));
