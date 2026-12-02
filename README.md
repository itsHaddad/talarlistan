# Talarlistan

What is said in Sweden's kommunfullmäktige, searchable by kommun, topic and speaker.

This repository holds the pipeline and the site:

- `scripts/discover.ts` finds where each of the 290 kommuner publishes its council videos.
- `scripts/members.ts` reads the council members from Valmyndigheten's open data.
- `.github/workflows/transcribe.yml` transcribes recordings on GitHub's runners with [KB-Whisper](https://huggingface.co/KBLab) (National Library of Sweden) through [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

Transcripts are automatic and can contain errors. Each quote links to the kommun's own recording at that moment. Section 26 of the Swedish Copyright Act (upphovsrättslagen) lets anyone reproduce what is said in a kommun's council.

Code licence: PolyForm Noncommercial 1.0.0 (see `LICENSE`).
