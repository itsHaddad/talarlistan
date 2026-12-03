# Talarlistan

What is said in Sweden's kommunfullmäktige, searchable by kommun, topic and speaker.

Live: https://talarlistan.vercel.app

## How it works

1. `scripts/discover.ts` finds where each of the 290 kommuner publishes its council videos. `scripts/recordings.ts` reads every recording it can play (Quickchannel, Screen9 through Quickchannel, Mediaflow) into `data/recordings.json`.
2. `scripts/queue.ts` picks meetings that are not transcribed yet and cuts them into shards of about 40 minutes.
3. `.github/workflows/transcribe.yml` transcribes the shards on GitHub's runners with [KB-Whisper](https://huggingface.co/KBLab) (National Library of Sweden) through [whisper.cpp](https://github.com/ggml-org/whisper.cpp).
4. `scripts/fetch-transcripts.ts` merges the shards; `scripts/build-meetings.ts` splits each meeting into agenda items and speeches.
   - Speaker names come from the council's speaker system in the video when there is one, checked against Valmyndigheten's list of members (`scripts/members.ts`).
   - Without one, names come from the chair's words when the floor is handed over ("ordet går till …"). Against meetings that have both, nine in ten of those names agree with the speaker system (`scripts/eval-infer.ts`). When unsure, a speech stays unnamed.
5. `scripts/site/build.ts` builds the static site into `dist/`, with [Pagefind](https://pagefind.app) for search. Wind power projects per kommun come from Länsstyrelsernas Vindbrukskollen (`scripts/wind.ts`).

Every Tuesday `update.yml` finds new recordings and starts a transcription run; `merge.yml` commits the result when the run ends.

`worker/` is a Cloudflare Worker with D1 for anonymous page counts and pilot sign-ups. The site reaches it as `/api` (see `vercel.json`).

Transcripts are automatic and can contain errors. Each speech links to the kommun's own recording. Section 26 of the Swedish Copyright Act (upphovsrättslagen) lets anyone reproduce what is said in a kommun's council.

Code licence: PolyForm Noncommercial 1.0.0 (see `LICENSE`).
