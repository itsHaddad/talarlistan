# Talarlistan design review, pass 2, 2026-12-03

Reviewer: Designer agent. This follows pass 1, `reviews/design-2026-12-03.md`, which said DO NOT SHIP with 7 of 27 gate lines passing.

## What was judged

**The build.** http://localhost:4410, served from `~/projects/talarlistan/dist`.
- **Source.** It was built from commit `85b49d0`; `dist/build.txt` reads `85b49d0c8d4a2efc377fafac702886be6cd8506d`.
  - That commit carries the design commit `a71820b` and the data up to `f135df4`. The data includes Hudiksvall, Ludvika, Lindesberg, Sunne and Laholm, and the withheld public turns.
  - On top of it sit this pass's uncommitted edits to four files, listed under "What I changed".
  - `build.txt` names the commit even though the tree has edits, so the stamp alone does not identify this build (should-fix 9).
- **Size.** 1216 pages: 66 meetings, 461 debates, 42 kommuner and 623 people, plus search. The full build was rerun after the last edit.
- **How it was checked.** In Brave, braved tab `designer`, at 320, 390, 1366 and 1920 px. The pages were loaded as iframes inside the 1522 px window, in light and dark through `data-theme`.

**The live address was not judged.** https://talarlistan.vercel.app still serves pass 1: `/build.txt` answers `b693705…`, and the page sends `x-robots-tag: noindex` (curl, 2026-12-03).

**The runner.** `measure.yml` has been on main since `ba591f7`.
- Its last run measured main at `ba591f7`, which does not include this pass's edits. The coordinator relayed four failures from it; each is answered below.
- No runner has measured a build with these edits, because they are not committed or deployed.

**Verdict: DO NOT SHIP.** 22 of the 27 gate lines pass and 5 fail.
- **Line 19 fails on its numbers.**
  - The Ystad budget debate needs 134,574 B of HTML, CSS and JS (gzip 6) against the runner's 122,880 B (120 × 1024).
  - The runner measured /sok/ at 270 KB, with Pagefind's engine and index.
  - The coordinator has taken both to A as a rule question.
- **Lines 12, 13 and 17 pass on my own measurements.** The gate settles them only through the runner, on the commit that ships, and the runner has not measured these edits.
- **Line 24 fails on process, not on this build.** Pass 1 is public (noindexed) before any SHIP, and Småverk rules 9 and 10 are open.

Every design fault that pass 1 blocked on is fixed.

---

## Standards applied

These are the same as in pass 1:
- the Webdesign gate, all 27 lines, with the garbage-UI tells (`/home/please/.claude/skills/Webdesign/SKILL.md`);
- Småverk's studio rules (A has still to confirm that they bind Talarlistan);
- A's global corrections on review standards, UI ownership and ambition;
- WCAG 2.2 and the Core Web Vitals.

Talarlistan still has no design notes of its own.

## Surfaces and modes

| Surface | Mode | Gate lines 1, 3, 5, 8 |
|---|---|---|
| `/` (home) and `/bevakning/` | Persuade | bind |
| meeting, debate (one agenda item; a new page type), kommun, person, topic, `/amne/`, `/kommuner/`, `/moten/` (new), `/om/`, `/integritet/`, 404 | Read | do not bind |
| `/sok/` | Operate | do not bind |

## What was covered

**Routes.** All 14 page types.

**Pages walked:**
- `/`, `/bevakning/`, `/kommuner/` and `/moten/`
- `/amne/`, plus the topics `/amne/budget/`, `/amne/vindkraft/` and `/amne/integration/`
- the kommun pages `/kommun/katrineholm/` and `/kommun/halmstad/`
- the meetings `/kommun/katrineholm/2026-11-16/`, `/kommun/vastervik/2026-11-02/`, `/kommun/tanum/2026-06-22/`, `/kommun/ystad/2026-11-19/` and `/kommun/hudiksvall/2026-02-23/`
- the debates Katrineholm § 5 (the budget), Ystad § 17 (the budget), Hudiksvall § 11 (Tigerberget) and Halmstad 2026-11-26 § 3 (Allmänhetens frågestund)
- the people Tony Rosendahl (Katrineholm), Viktor Lundblad (Lerum) and Elin Sjölander Landerdahl (Västervik, the largest person page)
- `/sok/` with `?q=budget`, `?q=vindkraft` and `?q=qqxzv`, plus "skattesats" typed into the field
- `/om/`, `/integritet/` and `/404.html`

**States:**
- *Empty.* `/sok/` before a query and with a nonsense word; a topic with no debate (`/amne/integration/`); the /bevakning/ form submitted empty.
- *First entry.* A person with one meeting, who now gets per-speech bars. A debate with a single speech. Kommun pages with one meeting.
- *Full.*
  - Västervik 2026-11-02: 9 h 18 min and 27 speakers.
  - Katrineholm 2026-11-16: 7 h 8 min.
  - The Ystad budget debate: 546 KB of HTML.
  - `/amne/budget/`: 90 debates.
  - Hudiksvall § 11: 15 speeches.
- *Errors and refusals.*
  - The 404 page.
  - The form with every field empty, and with "namn@foretag".
  - A send that fails.
  - The confirmation, shown by stubbing the endpoint.
  - A build without a form endpoint.
- *Privacy.* Halmstad § 3: public turns render as "Allmänheten · Inlägg från allmänheten publiceras inte." Politicians' replies are shown (see should-fix 4).

**Language.** Swedish only.

### Screenshots

All of them are in `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/`. The full paths:

| Shot | Path |
|---|---|
| Hudiksvall § 11 at 390, light and dark; Halmstad § 3 at 390, dark and light; Hudiksvall at 1366, dark | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796262473175-skxq6p.jpg` |
| Hudiksvall at 1920, light; Halmstad § 3 at 1366, light, and 1920, dark; Hudiksvall at 390, dark | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796262522533-4dl3cd.jpg` |
| /moten/ share bars at 1522, frozen mid-reveal | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796262538441-w2pldr.jpg` |
| /kommuner/ coverage bars at 1366, light, and 390, dark; the Halmstad kommun page at 390 | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796262676306-uj2ika.jpg` |
| Västervik at 320 (the h1 hyphenated, agenda § 15); /moten/ at 390, dark; /kommuner/ at 390 | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796263434795-o7cbsl.jpg` |
| The meeting lanes after the phone fix: 320 light, 390 dark, 1366 light | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796263480121-rmmuln.jpg` |
| Load moment frozen mid-way: home at 600 ms and /bevakning/ at 1000 ms, at 390 light and 1366 dark | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796263733684-09qrer.jpg` |
| /bevakning/ load in real time at 700 ms and at 1080 ms (the highlighter mid-sweep) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796261826226-cf86xo.jpg`, `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796261830754-40f5bv.jpg` |
| /bevakning/ form at 390: Swedish errors without an endpoint (light); the confirmation (dark) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796263883741-niq5y6.jpg` |
| Interactions: a speech opened at 1366 and at 390 (dark); "Visa fler träffar" at 1366 (dark); form errors at 1366; "skattesats" typed at 390 | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796264070469-a2k7z4.jpg` |
| The empty topic with the other topics as bars: 390 light, 1366 dark | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796264012983-4o3n7m.jpg` |
| /amne/ ranked bars and /moten/ share bars | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796262387718-o2a9dk.jpg` |

---

## Pass 1's blocking items: where they stand

| | Pass 1 | Now | Evidence |
|---|---|---|---|
| B0 | Public before SHIP | **Open**, mitigated | The live address serves `b693705` with `x-robots-tag: noindex`. The fix is below. |
| B1 | No runner gate job | Done; it has not yet run on this build | `measure.yml` on main measures CLS, LCP, bytes, tap targets, overflow and text, and compares `/build.txt` with the commit. |
| B2 | Home shows nothing of the subject | Fixed | The strip "Senast i fullmäktige": 66% of it is inside the first 844 px at 390 (y 473–1038). Its bars grow from 150 to 1330 ms. |
| B3 | Display type | Fixed | Source Serif 4 at weight 650, one self-hosted woff2 of 48.8 KB. h1 is 2.21× the body at 390 and 4.03× at 1280. |
| B4 | /bevakning/ | Fixed | The example is the email itself, beside the copy at 1366 and 67% inside the first screen at 390. The button is 46 px at y 384. Errors are Swedish and sit under their fields; there is a status line and a confirmation. |
| B5 | Nothing alive, stacked cards | Fixed | Meetings have lanes, debates the speaking order, and kommuner, people, topics, /amne/ and /moten/ have bars. /kommuner/ (coverage per län) and the empty topic were added in this pass. Quotes are one surface showing 20, plus "Visa fler debatter (70)". |
| B6 | Footer of underlined links | Fixed | The brand with a one-line description, two columns of links, and the status line "Uppdaterad 3 december 2026 · 66 möten · …". |
| B7 | Tokens | Fixed | Three radii, no shadows and no raw colour after the token block. Party colours come from `[data-party]`. Every duration and delay is now a token (this pass). |
| B8 | First view too heavy | **Partly** | Debates now have their own pages. The Ystad budget debate alone is still over budget (line 19). |
| B9 | The model named in public text | Fixed | rg over dist finds no "KB-Whisper" or "Kungliga biblioteket" on the home page, /om/ or /bevakning/. |

## The runner's failures on `ba591f7`, answered

Every number below is from this build, using the runner's own functions: `smallTargets` and `sideways` from `scripts/measure.mjs` on main. `smallTargets` was diffed and is identical to the copy used.

| # | The runner on `ba591f7` | This build | Fix (in "What I changed") |
|---|---|---|---|
| 1 | `/sok/?q=budget` CLS 0.16–0.35: the footer jumps at about 340 ms, then `li.pagefind-ui__result` moves | **CLS 0.0000 at 390, 1366 and 1920.** `?q=vindkraft` and `?q=qqxzv` are also 0 at 390. | Two fixes. `#search { min-height: 100svh }` keeps the footer below the fold. Pagefind draws each hit as a placeholder and then fills it, which still gave 0.12–0.16 at 390, so a hit is now shown only once it and every hit above it are filled. "Visa fler träffar" stays hidden meanwhile unless it has focus. Pressing it still adds 5 hits and keeps the focus. |
| 2 | Taps under 44 px at 390: `div.src > a` (160 on /amne/budget/, 70 on a person page, 2 on /bevakning/), `p.kicker > a` 243×18, `a.pagefind-ui__result-link` 21–24 px | **0 on all 23 pages measured at 390.** The last run counted controls inside closed folds too, as the runner does. | `.quote .src a` and `.kicker a` get inline padding: 44.8 px, without moving the line. `.quote a.who` gets the same: the 70 speaker links in the closed fold on /amne/budget/ were the rest of the "160". Result links are inline-block with padding. Filter labels are at least 44 px wide, because a "24:7 (2)" label was 35.7 px. |
| 3 | Sideways scroll at 320: the Västervik and Tanum meeting h1, and the agenda title "…resultatutjämningsfonden" | **0** on Västervik 2026-11-02, Tanum 2026-06-22, Ystad, Hudiksvall, the largest person page, /amne/, /amne/budget/, /kommuner/ and /sok/ (the runner's `sideways()`, no culprits) | `h1, h2, h3 { overflow-wrap: break-word }`, and under 360 px the h1 is 2rem with `hyphens: auto`, giving "Kommunfullmäk-tige i Västervik". Agenda titles wrap. |
| 4 | "0 debatter" on /amne/ | **Gone** (rg over `dist/amne/index.html`) | /amne/ is a ranked bar list; topics with no debate are named in one line under it. |

---

## Blocking findings and their fixes

**L19. The first view is too heavy on two pages (gate line 19).**

The Ystad budget debate, `/kommun/ystad/2026-11-19/17-budget-2027-samt-ekonomiplan-for-2028-2029-och-2030/`, fails at every width: the budget is per page.
- The HTML is 546,018 B raw. Compressed, that is 123,164 B (gzip 6), 120,047 B (brotli 4) and 96,552 B (brotli 11).
- With the CSS (8,664 B) and the JS (2,746 B), the first view is **134,574 B** against the limit of 122,880 B.
- The other heavy debates pass: Lerum § 7 is 106.2 KB and Katrineholm § 5 is 103.2 KB.

The fix, while the rule stands, has two parts:
1. **Render each speech once.** Today a long speech is in the HTML twice: as the excerpt, and as the full text in the closed fold. On this page that is about 180 excerpts, 91 KB raw and about 12 KB compressed.
   - Keep only the full text, clamped to six lines while closed: `.turn:not(:has(details[open])) .full { max-height: 9.6em; overflow: hidden; mask-image: linear-gradient(#000 60%, transparent) }`.
   - "Läs hela inlägget" becomes a summary that only toggles the clamp.
   - Search still indexes every word.
2. **Split long debates.** A debate whose HTML is over 250 KB is split into parts of at most 60 speeches, each with its own address (`…/17-budget-…/del-2/`).
   - Add a "Del 1 av 3" pager.
   - Keep the whole debate's "Talare i ordning" on part 1.
   - Point the `#t-` forwarding map into the right part.

Part 1 alone leaves Ystad at about 122,600 B before headers. That is within 300 B of the limit, and the runner's bytes on the wire run 1–2 KB above my gzip figures, so part 2 is needed. Both parts are in `scripts/site/build.ts`; I did not make them, because part 2 changes addresses.

`/sok/` is 270 KB on the runner.
- Pagefind's own UI costs 31.4 KB of JS and 2.6 KB of CSS (gzip). The engine needs `pagefind.js` (13.5 KB gzip), a 42.9 KB worker, 57.6 KB of wasm, 8.3 KB of metadata, and the index chunks for the query.
- Replacing the UI with a small result list on the Pagefind JS API saves about 34 KB. It also ends the `#search` specificity fights and fixes should-fix 2.
- The engine and its index remain whatever the UI, so /sok/ passes only if the rule counts them as data fetched for the query rather than first-view script.

That is the rule question the coordinator has taken to A. My proposal is under "Rules that have fallen behind".

**R. The runner has not measured this build (gate lines 12, 13, 17).** My numbers pass, but the gate takes these lines from the runner.

Fix:
1. Commit the four files listed under "What I changed".
2. Deploy to a protected preview. The production alias also works while it stays noindexed.
3. Run `gh workflow run measure.yml -f base_url=<preview>`. Use the coordinator's fix to the reduced-motion comparison, which today flags `transform: none` against an identity matrix, and `clip-path: none` against `inset(0)`.
4. Confirm that `/build.txt` equals the commit.

The expected result is a pass on lines 12, 13 and 17 and a fail on line 19 until L19 is done.

**B0 (gate line 24). Pass 1 is public before any SHIP.** The noindex keeps it out of search but not out of anyone's hands.

Fix, either of:
- Vercel Deployment Protection on production, or a one-line holding page, until a SHIP; or
- deploy the build that gets SHIP.

**S9 (gate line 24). There is no cold-user round on record (Småverk rule 9).**

Fix:
- Two people outside the project, on their own phones. Task 1: "Find what your kommun said about vindkraft". Task 2: "Ask to be told when it comes up again".
- Note the time each takes, where they stalled, and what they said.

**S10 (gate line 24). Some of this pass's fixes have no check yet (Småverk rule 10).** The runner already covers CLS, taps and overflow. Add text asserts to `scripts/measure.mjs`:
- no `aria-current="page">Punkt<` on debate pages;
- `/bevakning/` has `form[novalidate]`, and an empty submit shows four `.err` messages, makes no navigation, and draws no browser bubble;
- no `\d+ms` in `style.css` outside the token block;
- an empty topic page has a `.rank` list.

## Should fix

1. **Make the times open the recording at that second** (carried over from pass 1). The note says "Lyssna på inspelningen", but a time link only jumps within our page.
2. **Search still finds "qqxzv"**: one false hit, because Pagefind matches very short words loosely. With the own result list (L19), drop hits whose marked word is shorter than three letters.
3. **A single speech in the meeting lanes cannot be read.** Make each segment a link to its speech, with `title="Namn (Parti) 1:02:25, 3 min"` and the focus ring. Next improvement 1 builds on this.
4. **Privacy, in the coordinator's data: replies in public question time can name the resident.** On Halmstad 2026-11-26 § 3, Stefan Pålsson (S) answers at 48:55, right after a withheld "Allmänheten" turn: "Och Eva för din fråga".
   - The later "Eva Castell (SD)" turn at 58:40 is a councillor's own speech, so this "Eva" is the resident.
   - Either replace a first name used to address someone in the turn after a public turn with "[namn]", or accept first names. A decides.
5. **The kicker repeats the § number that the breadcrumb already shows** ("… 23 februari 2026 · § 11"), and at 390 the "· § 11" wraps onto a line of its own. Drop "· § n" from `.kicker` on debate pages.
6. **The home page at 1366 leaves the left column empty under the figures** while the strip runs about 300 px further. Put "Senaste möten" (three rows with share bars) under the figures.
7. **Add a Content-Security-Policy in `vercel.json`** (the coordinator's file); without one, line 20's "no policy violations" proves nothing. Proposed:
   ```
   default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'
   ```
   - Add the form endpoint's origin to `connect-src` if it is not same-origin.
   - `style-src-attr` is needed for the `style="--w:…"` data values on every chart, and Pagefind needs `wasm-unsafe-eval`.
8. **The meeting lanes now take about 550 px at 390**: ten lanes of two lines each. They are readable (the tracks went from under 100 px to 265 px wide at 320), but long. On phones, consider folding the lanes after the five biggest parties under "Visa alla partier".
9. **Mark `build.txt` when the tree has uncommitted edits.** In `scripts/site/build.ts`, append `-dirty` when `git status --porcelain` is not empty. The runner's commit check then refuses such a build.
10. **Data (the coordinator's area): Västervik 2026-11-02 has 3 h 25 min of "utan namn".** That is 37% of the speaking time, and it is the longest lane, the first thing a reader sees on that page.

## Swedish

**Changed in this pass.** /bevakning/ said "ditt ämne, ditt projekt eller din organisation" three times. It now says it once, in the lead. The copy fell from 263 to 236 words, under Småverk's 240.

| Where | Before | Now |
|---|---|---|
| /bevakning/, step 2 | "När ditt ämne, ditt projekt eller din organisation nämns hittar vi inläggen." | "Vi hittar inläggen där din fråga nämns." |
| /bevakning/, why | "Kommunerna avgör mycket som organisationer behöver veta i tid: om … I fullmäktige hörs hur partierna resonerar, ofta innan frågan avgörs." | "I fullmäktige hörs hur partierna resonerar, ofta innan frågan avgörs: om vindkraftsparken får kommunens tillstyrkan, om skolan läggs ner, om upphandlingen blir av." |
| /bevakning/, Larm | "Ett mejl när ditt ämne, ditt projekt eller din organisation nämns, med citat, talare och tid i inspelningen." | "Ett mejl som exemplet ovan när din fråga nämns." |
| /bevakning/, Kommuner | "alla som sänder sina fullmäktigemöten på webben. Saknas en kommun ni vill följa lägger vi till den …" | "alla som sänder fullmäktige på webben. Saknas er kommun lägger vi till den …" |
| A debate without a § | The breadcrumb ended in a bare "Punkt" | It ends at the meeting date |
| An empty topic | One sentence | Plus "Debatterade punkter i andra ämnen" as bars |
| /kommuner/ | none | "Täckning per län", "2 av 15" |

**Read and kept:**
- The public turns: "Allmänheten", "Inlägg från allmänheten publiceras inte."
- The errors: "Skriv en e-postadress, till exempel namn@foretag.se."
- The failed send: "Det gick inte att skicka just nu. Försök igen om en stund, eller mejla …"
- The confirmation: "Tack! Vi hör av oss inom två arbetsdagar."
- Plurals: "1 debatterad punkt" next to "7 debatterade punkter".

---

## What I changed (uncommitted, for the coordinator to commit by path)

**`/home/please/projects/talarlistan/scripts/site/build.ts`**
1. Decoded HTML entities in speech text at build time. A literal `&amp;nbsp;` used to show; dist now has none.
2. Redrew the meeting picture as party lanes, "Vem som hade ordet".
   - There is one lane per party, in seating order, with "utan parti" and "utan namn" last, and an axis 0:00 / middle / end.
   - It has `role="img"` and a full text summary.
   - `partyLegend()` is removed.
3. Rebuilt the home hero:
   - the intro (h1, lead, search) beside the strip;
   - strip rows for speeches of 15 s or more, at most 8;
   - the links "Läs inlägget" and "Alla N inlägg i debatten";
   - the figures under the intro.
4. Kommun speaker rows: the name and party badge share one cell, so the name is no longer cut off.
5. Reworked the /bevakning/ example email (`windMail()`):
   - the matched words are marked, and the hits are in time order with a staggered entrance;
   - time links get the label "Inlägget vid … i inspelningen";
   - the intro is shorter.
6. Footer status order: "Uppdaterad … · N möten · N kommuner · N inlägg".
7. A person with one meeting gets per-speech bars ("Inläggen <datum>"), each linking to its speech.
8. /moten/: a party share bar per meeting, with the text form "Talartid per parti: …".
9. /amne/: topics as ranked bars, the most debated first. Topics without a debate are named in one line.
10. /kommuner/: "Täckning per län", one bar per län ("2 av 15"), with an empty track for none.
11. A debate without a § number ends its breadcrumb at the meeting date.
12. An empty topic page shows the six most debated topics as ranked bars (`otherTopics()`). Empty topic pages are written again once all counts are known.

**`/home/please/projects/talarlistan/scripts/site/prose.ts`**

13. The /bevakning/ copy cuts in the table above. The form tag is unchanged.

**`/home/please/projects/talarlistan/site/assets/app.js`**

14. The form's Swedish checks now run with or without an endpoint. Before, a build without one had `novalidate` and no checks, so an empty form went straight to `mailto:`. Without an endpoint, a valid form now goes to the `mailto:` action.

**`/home/please/projects/talarlistan/site/assets/style.css`**

15. Hero grid from 1024 px: the strip spans two rows, with the figures under the intro.
16. The strip on phones: two-line rows, 8 px bars, the first four rows, and 44 px links.
17. Rank rows on phones: two lines, with the rule placed after the base rule so that it wins.
18. Motion, all inside `prefers-reduced-motion: no-preference`:
    - bars grow, and lanes and share bars reveal;
    - the email arrives, then its hits, then the highlighter sweeps.

    The durations and delays are tokens: `--dur-hero`, `--dur-arrive`, `--dur-item`, `--delay-load`, `--step` and `--step-slow`.
19. The lanes:
    - a grid of 14 px tracks;
    - each segment has an outline mixed 50% with ink, so it holds at least 3:1 against the track in both themes;
    - on phones, the label and minutes share one line with a full-width track under them.
20. Share bars: a 2 px gap between parties, so V and S, or KD and M, read as two. In lists the bar takes the full width.
21. Badges, pager labels and step numbers are .875rem, so no text on a phone is under 14 px.
22. Tap targets: `.quote .src a`, `.quote a.who` and `.kicker a` get inline padding; `.mail .hit .src a` is 44×44; Pagefind result links have padding; filter labels are at least 44 px wide.
23. Headings: `overflow-wrap: break-word`, and the h1 is 2rem with hyphens under 360 px.
24. Search:
    - Pagefind scale 1;
    - results reserve the first screen (`min-height: 100svh`), and a hit is shown only once it is filled;
    - nested hits have a 2 px rule instead of the "↳" glyph;
    - on phones the filters are a row of pills;
    - radius tokens throughout.
25. Radii: `.p::before` and Pagefind's radius moved onto tokens.

Scratch scripts used for the exact-string edits are in `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass2/`. They are not part of the project.

---

## The gate (27 lines)

| # | Result | Evidence |
|---|---|---|
| 1 | PASS | Persuade. At 390, the home strip is 66% inside the first 844 px (y 473–1038) and the /bevakning/ email 67% (y 487–1016). At 1366 both are text beside the visual (shot …09qrer). |
| 2 | PASS | At 390, the home "Sök" button is 52 px (y 385–437). /bevakning/ "Anmäl intresse för piloten" is 46 px (y 384–430). |
| 3 | PASS | h1 36.5 px over 16.5 px body = 2.21× at 390, and 68.5 px over 17 px = 4.03× at 1280. Source Serif 4 at 650, self-hosted. Tracking −0.02em. |
| 4 | PASS | The radii are `--r`, `--r-sm` and `--r-pill` (plus 0 and `inherit`). No `box-shadow`. No hex, rgb or hsl after the token block. Every duration and delay is a token. The inline `--w`, `--x` and `--i` carry data, not design values. |
| 5 | PASS | Persuade. At 1366 the home hero is the intro beside the strip, and /bevakning/ is the copy beside the email. Read pages sit on the shared grid. |
| 6 | PASS | The brand and h1 are at x 104 on nine page types at 1366. Lanes, rank rows and strip rows each share one grid. Heading space is 2.75rem above and .6–1rem below. |
| 7 | PASS | Every key screen was shot in both themes (list above). Text is at least 4.5:1: muted on the ground is 5.50 in light and 7.21 in dark. Field borders are 3.40–4.47:1. Lane segment edges are at least 3.3:1 against the track. |
| 8 | PASS | **Home:** 8 bars grow after 150 ms, over 900 ms each and 40 ms apart, ending at 1050–1330 ms. **/bevakning/:** the email arrives at 150 ms and the hits from 400 ms, 120 ms apart; the highlighter ends at 1422 ms. On both, the h1 and the button do not animate. |
| 9 | PASS | Hover: global `a:hover` (colour and a 2 px underline). Focus: a 3 px `:focus-visible` ring. Press: `scale(.97)` on buttons, chips and the theme toggle. Colour transitions take `--dur-press` (150 ms). The new controls use these rules. |
| 10 | PASS | Every page type people return to has a data visual: meeting lanes, the debate's speaking order, kommun cards and speaker ranking, person bars, topic bars, and the /amne/, /moten/ and /kommuner/ bars. The empty topic now shows the debated topics as bars, not only a sentence. |
| 11 | PASS | Bars grow, lanes reveal, and the home figures count up once. The final widths (`--w`) and numbers are in the HTML before any script runs. |
| 12 | **FAIL** (runner) | My audit: every animation is inside `@media (prefers-reduced-motion: no-preference)`; outside it there are only colour transitions; app.js skips the count-up under reduce; nothing waits for a script to appear. The runner's last word (on `ba591f7`) is a failure from its own comparison bug, and it has not run on this build. |
| 13 | **FAIL** (runner) | My measurements: CLS 0.0000 at 390 on the home page, /bevakning/, the Katrineholm meeting, Hudiksvall § 11 and /kommuner/. `/sok/?q=budget` is 0.0000 at 390, 1366 and 1920. Only transform, opacity and clip-path are animated, plus a scaleX on the highlighter. There is no `transition: all`. Not yet from the runner. |
| 14 | PASS | Nothing animates on typing or tabbing. Feedback is 150 ms. Nothing loops. Search hits appear as soon as their text arrives, as before. |
| 15 | PASS | All 24 tells were checked; none is present apart from the two notes here. Tell 8: no kommun has more than 3 meetings (Västervik, Varberg and Ulricehamn have 3), so at most 3 cards; the quotes are one surface. Tell 14: no glyph icons are left in the CSS. Tell 11 is borderline, as in pass 1 (off-white ground, teal underlined links), but the party colours and the serif now carry the identity. Tell 7 is not present: every lane is labelled with its minutes, although a single segment cannot be read (should-fix 3). |
| 16 | PASS | There is a skip link and a visible focus ring, and the header is not sticky. Every field has a label. Errors sit 6 px under their fields with `aria-describedby` and `aria-live`. Focus moves to the first wrong field, and the confirmation takes focus. |
| 17 | **FAIL** (runner, 320 px) | My measurements at 390: 0 controls under 44 px on 23 pages by the runner's own rule; no text under 14 px; body 16.5 px; inputs 16 px. Sideways scroll is 0 at 390 and 0 at 320 on every page checked. The 320 px number has to come from the runner. |
| 18 | PASS | Lanes are told apart by position and label, not colour. Share bars have a 2 px gap and a text form. /kommuner/ bars carry "N av M", and rank bars carry their numbers. |
| 19 | **FAIL** | The Ystad budget debate's first view is 134,574 B against 122,880 B, and the runner measured /sok/ at 270 KB (L19). Fonts: 1 file of 48,764 B. The other pages measured are 14.6–34.1 KB; the Lerum and Katrineholm budget debates (106.2 and 103.2 KB) pass. LCP is 144–176 ms unthrottled; the phone profile is still to come from the runner. |
| 20 | PASS | Brave's console has no errors from the site on any walked page. The only failed request was my own test endpoint, a deliberate 404. No CSP is set yet (should-fix 7). |
| 21 | PASS | 10 page types have a live visual and 4 do not (/sok/, /om/, /integritet/, 404). The weakest data screen is /sok/ at 390: filter pills and hits with marked words. It is not out of place beside the leaders' pages seen today (Hamlet's search-first page, Riksdagen's lists of recordings, TheyWorkForYou's search entry), and its type is stronger. The gaps are imagery (no video stills), playback and summaries (see the benchmark). |
| 22 | PASS | Load moments frozen mid-way at 390 and 1366, and real-time frames at 700 and 1080 ms. Interactions at both sizes: a speech opened, "Visa fler träffar" (5 → 10 hits), form errors, and typed search (shot …a2k7z4). |
| 23 | PASS | Walked at 390. "skattesats" typed gives 24 hits. The form: empty gives four Swedish errors; "namn@foretag" gives the email error; a failed send shows the status line; the stubbed endpoint shows the confirmation. Nothing was sent to the live endpoint, on purpose. |
| 24 | **FAIL** | B0, Småverk 9 and Småverk 10 (table below). Everything else that applies passes. |
| 25 | PASS | One shell. The brand and h1 are at x 104 on nine page types at 1366; the footer is the same everywhere; `scrollbar-gutter: stable` is set. |
| 26 | PASS | Every build has `novalidate` and the Swedish checks, so no browser bubble is ever drawn. This was checked in the build without an endpoint (shot …niq5y6). Search strings are Swedish. |
| 27 | PASS | Errors name the format ("till exempel namn@foretag.se") and sit next to their fields. Plurals are right, and numbers use the Swedish locale ("2 600 inlägg", "1 h 47 min"). |

**Totals:** 22 PASS and 5 FAIL (lines 12, 13, 17, 19 and 24). Lines 12, 13 and 17 should turn to PASS on the first runner run of these edits. Line 19 needs L19 or A's rule decision. Line 24 needs B0, S9 and S10.

## A's recorded corrections, one by one

| Rule | Result | Evidence |
|---|---|---|
| Småverk 1: few words (240 at rest) | PASS | The home page has 108 words of copy, not counting the strip, figures, lists and search. /bevakning/ has 236 words of copy after this pass's cut (it was 263); 328 with the example email and the form. |
| Småverk 2: everything lines up | PASS | x 104 on nine page types. Rows sit in shared grids. |
| Småverk 3: nothing spills on a phone | PASS (own) | 0 sideways scroll at 390 and 320; the runner is pending. |
| Småverk 4: the demo shows the mechanism | PASS | /bevakning/ shows the email itself: the subject, the debate, who said what with the word marked, and links to the time. |
| Småverk 6 and 11: no permanence wording | PASS | rg finds no "aldrig", "någonsin", "alltid", "för alltid" or "garanti" in `scripts/site/`. |
| Småverk 8: honest about limits | PASS | The note on every meeting and debate; /om/. |
| Småverk 9: the quality pass before shipping | **FAIL** | Pass 1 has been live since before any SHIP (B0). No cold-user round is on record (S9). |
| Småverk 10: every fix adds a gate check | **FAIL** | CLS, taps and overflow are runner checks; the form, the breadcrumb, the duration tokens and the empty topic are not (S10). |
| Småverk 12: ripple | PASS | Counts come from data; the contact address comes from `CONTACT`. |
| Småverk 13: privacy claims against the network log | PASS | Only the site's own host appeared on the walked pages. |
| Småverk 15: one look | PASS | One shell. |
| Småverk 16: never say how it is built | PASS | The model is no longer named (B9). |
| Småverk 5, 7, 14, 17–20 | n/a | Price and key, file names, demos and voices, checkout, video stage, captions. |
| Global: review standards (2026-11-23) | PASS | 6 leaders checked live today, rules flagged, three next improvements given. |
| Global: UI ownership (2026-11-23) | **FAIL** | B0. |
| Global: ambition (2026-11-27) | PASS | The next improvements aim to be the place to hear what a Swedish kommun said, not at polish. |

## Benchmark (checked live 2026-12-03)

| Product | What it does that Talarlistan does not yet | Seen |
|---|---|---|
| Hamlet, https://www.myhamlet.com/ | "Where does your local government stand?" in a 58 px Newsreader h1 over a dark page, "91,000+ searchable meetings", four "Try one of these" example queries, a quote "From the record" with "Hear it at 1:23:41", and the offer "Get a free market alert". No motion. | 2026-12-03 |
| Riksdagen webb-tv, https://www.riksdagen.se/sv/webb-tv/ | Video stills with durations, an anförandelista beside the video, "Hoppa till 00:44 i videospelaren", and Lättläst, Teckenspråk and read-aloud. 36 px h1, 18 px body. No motion. | 2026-12-03 |
| TheyWorkForYou, https://www.theyworkforyou.com/ | A photo hero; search by postcode, person or topic; "Create and manage email alerts" on the first screen; 18 px body. No motion. | 2026-12-03 |
| citymeetings.nyc, https://citymeetings.nyc/ | Meetings cut into chapters, usage numbers ("10,000+ monthly"), press logos and testimonials. 20 px h1, one column. No motion. | 2026-12-03 |
| OpenCouncil.gr, https://opencouncil.gr/ | An app with a left rail, 1,992 topics as illustrated cards, category pills, a map, minutes of discussion per subject, and notifications. | 2026-12-03 |
| OpenParliament.ca, https://openparliament.ca/ | A machine-written summary per debate with a disclosure, a "word of the day", and a freshness line. 40 px h1, 15.2 px body. | 2026-12-03 |
| Hansard (UK) and CivicSearch | Not reached: Hansard stayed on Cloudflare's check, and CivicSearch answered 403 from Sweden. | 2026-12-03 |

**Current guidance:**
- **Core Web Vitals**, https://web.dev/articles/vitals (updated 2024-10-31): LCP 2.5 s or less, INP 200 ms or less and CLS 0.1 or less, at the 75th percentile.
- **WCAG 2.2**, https://www.w3.org/TR/WCAG22/: 2.5.8 sets a 24 px minimum target (the gate asks for 44 px), and 1.4.11 sets 3:1 for non-text contrast.
- **NN/g on mobile faceted search**, https://www.nngroup.com/articles/mobile-faceted-search/, was read for the phone filter row. The aim taken from it: results stay on the first screen, with filters one tap away.

**Where Talarlistan leads.**
- It is the only one that draws who spoke and for how long, per party: for every meeting, debate, kommun and topic.
- It is the only one with a load moment.
- It covers Swedish kommuner, which none of the others do.
- It is honest on every page about machine transcription.

**Where it trails:**
- playback at the time (Hamlet, Riksdagen);
- the alert as the first step (TheyWorkForYou, Hamlet);
- a summary per item (OpenParliament, OpenCouncil);
- example queries (Hamlet);
- proof of use (citymeetings.nyc);
- a map (OpenCouncil).

## Rules that have fallen behind (proposals; A decides, nothing was changed)

1. **Line 19 for long records and on-demand search** (the coordinator's rule question).
   - The rule counts every byte of the HTML. Yet a debate page paints its first screen from the start of the document: LCP is the h1, at 144–176 ms unthrottled.
   - Pagefind's engine and index load for the query, not for the first paint.
   - Proposal: keep "HTML, CSS and first scripts under 120 KB" for pages that fit in a few screens. A record page may stream more HTML if LCP stays under 2.5 s on the runner's phone profile. A search engine and its index count as on-demand data, with their own cap of 300 KB per first query.
   - If A keeps the rule as written, L19 is the fix, and /sok/ cannot pass with client-side search.
2. **The CLS threshold differs between the gate and the runner.** Line 13 says under 0.05; `BUDGET.cls` in `scripts/measure.mjs` (line 23) is 0.1. Pick one. The search fix shows that 0.05 can be reached, so 0.05 in both.
3. **The runner measures controls that cannot be tapped.** `smallTargets` in `scripts/measure.mjs` counts links and checkboxes inside closed `<details>`, so 70 on /amne/budget/ and 2 on /sok/ failed while hidden. This pass's CSS makes them pass anyway. Proposal: `if (!el.checkVisibility()) continue;` at the top of the loop.
4. **The gate's sizes** are 390 × 844 and 1280 × 800 (SKILL.md, under "## The gate"). A's rule is 390, 1366 and 1920. Use A's three, plus 320 from the runner. This is carried over from pass 1 and still unchanged.
5. **The gate has no INP line.** Add "INP under 200 ms on the runner's phone profile for the page's main interaction" to line 19. Carried over.
6. **Line 13 contradicts line 9 on colour transitions.** Allow colour changes of 150 ms or less. Carried over.
7. **`ReferenceBar.md` has no reference for a records product.** It is dated 2026-11-18, so not stale. Add Hamlet (selling and alerts), and Riksdagen's anförandelista and citymeetings.nyc (the record itself).

## Reach (A's 2026-11-27 rule)

- **The scarce thing** is unchanged: an archive of named speeches across kommuner that grows every week. It passes the clock test and the weekend test.
- **First arrival is search.** The 461 debate pages are titled with the question, which matches searches like "<kommun> kommunfullmäktige <fråga>". But the live address is noindex, so nobody can arrive that way until a SHIP deploy. Clearing line 19 and shipping is now the main step for reach.
- **Effort check.** This pass is polish. Gate 0 (Demand) in `/home/please/projects/missions/talarlistan/MISSION.md` is due 2026-12-12, and this review saw no outside user. Next improvement 2 is the one that produces demand evidence.

## Next improvements (to pass the leaders)

1. **Hear it where it was said.**
   - Every time link plays the kommun's recording from that second, or a 20–30 s clip on our page.
   - A tap on a lane segment does the same.
   - Hamlet ("Hear it at 1:23:41") and Riksdagen ("Hoppa till 00:44") do the first part; nobody combines it with a picture of the whole meeting.
   - First move: list each kommun player's start-time parameter (Quickchannel and the others).
2. **Give the first alert away before any signup.**
   - On a topic or kommun page, "Så hade mejlet sett ut" shows the email the last meeting would have sent.
   - Then one field: "Få nästa till din e-post".
   - TheyWorkForYou and Hamlet put alerts on the first screen; nobody shows the alert itself.
3. **One line per debated item, and example questions.**
   - A one-sentence summary under each agenda title, marked as machine-written as OpenParliament does.
   - Three example searches under the home search ("vindkraft", "skattesats", "skolnedläggning"), as in Hamlet's "Try one of these".
   - Then a map on /kommuner/ (OpenCouncil).

VERDICT: DO NOT SHIP
