# Talarlistan design review, pass 4, 2026-12-03

Reviewer: Designer agent. This follows pass 3 (`reviews/design-2026-12-03-pass3.md`, DO NOT SHIP, 19 of 27).

**Verdict for the release candidate `0fb79cd`: DO NOT SHIP.** It passes 22 of 27 gate lines (6, 15, 21, 24 and 27 fail), and five blockers are open:

| Blocker | Status on `0fb79cd` |
|---|---|
| B2, band under the footer | open |
| B3, empty side on meeting pages | open |
| B5, rail above the h1 | open |
| B6, the new kommun note on /sok/ | new in 41d1022 |
| B7, chair's words in members' speeches | partly fixed by 41d1022 |

B1 (reduced motion) and B4 (speech-recogniser tokens) are fixed.

## What was judged

**Build 1, the full walk: commit `20bc0cd`.**
- Served at http://localhost:4180 (plain files, probe pages in `/__probe/`) and http://localhost:41061 (the same files with `vercel.json`'s headers: the CSP and `X-Robots-Tag: noindex`).
- `/build.txt` reads `20bc0cdbc8084636cec7e97f2d789a157ffdf86a` on both addresses, with no `-dirty`.
- Runner 47037079071 checked the same commit ("dist/build.txt `20bc0cdbc808`, expected `20bc0cdbc808` (GITHUB_SHA): ok"). It caught 28 of 28 planted faults with 0 false alarms, and ended **GATE RUNNER: FAIL, 1 finding** (B1).

**Build 2, the release candidate: commit `0fb79cd`.** It adds three commits to 20bc0cd: 762f831, 41d1022 and 0fb79cd.
- Served at http://localhost:4193 (plain) and http://localhost:39943 (with `vercel.json`'s headers).
- `/build.txt` reads `0fb79cdf3e52d42e41d68e77afc32f8d314cfec2` on both, read in the page and with curl. 39943 serves the CSP and `x-robots-tag: noindex` (curl headers on `/sok/`).
- The commits change four site files: `scripts/build-meetings.ts`, `scripts/site/build.ts`, `site/assets/app.js` and `site/assets/style.css`. Everything they change was checked; the rest carries over from build 1.
- **Runner 47042243500 checked this exact commit:** "dist/build.txt `0fb79cdf3e52`, expected `0fb79cdf3e52` (input expect_commit): ok". It caught 28 of 28 planted faults with 0 false alarms and ended **GATE RUNNER: PASS**.
- The two runs between the builds passed too: 47037783071 on 762f831 and 47041330386 on 41d1022.

**How it was seen.** In Brave, braved tab `designer`, as iframes at 320, 390, 1366, 1440 × 1300 and 1920 px, light and dark through `data-theme`. The real tab (1,522 px) was used for hover, the fold, the console and the "Be om Ånge" link. Pages were fetched with curl and swept with a script (`/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/chair-sweep.ts`).

**Production was not judged.** It serves the holding page.

## Standards applied

- **The Webdesign gate:** all 27 lines and the garbage-UI tells (`/home/please/.claude/skills/Webdesign/SKILL.md`).
- **A's recorded corrections:**
  - UiStandard (`/home/please/.claude/skills/Missions/References/UiStandard.md`): "No empty side"; no overlapping hit areas; every wait gets a named step and a moving indicator; weight.
  - A's 28 Oct 2026 remark on empty space at the bottom of a big screen (encoded in `Qa.ts` lines 101–106 and 196).
  - Småverk's studio rules (`feedback-smaverk-ux-rules.md`), applied as in passes 1–3 because /om/ says "Talarlistan görs av Småverk".
  - The global corrections: review standards, UI ownership, ambition, the Missions quality gate.
- **The product's own privacy text** (/integritet/).
- **Outside guidance:** WCAG 2.2 (2.5.5, 2.5.8), the Core Web Vitals and Baymard on line length, as read in pass 3 today.
- **Talarlistan still has no design notes of its own** (README only).

## Surfaces and modes

| Surface | Mode | Lines 1, 3, 5, 8 |
|---|---|---|
| `/`, `/bevakning/` | Persuade | bind |
| meeting, debate, single-speech debate, whole-meeting item, debate part, kommun, person, topic (full, one-kommun, empty), `/amne/`, `/kommuner/`, `/moten/`, `/om/`, `/integritet/`, 404 | Read | do not bind |
| `/sok/` | Operate | do not bind |

A's "No empty side" binds every mode.

## What was covered

**Pages walked on build 1:**
- `/` and `/bevakning/`.
- Meetings: Halmstad 2026-11-26, Katrineholm 2026-11-16, Tanum 2026-06-22, Hallsberg 2026-11-16, Varberg 2026-09-22, Habo 2026-11-23, Västervik 2026-11-02.
- Debate: Hudiksvall 2026-02-23 § 11. Single-speech debate: Töreboda 2026-10-20 § 9. Whole-meeting item: Lindesberg 2026-09-07 § 1. Part: Ystad 2026-11-19 § 17 `del-2/`.
- Kommun: Halmstad. Person: Elin Sjölander Landerdahl.
- Topics: `/amne/budget/`, `/amne/gruvor/` (one kommun), `/amne/integration/` (empty), and `/amne/`.
- `/kommuner/`, `/moten/`, `/om/`, `/integritet/` and `/404.html`.
- `/sok/`: empty, `?q=skolan`, `?q=budget`, `?q=qqxzv`, and "vindkraft" typed at 390.
- The three P1 pages.

**Rechecked on `0fb79cd`:**
- `/sok/?q=Ånge` and `/sok/?q=Hudiksvall` at 390, 1366 and 1920, light and dark.
- `/sok/`: empty; typed "vindkraft i Hudiksvall", "skola Mark", "Mark" and "budget"; "Rensa" after "Ånge"; "Hjalmarsson" (a person) with the filters; "Sverigedemokraterna Västervik".
- "Be om Ånge" → `/bevakning/?bevaka=Ånge#pilot` on 39943, with the console.
- Hudiksvall 2026-02-23 § 11 in both builds.
- All 1,209 sitemap pages: Whisper tokens and links to removed pages. All debate pages in both builds: the chair's words at the edges of members' turns.
- Home "För organisationer" at 390, 1366 and 1920.
- Halmstad 2026-11-26 at 1366 and Tanum 2026-06-22 at 1920 (B3); `/404.html` at 1440 × 1300 (B2); `/om/` at 1920 (B5).

**States:**
- Empty: `/sok/` before a query, the empty topic, the form sent empty, and `/sok/` after "Rensa".
- First entry: a person with two meetings, a one-kommun topic with two debates, a debate with one speech.
- Full: Halmstad's 67 points, Ystad part 2 with 241 speeches, `/amne/budget/`, and Lerum § 7 through the runner.
- Error: "namn@foretag".
- Confirmation: the endpoint stubbed in the page, so nothing left the machine.
- Not covered: "Ånge", plus "Be om Ånge".
- Privacy: the three P1 replies and the Kalix allow-list.

**Language:** Swedish only.

### Screenshots

Unless a full path is given, shots are in `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/` (written `…/` below).

| Shot | Path |
|---|---|
| Home at 390, 1366 and 1920 (light) | `…/mcp-braved-blob-1796273410112-4hzi34.jpg` |
| Home load moment frozen at 450 ms, 390 and 1366 | `…/mcp-braved-blob-1796274055168-fld2w6.jpg` |
| Home after the load moment (1,400 ms) | `…/mcp-braved-blob-1796274069827-abkqc0.jpg` |
| Hudiksvall § 11, top: 390 light, 1366 light, 1920 dark | `…/mcp-braved-blob-1796273474721-fua467.jpg` |
| Hudiksvall § 11 mid-page, the sticky rail | `…/mcp-braved-blob-1796273495053-l4w3vb.jpg` |
| Ystad § 17 part 2 mid-page: rail at 1366 light and 1920 dark, strip at 390 | `…/mcp-braved-blob-1796275369219-waolgt.jpg` |
| Person Elin Sjölander Landerdahl | `…/mcp-braved-blob-1796274089636-ugq1ds.jpg` |
| `/amne/` (390 dark, 1366 light, 1920 dark) | `…/mcp-braved-blob-1796273928071-zjweuw.jpg` |
| `/amne/gruvor/` (one kommun) | `…/mcp-braved-blob-1796274113593-uikhdk.jpg` |
| `/amne/integration/` (empty topic) | `…/mcp-braved-blob-1796274133581-r48wci.jpg` |
| `/kommuner/` | `…/mcp-braved-blob-1796273945915-1qwp35.jpg` |
| `/moten/` | `…/mcp-braved-blob-1796275358983-j3rz4b.jpg` |
| `/sok/?q=skolan` (390 dark, 1366 light, 1920 dark) | `…/mcp-braved-blob-1796273967847-2ufvh3.jpg` |
| Töreboda § 9, "Fler debatter på mötet" | `…/mcp-braved-blob-1796274143815-wlxl6h.jpg` |
| Lindesberg § 1, "Fler möten i Lindesberg" | `…/mcp-braved-blob-1796274445411-aouou6.jpg` |
| `/om/` with the contents rail | `…/mcp-braved-blob-1796274162766-6004zc.jpg` |
| `/bevakning/` pair and form, 1366 light and 1920 dark | `…/mcp-braved-blob-1796274200947-idjvqd.jpg` |
| 404 at 390, 1366 and 1920: the band under the footer (B2) | `…/mcp-braved-blob-1796274216405-ddf4g0.jpg` |
| 404 with B2's fix applied in the page, 1366 light and 1920 dark | `…/mcp-braved-blob-1796274534555-od9enk.jpg` |
| Halmstad 2026-11-26, top | `…/mcp-braved-blob-1796274271536-5ksqof.jpg` |
| Halmstad 2026-11-26, agenda: the empty right side (B3) | `…/mcp-braved-blob-1796274300644-bhws0h.jpg` |
| The same agenda with B3's fix applied in the page | `…/mcp-braved-blob-1796274431043-n67a9i.jpg` |
| Katrineholm 2026-11-16, head before B3's fix | `…/mcp-braved-blob-1796275236136-2ni227.jpg` |
| Katrineholm with B3's fix (note beside the title), 1366 light and 1920 dark | `…/mcp-braved-blob-1796275285342-ck0ki0.jpg` |
| Runner on build 1: /sok/ at 390 under reduced motion (B1) | `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/run-47037079071-artifact/fail-sok-390_light_reduced_motion.png` |
| **0fb79cd:** `/sok/?q=Ånge` at 390 dark, 1366 light, 1920 dark | `…/mcp-braved-blob-1796275620418-z0f2jf.jpg` |
| **0fb79cd:** `/sok/?q=Hudiksvall` at 390 light and 1920 light; at 1366 dark after typing "budget", the empty note box under the field (B6) | `…/mcp-braved-blob-1796275641011-9id5n1.jpg` |
| **0fb79cd:** empty `/sok/` at 390 light, and "budget" at 1366 dark and 1920 light: the empty note box (B6) | `…/mcp-braved-blob-1796275656688-kds5og.jpg` |
| **0fb79cd:** home "För organisationer", 390 light and 1366 dark | `…/mcp-braved-blob-1796276192684-g4yxa0.jpg` |
| **0fb79cd:** runner summary | `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/run-47042243500-artifact/measure/summary.md` |
| **0fb79cd:** the 343 turns with the chair's words at an edge | `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/chair-sweep-examples.txt` |

---

## Release candidate `0fb79cd`: what changed, and what it does

| Change | Result | Evidence |
|---|---|---|
| 762f831: Whisper tokens stripped | **Fixed (B4)** | 0 of 1,209 sitemap pages contain `<\|` or `&lt;\|` (every page fetched). Halmstad 2026-10-22 § 4, Kalix 2026-04-27 § 22 and Lindesberg 2026-09-07 § 1 are among them. The runner has no assert for it yet (B4's fix, part 2). |
| 762f831: reduced motion rests like full motion | **Fixed (B1)** | `style.css` line 414 is now `#search.busy .busy-bar span { width: 100%; transform: none; }`, so the bar is a still full-width line only while busy. Runner 47042243500: the 390 reduced-motion view is clean on all 16 types, including `/sok/?q=budget`. |
| 41d1022: the chair's words leave members' turns | **Partly fixed (B7)** | Phrase hits at the edges of members' turns fell from 927 to 397 (57%). **343 of 2,560 members' turns on 170 pages still start or end with the chair's words.** In § 11 they include two of Stefan Nordin's three turns. See B7. |
| 41d1022: four pages removed | Correct | 2 debates (Bjuv 2026-10-26 § 9, Hudiksvall 2026-02-23 § 7) and 2 person pages (Maria Berglund, Bjuv; Elof Hansjöns, Södertälje). In build 1 their only "speech" was the chair's procedure, e.g. Hudiksvall § 7: Adam Rydstedt, "Talarlistan är tom … Kan vi då besluta enligt kommunstyrelsens förslag?". Production never served them. No page of `0fb79cd` links to any of them (all 1,209 pages checked). |
| 41d1022: the kommun note on `/sok/` | **The note works; how it is drawn is new blocker B6** | Details below this table. |
| 0fb79cd: Pagefind filters on person pages in a hidden `data-pagefind-ignore` block | **Fixed** | `/sok/?q=Hjalmarsson`: the person hit reads "Harald Hjalmarsson. M. Moderaterna, Västervik. 27 inlägg. 1 h 13 min talartid. 3 möten." On "Sverigedemokraterna Västervik", no excerpt has a lower-case letter followed by a capital (0 glued words). The filters still work: "Västervik (23)", "Moderaterna (22)" and the rest are listed for the person query. |
| 0fb79cd: home "För organisationer" | **Pass** | "Följer du en fråga i många kommuner? Vi bevakar debatterna och mejlar dig inom en vecka efter mötet: vem som sa vad, med länk till debatten." 26 words, 3 more than before. At 390 it runs 4 lines at 16.5 px; at 1366 and 1920, 2 lines at 17 px in a 544 px column beside "Så fungerar det", top edges at y 353. The promise matches /bevakning/ ("inom en vecka efter mötet") and the data (meetings of 30 November are live on 3 December). It now says who it is for and what arrives, which the old question did not. |

**What the kommun note does.**
- **Ånge (not covered).** "**Ånge** är inte med än: Talarlistan har 42 av 290 kommuner, så träffarna nedan kommer från andra kommuner." Then "Be om Ånge" (`/bevakning/?bevaka=%C3%85nge#pilot`) and "Se vilka som är med" (`/kommuner/`). Hits: "96 träffar för ”Ånge”".
- **Hudiksvall (covered).** "**Hudiksvall** är med." and "Alla möten och debatter i Hudiksvall" (`/kommun/hudiksvall/`). Hits: 51.
- **Size and place.** The links are 44 px tall (92 × 44 and 150 × 44 at 390). The note is 327 × 147 at 390 and 928 × 95 at 1366 and 1920, on the field's edges, 12 px under it. The first hit is at y 718 at 390 and y 529 at desktop. No overlaps.
- **Contrast.** Light: text 15.3:1, link 5.49:1. Dark: 11.39:1 and 6.77:1.
- **Typed queries.** "vindkraft i Hudiksvall" shows the covered note. "skola Mark" shows none: "Mark" is a common word, so it counts only as the whole query. "Mark" alone shows the not-covered note.
- **"Be om Ånge" on 39943.** It lands on `#pilot` with "Ånge kommun" in "Vad vill ni bevaka? Ämnen, projekt, kommuner eller regioner." The console shows two navigations, no error and no CSP violation.

**What is wrong with it (B6):**
1. The empty, hidden note is still drawn: a 16 px tinted box under the field on the empty `/sok/` page and on every search that names no kommun.
2. "Rensa" leaves the note standing over an empty page.

---

## Pass 3's items: where they stand

| Pass 3 | `20bc0cd` | `0fb79cd` | Evidence |
|---|---|---|---|
| E1 empty sides (12 page types) | Partly fixed | **Partly fixed** | Clean on 15 of 16 page types at 1366 and 1920, with the runner's `emptySide()` and the same function in Brave. Sticky rails count to the end of their block. **Meeting pages still fail (B3).** On `0fb79cd`: Halmstad at 1366, right side 716 px empty at y 1680–2040 and 497 px at 2280–3600; Tanum at 1920, 359 px at 1200–1680 and 488 px at 2040–2400. |
| P1 residents named | Fixed | Fixed | The three replies read "[namn]". The runner's "a resident's name?" assert finds 0 pages in both builds. The Kalix allow-list words come from the chair's roll-call change ("Britt-Inger Nordström har avvikit därför går Erik Ström in för Oscar Peck"), so they name councillors. |
| T1 overlapping hit areas | Fixed | Fixed | Runner: 0 overlaps on 16 types in 8 views, both builds. The new note's links are 16 px apart. |
| D1 dead `#t-` links | Fixed | Fixed | Runner assert: 0 files in both builds. |
| S1 raw spacing | Fixed | Fixed | The note's CSS uses only `--s-2`, `--s-3`, `--s-4`, `--r-sm`, `--accent-bg`, `--ink` and `--tap`. Runner: 0 spaces outside the tokens. |
| W1 search wait with nothing moving | Partly fixed (B1) | **Fixed** | Full motion: a 2 px line sweeps under the field while the status reads "Söker efter ”…” …". At 390 the 124 px span crosses the 311 px bar in about 600 ms. Reduced motion: a still line, only while busy (B1 fixed). |
| Should-fix 1: openings mid-sentence | Fixed | Fixed | Every first paragraph ends at a sentence end before " …". |
| Should-fix 2: "Visa mindre" leaves the reader below | Fixed | Fixed | The speech's top goes from −1,293 to 16 px. |
| Should-fix 3: runs of one speaker in the rail | Fixed | Fixed | No adjacent rows share a speaker in Ystad part 2. |
| Should-fix 4: CSP | Fixed | Fixed | 41061 and 39943: no error and no policy violation on the pages walked. |
| Should-fix 5: drop `noindex` at release | Release step | Release step | Still served, which is correct until SHIP. |
| Should-fix 6: `data-demo` | Fixed | Fixed | |
| Should-fix 7: Säter prize recipient | Open | Open | A decides. |
| Should-fix 8: lower-case starts | Fixed | Fixed | 0 speeches start in lower case. |
| Pass 2 item 1: times play the recording | Open | Open | The time is a `<span class="t">`. |
| Pass 2 item 2: "qqxzv" | Open | Open | "1 träff för ”qqxzv”". |
| Pass 2 item 3: lane segments unreadable | Open | Open | `<span>`s with no title and no link. |
| Pass 2 item 8: lanes on phones | Open | Open | |
| Pass 2 item 9: `-dirty` | Fixed | Fixed | Both stamps are clean hashes. |
| Pass 2 item 10: Västervik "utan namn" | Open | Open | Coordinator's data. |

## The runners

| | 47037079071 on `20bc0cd` | 47042243500 on `0fb79cd` |
|---|---|---|
| Stamp | `20bc0cdbc808` = GITHUB_SHA, ok | `0fb79cdf3e52` = expect_commit, ok |
| Self-test | 28 of 28, 0 false alarms | 28 of 28, 0 false alarms |
| Worst CLS | 0.023 (/sok/ phone) | 0.023 (/sok/ phone); all others ≤ 0.001 |
| LCP | 0.59–0.73 s; /sok/ 2.40 s | 0.58–0.73 s; /sok/ 2.40 s |
| First view HTML + CSS + JS, largest | 108.9 KB (Lerum § 7) | 110.9 KB (Lerum § 7: 93.1 + 12.6 + 5.2); app.js went from 4.1 to 5.2 KB on the wire |
| Fonts | 1 file, 48.3 KB | 1 file, 48.3 KB |
| /sok/ in all | 283.6 KB | 287.1 KB (the 290-kommun list adds 8.7 KB of HTML, about 0.4 KB on the wire) |
| Taps under 44 px, sideways scroll, errors | 0, none, 0 | 0, none, 0 |
| Text asserts | 12 at 0 over 1,217 files | 12 at 0 over 1,213 files (four pages removed) |
| Result | **FAIL**: reduced motion on `/sok/?q=budget` (B1) | **PASS** |

What the runner does not see on `0fb79cd`:
- B6: an element drawn while `hidden`, and the state after "Rensa".
- B7: there is no assert for the chair's words.
- B3: its meeting picks are Västervik and Östersund, which pass.
- B2: it has no 1440 × 1300 view.
- B5: it does not compare top edges.

---

## Rulings

### 1. The four departures from E1's plan

| Departure | Ruling | Why |
|---|---|---|
| The contents rail on /om/ and /integritet/ is an `<aside>`, not a `<nav>` | **Placement accepted; the element is wrong** (should-fix 1). Not blocking. | A list of links to the page's own sections is navigation, so a screen reader should hear "navigation, På den här sidan", not "complementary". The build's comment says it is an `<aside>` because the empty-side check skips `nav`. Only `Qa.ts` does that (line 153); the runner's `emptySide()` reads all of `main` and would count a `<nav>` rail. Fix the checker, not the markup (rules, item 4). Its top edge, 32 px above the h1, is B5 and still open on `0fb79cd`. |
| The title block sits inside the two-column area | **Accepted** | The rail starts beside the title, so the first screen at 1366 and 1920 has no empty side. The rail's label lines up with the kicker (Töreboda: rail top 121, head 125). The left edge stays at x 108 on every page type, and the order at 390 is unchanged. The cost is a three-line h1 on long titles in the 36rem column, which the display size carries. |
| Home: three meeting rows instead of six cards (the one visible change at 390) | **Accepted, with should-fix 2** | The rows fill the hero's left column at desktop, as pass 3 asked, and the phone page is shorter. But the cards said what was debated and the rows do not ("Danderyd · 30 november 2026 · 7 debatterade punkter" plus a bar). Add the most-debated item's title to each row. |
| Desktop-only rails: "Fler debatter på mötet" and "Fler möten i {kommun}" on single-speech debates and whole-meeting items; "Debatterade punkter i andra ämnen" on one-kommun topics | **The first two accepted; the third accepted only as a stop-gap** (should-fix 3) | The first two hold what a reader of one debate wants next (Riksdagen and Hansard both offer neighbouring debates); on phones the pager covers it. Both are sticky and pass the check. The third fills the side with site navigation that is not about the topic; the topic's own party speaking time belongs there. |

### 2. Tap targets: Qa.ts against the runner

All five cases were measured at 390 in Brave with a WCAG 2.2 2.5.8 script (`/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/dist-pass4/__probe/wcag258.js`). For each control under 44 px it records whether the control is under 24 × 24, how many words of other text share its line box, its label, and the 24 px circle test.

| Case | Measured at 390 | Ruling |
|---|---|---|
| "Tog också upp det" names on topic pages | Links 20 px tall at 14.72 px, with 6–9 other words in the line; 59 under 24 px on `/amne/budget/`. One pair's 24 px circles meet: Catherine Öhrqvist above Agneta Hägglund, on consecutive lines. | **Qa.ts limitation.** The links sit in a line of text, so WCAG's inline exception applies (2.5.8 and 2.5.5); the runner applies it. Design should-fix 5: more line height, so even the circle test passes. |
| Mail links on /om/ and /integritet/ | "hello@smaverk.com" 147 × 21.6, "skriv till oss" 83 × 21.6, "Vindbrukskollen" 117 × 21.6, all inside sentences (9–26 other words) | **Qa.ts limitation.** Links in a sentence; no circle hits. |
| /bevakning/ small print | "integritet" 58 × 19.2 at 14.4 px; "hello@smaverk.com" 147 × 21.6; both in sentences | **Qa.ts limitation.** No circle hits. |
| Kommun source line | "Vindbrukskollen" 102 × 19.2 and "Vindkraft i alla kommuner" 164 × 19.2 at 14.4 px, with 4 other words in the line | **"Vindbrukskollen": Qa.ts limitation** (a citation). **"Vindkraft i alla kommuner"** is a navigation link parked in that line: give it the 44 px `.more` style (should-fix 4). Not blocking, because it passes 2.5.8. |
| Pagefind filter checkboxes on /sok/ | 69 inputs of 16 × 16. At 390 they sit inside closed `<details>` and are not rendered (`checkVisibility()` false), yet `Qa.ts` counts them. Opened, each has a `<label for>` of 270 × 44 that toggles it. | **Qa.ts limitation**, twice: it counts controls that are not rendered, and it measures the input without its label. |

None of the five blocks SHIP. The rule changes are under "Rules that have fallen behind", items 1 and 2.

### 3. /amne/ and Qa.ts's empty band at 1440 × 1300

Measured with `Qa.ts`'s own band function, copied unchanged to `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/dist-pass4/__probe/qa-replica.js`:

| Page at 1440 × 1300 | `20bc0cd` | `0fb79cd` | With B2's fix |
|---|---|---|---|
| `/amne/` | **360 px under the footer** | unchanged CSS | 104 px, between the last line and the footer |
| `/404.html` | **692 px** under the footer | **692 px** (footer ends at y 608; `body` min-height 0) | 80 px, between the header and the h1 |
| `/amne/integration/` | **534 px** under the footer | unchanged CSS | 122 px, between the rail's last bar and the footer |

**Ruling: the band under the footer is real and blocking (B2).**
- It is A's own remark of 28 Oct 2026 ("if the screen is big … we will get empty space at the bottom"), and it appears on every page shorter than the window, not only /amne/.
- /amne/ keeps its two columns. Going back to one column to make the page taller would reopen the empty side.

**The 80–122 px bands left after the fix are a Qa.ts limitation.** They are the section spacing itself: 80 px is exactly `--section` at desktop, a token from the Webdesign assets. The proposal is under "Rules that have fallen behind", item 3.

---

## Blocking findings and their fixes

### B1. Reduced motion: the search line rests in a different state (gate line 12): **fixed in `0fb79cd`**

762f831 scoped the reduced-motion style to the busy state:
```css
@media (prefers-reduced-motion: reduce) { #search.busy .busy-bar span { width: 100%; transform: none; } }
```
Runner 47042243500 passes the reduced-motion view.

### B2. Empty band under the footer on short pages (A, 28 Oct 2026; gate line 24): **open in `0fb79cd`**

The 404 at 1440 × 1300 still has 692 px of page ground under the footer.

**Fix** in `site/assets/style.css`: let the footer take the rest of the window, so its own fill reaches the bottom.
```css
body { min-height: 100svh; display: flex; flex-direction: column; }
body > .foot { flex: 1 0 auto; }
```
Applied in the page on build 1:
- On the 404 at 1366 × 1080 and 1920 × 1080, the footer runs from y 383 to the bottom of the window.
- `Qa.ts`'s band falls to 80–122 px on the three pages above (`…/mcp-braved-blob-1796274534555-od9enk.jpg`).
- Long pages are unaffected.

**Runner check:** add a 1440 × 1300 view of the shortest page (the 404), failing when the footer's bottom is above the window's.

### B3. Meeting pages have an empty side at 1366 and 1920 (UiStandard "No empty side"; gate lines 15, 21, 24): **open in `0fb79cd`**

Measured with the runner's own `emptySide()` (`scripts/measure.mjs` lines 481–521, run unchanged in Brave):

| Meeting | 1366 and 1920 |
|---|---|
| Halmstad 2026-11-26 | right side 716 px empty at y 1680–2040, and 497 px at y 2280–3600 (the same on `0fb79cd`) |
| Tanum 2026-06-22 | right 359 px at y 1200–1680, and 488 px at y 2040–2400 (the same on `0fb79cd`) |
| Katrineholm 2026-11-16 | right 464 px at y 0–360 (the head), and 367 px at y 1080–1680 |
| Hallsberg 2026-11-16 | right 741 px at y 600–1080, and 584 px at y 2040–2520 |
| Varberg 2026-09-22 | right 544 px at y 720–1080 |
| Västervik 2026-11-02, Habo 2026-11-23 | none |

**Causes:**
1. Runs of agenda points without debate (`div.row.quiet`) are one short line each across the full width, with nothing on the right. 14 of the 66 meetings have a run of 9 or more such points, and 11 a run of 12 or more (Tanum 31, Halmstad 28, Alingsås 23, Töreboda 2026-11-30 22).
2. When the h1 wraps to two lines (Katrineholm), the head is a left column for the first 360 px.

The runner measures only the largest and the median meeting (`pickPages()`, `scripts/measure.mjs` lines 144–173). Both have short quiet runs and a one-line h1, so it never sees this.

**Fix, in three parts.**

1. `scripts/site/build.ts`, `meetingPage()` lines 435–441: group runs of four or more quiet rows into one item, keeping every row's `id`.
   ```ts
   const row = (i: Item) => { /* today's body of the map callback, returning `<li id=…>…</li>` */ };
   const out: string[] = []; let run: string[] = [];
   const flush = () => { if (run.length >= 4) out.push(`<li class="quiet-run"><ol>${run.join("")}</ol></li>`); else out.push(...run); run = []; };
   for (const i of m.items) { if (slugOf.has(i)) { flush(); out.push(row(i)); } else run.push(row(i)); }
   flush();
   const rows = out.join("");
   ```
   Also wrap the head and the note (lines 448–452) in one block: `<div class="meeting-top"><div class="head">…</div><div class="read">${NOTE(m)}</div></div>`.

2. `site/assets/style.css`, after line 282:
   ```css
   .agenda > li.quiet-run { border-bottom: 0; }
   .agenda .quiet-run > ol { list-style: none; margin: 0; padding: 0; }
   .agenda .quiet-run > ol > li { border-bottom: 1px solid var(--line); scroll-margin-top: var(--s-4); }
   @media (min-width: 1100px) {
     .agenda .quiet-run > ol { columns: 2 22rem; column-gap: var(--s-6); }
     .agenda .quiet-run > ol > li { break-inside: avoid; }
     .meeting-top { display: grid; grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem); column-gap: var(--s-7); align-items: start; }
     .meeting-top > .read { margin-top: var(--s-2); }
   }
   ```
   Applied in the page on build 1:
   - `emptySide()` returns nothing on Halmstad, Tanum, Katrineholm, Hallsberg and Varberg at 1366 and 1920.
   - Halmstad gets 1,188 px shorter and Tanum 867 px.
   - The lanes chart moves up 41–98 px.
   - Phones are unchanged.

   Shots: `…/mcp-braved-blob-1796274431043-n67a9i.jpg` and `…/mcp-braved-blob-1796275285342-ck0ki0.jpg`.

3. `scripts/measure.mjs`, `pickPages()`: also measure the meeting with the longest run of points without debate (today Tanum 2026-06-22) and the meeting with the longest h1.

### B4. Speech-recogniser tokens printed in speeches: **fixed in `0fb79cd`**

Build 1 printed 31 tokens on 11 debate pages, e.g. Halmstad 2026-10-22 § 4: "&lt;|Nospeech|&gt; Varsågod Christofer Lundholm." 762f831 strips them; `0fb79cd` has 0 on 1,209 pages.

**Still to do:** a runner assert, so they cannot come back (Småverk 10). Add to `TEXT_ASSERTS` in `scripts/measure.mjs` (lines 179–188):
```js
{ name: "speech-recogniser token", on: "text", re: /<\|/u },
```

### B5. /om/ and /integritet/: the contents rail starts 32 px above the h1 (gate line 6): **open in `0fb79cd`**

At 1920 on `0fb79cd`, the rail's top is at y 109 and the h1's at 141, because the rail's `margin-top` is 48 px and the head's is `var(--section)` (80 px). Items side by side should share their top edge.

**Fix** in `site/assets/style.css`:
```css
.item-body > .rail.toc { margin-top: var(--section); }
```
Applied in the page: rail top 141, label 145, h1 141, at 1366 and 1920.

**Runner check:** in each two-column view, the first child of each column shares its top edge within 4 px.

### B6. The kommun note on /sok/ is drawn while hidden, and outlives "Rensa" (gate lines 6 and 27): **new in 41d1022**

**1. The hidden note is drawn.**
- `#search .kommun-note { … display: flex; … }` (`style.css`, added at the end) overrides the browser's `[hidden] { display: none }`.
- The empty note is therefore painted as a 16 px tinted box (`--accent-bg`, `padding: var(--s-2) var(--s-4)`), 12 px under the search field:
  - on the empty `/sok/` page: 327 × 16 at y 351 at 390, light `rgb(227, 241, 239)`;
  - on every search that names no kommun: `?q=budget` at 1920 light; "budget" typed at 1366 dark, `rgb(19, 51, 48)`.
- It reads as a broken progress bar or an empty notice on the product's one Operate screen, and pushes the filters and hits down 28 px.
- Shots: `…/mcp-braved-blob-1796275656688-kds5og.jpg` and `…/mcp-braved-blob-1796275641011-9id5n1.jpg`.

**2. "Rensa" leaves the note standing.**
- On `/sok/?q=Ånge` at 390, after "Rensa" the field is empty, there are 0 hits and no message. The note still reads "Ånge är inte med än: … så träffarna nedan kommer från andra kommuner." (327 × 147 at y 351).
- Pagefind's clear button empties the field without an `input` event, and `showNote()` listens only to `input`.

**Fix.**

`site/assets/style.css`, next to the note's rules:
```css
#search .kommun-note[hidden] { display: none; }
```
`site/assets/app.js`, after the `input` listener:
```js
box.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".pagefind-ui__search-clear")) showNote(""); });
```
**Runner checks** (Småverk 10), in `scripts/measure.mjs`:
- In every view: fail when any `[hidden]` element is drawn: `[...document.querySelectorAll("[hidden]")].filter(e => e.checkVisibility()).length > 0`.
- One flow: open `/sok/?q=Ånge`, click "Rensa", and expect `.kommun-note` not to be drawn.

### B7. The chair's words still sit inside members' speeches (a visible defect; the team's own cold-user blocker): **partly fixed in 41d1022**

Swept over every debate page of both builds (`chair-sweep.ts`). It counts hits of the chair's hand-over phrases ("varsågod", "har begärt ordet", "går ordet till", "Kan vi besluta/anse", "replikskiftet", "jag finner att", "votering", "därefter <Namn>") in the first 140 and last 220 characters of every turn under a member's name:

| | `20bc0cd` | `0fb79cd` |
|---|---|---|
| Hits at the start of members' turns | 238 | 110 |
| Hits at the end | 689 | 287 |
| Members' turns affected | not counted | **343 of 2,560, on 170 pages** |

A sample of 23 hits was read one by one: all 23 are the chair's words.

**The worst pages:**
- Lerum 2026-11-19 § 7, 26 turns. This is the runner's own "largest item".
- Katrineholm 2026-11-16 § 5, 19 turns.
- Katrineholm 2026-10-19 § 9, 8 turns.
- Kiruna, Varberg and Östersund pages, 7 turns each.

**Hudiksvall 2026-02-23 § 11, the coordinator's example:**

| Member | Build 1 | `0fb79cd` |
|---|---|---|
| Adam Rydstedt | ended "…Tack! Tack för det, då går ordet till Mikael Löfstam…" | ends "…vid Tigerberget. Tack!" **Fixed** |
| Kent Sjöberg 2:03 | began "Varsågod Kent." and ended "Då går ordet till Stefan Nordin…" | begins "Tack herr ordförande." and ends "Tack så mycket." **Fixed** |
| Kent Sjöberg 2:17 | began "Och därefter Gunnar Kanslert…" | begins "Ja. Bestående ingrepp." The time moved from 2:17:05 to 2:17:10. **Fixed** |
| Stefan Nordin 2:04:06 | clean | clean |
| Stefan Nordin 2:09:52 | ended "…är avslutat? Då går vi till talarlistan…" | **still ends** "Kan vi då anse att replikskiftet mellan Stefan Nordin och Sven Bergström Proline är avslutat?" |
| Stefan Nordin 2:15:18 | ended "…Tack för det. Då går ordet till Kenth Sjöberg" | **still ends** with the chair's aside "Ja, vi kanske inte ska vara för kraftiga i uttryck, men jag förstår att det var ett citat." |

**Typical residuals elsewhere:**
- Lars Larsson (SD), Halmstad § 10: "…Tack så mycket. Tack för det Lars. Och Helene har begärt genmäle på din replik. Varsågod Helene."
- Glenn Sjögren (SD), Lerum § 7: "…Tack! Vilka repliker begärs av Dennis Ramberg, Moderaterna? Varsågod!"
- Hanna Klingborg (MP), Södertälje § 11: "…tack. Ja, då var det replikskiftet avslutat. Vi går vidare på talarlistan."
- Harald Hjalmarsson (M), Västervik 2026-06-16 § 15, in the search excerpt itself: "Har Harald Hjalmarsson, Moderaterna. Varsågod Harald. Tack. …"

**Why the fix only went halfway.**
- `chairEdges()` (`scripts/build-meetings.ts`) moves only whole Whisper segments made entirely of procedure. Its comment says: "A segment that mixes the member's words with the chair's stays with the member."
- Whisper usually puts the member's last sentence and the chair's hand-over in one segment, so the hand-over stays.
- The patterns also miss "genmäle", "replikera", "replik på det", "Vilka repliker", "Nästa person på talarlistan", "då var det replikskiftet (också) avslutat", "Nu har vi det replikskiftet avslutat", the chair's thanks "Tack för det <Förnamn>." and the call "Har <Namn>, <Parti>. Varsågod <Förnamn>."

**Fix**, in `scripts/build-meetings.ts`:

1. **Cut at sentences inside the edge segments.** After today's segment pass, split the first and the last segment of the member's part into sentences (the same `[^.!?…]+[.!?…]*` split `segKind()` uses).
   - Move the leading run of sentences that are procedure, hand-over or next-speaker to the chair's turn before.
   - Move the trailing run to the chair's turn after. Take the fillers inside that run with it, but not a filler that comes before it ("Tack så mycket." stays the member's).
   - Set the cut time by the character share within the segment.
   - The member's own sentences are never cut, which keeps the promise in the comment.
2. **Widen the patterns:**
   ```ts
   // HANDOVER, add:
   /begär(?:t|s)? (?:ordet|replik|genmäle)|vill (?:också )?replikera|har (?:\p{Lu}\p{Ll}+ )+(?:replik|genmäle)|replik på (?:det|detta)|vilka repliker|nästa (?:talare|person på talarlistan)/iu
   // CHAIR_PROC, add:
   /(?:är|var) (?:det )?replikskiftet(?: också)? avslutat|har vi (?:det )?replikskiftet avslutat|vi går (?:vidare|tillbaka) (?:på|till) talarlistan/iu
   // NEXT_SPEAKER, add the call:
   /^(?:(?:nu |då )?har\s+)?\p{Lu}\p{Ll}+(?:[ -]\p{Lu}\p{Ll}+)+,\s*\p{L}+(?:erna|partiet)?[.!]?$/u
   // and the chair's thanks, when a hand-over follows:
   /^tack (?:för det|så mycket),? \p{Lu}\p{Ll}+[.!]?$/u
   ```
3. **Unnamed turns.** A turn under "Talare utan namn" whose sentences are mostly procedure goes to the chair. Hudiksvall § 11 at 2:21:38 is 336 words of the chair running the vote ("Jag finner att … Votering är begärd …").
4. **Runner assert** (Småverk 10). Count members' turns whose first 140 or last 220 characters match the chair's grammar above. Fail above 0, with a reviewed allow-list for true exceptions. Today's count is 343.

---

## Should-fix (not blocking)

1. **The contents rail as navigation.** In `prose()` (`scripts/site/build.ts`), use `<nav class="rail toc" aria-labelledby="toc-h">` and change `Qa.ts` as in rules item 4.
2. **Home rows: say what was debated.** In `meetingRow()`, add the title of the meeting's longest debate as a second line, one line high, ellipsised: `.list .top { display: block; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`.
3. **Topic rails: the topic's party speaking time.** Add "Talartid per parti" as rank bars to every topic rail. On one-kommun topics it replaces "Debatterade punkter i andra ämnen". Keep that list on empty topics, where the runner's page assert requires it.
4. **"Vindkraft i alla kommuner" on kommun pages:** move it into its own `<p class="more"><a …>`, a 44 px row.
5. **"Tog också upp det" lines:** `.quote p.also { line-height: 1.9; }`, so consecutive names sit 28 px apart and the 24 px circles stop meeting.
6. **The skip link:** give `.skip` `min-height: 44px` at rest too.
7. **404: offer the way on.** Add the three latest meetings and the topic chips under the two buttons. This is NN/g's 404 advice, and it gives a short page something worth the screen.
8. **`site/assets/app.js`:** `var form` is declared twice in one function scope (the pilot block, and the search block's `.pagefind-ui__form` lookup). Rename the second to `sform`.
9. **The kommun note: Habo and Håbo.** "Habo" (Jönköping, not covered) gets "Habo är inte med än", while "Håbo" is covered at `/kommun/habo/`. When the name with å, ä and ö folded to a and o matches a covered kommun, add "Menar du Håbo?" with its link.
10. **Carried:**
    - Pass 2's items 1, 2, 3 and 8: the times play the recording; "qqxzv" gives 1 hit; lane segments become links with a title; lanes on phones.
    - Item 10 and the Säter prize recipient are with the coordinator and A.
    - Drop `noindex` in the SHIP deploy.

---

## The gate (27 lines)

The verdict is for `0fb79cd`; the `20bc0cd` column shows where build 1 differed.

| # | `0fb79cd` | `20bc0cd` | Evidence |
|---|---|---|---|
| 1 | PASS | PASS | Persuade. At 390 the home strip is at y 466–1055, 64% inside the first 844 px. The /bevakning/ email is at 516–1062, 60%, at the limit. `0fb79cd` changes only the lower home paragraph. |
| 2 | PASS | PASS | Home "Sök" is 52 px tall at y 382–434. The /bevakning/ button is 46 px. |
| 3 | PASS | PASS | The h1 is 36 px Source Serif 4 against 17.1 px body at 390 (2.1×), tracking −0.02em. |
| 4 | PASS | PASS | Colours only in the token blocks; 3 radii; no shadow. The note's CSS uses tokens only. Runner: 0 spaces and 0 times outside tokens. |
| 5 | PASS | PASS | The Persuade pages use the width; their empty-side check is clean at 1366 and 1920. |
| 6 | **FAIL** | **FAIL** | B5: the rail is 32 px above the h1 on /om/ and /integritet/ (y 109 against 141 on `0fb79cd`). B6 (new): an empty 16 px box adds 28 px of stray space under the search field. Otherwise left edge x 108 on every type, rail text at x 732, rows share edges. |
| 7 | PASS | PASS | The colour tokens are unchanged since pass 3, so pass 2's contrast holds (muted 5.50:1 light, 7.21:1 dark). New note: text 15.3:1 and link 5.49:1 light; 11.39:1 and 6.77:1 dark. |
| 8 | PASS | PASS | Home: 7 animations at 390 and 11 at 1366, from 150 to 1,170 / 1,330 ms; shots `…fld2w6` (450 ms) and `…abkqc0` (1.4 s). Text and button do not move. |
| 9 | PASS | PASS | Rows turn `--accent-bg` under a real pointer with a 150 ms transition; 3 px focus ring; press scale .97. The note's links share these styles. |
| 10 | PASS | PASS | 12 of 15 page types have a live visual; /om/, /integritet/ and 404 are exempt. |
| 11 | PASS | PASS | Figures count to values already in the HTML; bar widths are in the HTML (`--w`). |
| 12 | PASS (runner) | **FAIL** (runner) | B1: 47037079071 failed it; 47042243500 passes on `0fb79cd`. |
| 13 | PASS (runner) | PASS (runner) | Worst CLS 0.023 (/sok/), others ≤ 0.001. |
| 14 | PASS | PASS | "vindkraft" typed at 390 gives 12 hits, the first at y 558. Nothing animates while typing; the note updates on input without motion. |
| 15 | **FAIL** | **FAIL** | Tell 1 (a page that is one narrow column) on meeting pages at 1366 and 1920 (B3). No column of more than three sibling boxes; no glyph icons. |
| 16 | PASS | PASS | Skip link; every field labelled; empty submit gives 4 Swedish errors with focus on Namn; "namn@foretag" sets `aria-invalid` with the message 4 px under the field; the confirmation takes focus. The note has `role="status"`. |
| 17 | PASS (runner) | PASS (runner) | 0 targets under 44 px at 390 with WCAG's inline exemption; no sideways scroll at 320 or 390; 0 overlaps. The note's links are 44 px tall. Smallest text 14.4 px. |
| 18 | PASS | PASS | Lanes by position and label; share bars with a text form; numbers on rank bars. |
| 19 | PASS (runner) | PASS (runner) | First view at most 110.9 KB of HTML + CSS + JS (Lerum § 7). 1 font file, 48.3 KB. LCP 0.58–0.73 s; /sok/ 2.40 s. Own host only. |
| 20 | PASS | PASS | CSP served: no error and no violation on home, Hudiksvall § 11, `/sok/?q=budget`, `/bevakning/` (build 1), `/sok/?q=Ånge` and `/bevakning/?bevaka=Ånge` (`0fb79cd`). Runner: 0 errors on 16 types. No links to the four removed pages. |
| 21 | **FAIL** | **FAIL** | The weakest screen is Halmstad 2026-11-26 at 1366 and 1920, mid-agenda: 1,320 px of one-line rows with the right half empty (`…bhws0h`). Beside OpenCouncil's meeting it reads as a long ruled list; the gap is density. Live visual on 12 page types, none on 3 (all exempt). |
| 22 | PASS | PASS | Load moment frozen and finished; the busy line mid-sweep (measured); a hover under a real pointer; a fold closed with the scroll-back. `0fb79cd` adds no animation. |
| 23 | PASS | PASS | At 390: typed search; empty form; one wrong field; confirmation. On `0fb79cd`: "Ånge" → note → "Be om Ånge" → the form with "Ånge kommun". The walk found B6's stale note, counted under line 27. |
| 24 | **FAIL** | **FAIL** | "No empty side" (B3) and A's 28 Oct remark (B2). The rest: the table below. |
| 25 | PASS | PASS | Brand, crumbs and h1 at x 108 on every walked type at 1366; one header and one footer; `scrollbar-gutter: stable`. |
| 26 | PASS | PASS | Runner form check: `novalidate`, 4 of 4 messages, 0 browser bubbles. The prefill is Swedish. |
| 27 | **FAIL** | PASS | B6: after "Rensa" the status "… så träffarna nedan kommer från andra kommuner" stands over no hits. |

**Totals:**
- **`0fb79cd`: 22 PASS, 5 FAIL** (lines 6, 15, 21, 24 and 27). B7 blocks outside the 27 lines.
- **`20bc0cd`: 22 PASS, 5 FAIL** (lines 6, 12, 15, 21 and 24). B4 blocked outside the lines.

## A's recorded corrections, one by one (`0fb79cd`)

| Rule | Result | Evidence |
|---|---|---|
| UiStandard: No empty side (A, 2026-12-03) | **FAIL** | Meeting pages (B3). Every other type passes. |
| A, 28 Oct 2026: no empty space at the bottom of a big screen | **FAIL** | B2: the 404 has 692 px at 1440 × 1300; /amne/ 360 px and the empty topic 534 px on build 1, with unchanged CSS. |
| UiStandard: no overlapping hit rectangles | PASS | Runner and Brave: 0. |
| UiStandard: every wait over a second gets a named step and a moving indicator | PASS | "Söker efter ”…” …" plus the sweeping line. Reduced motion rests correctly (B1 fixed). |
| UiStandard: weight | PASS | Runner, line 19. |
| The product's privacy text | PASS | P1 fixed. The two removed person pages held only the chair's procedure. The Säter prize recipient is A's call. |
| Småverk 1: few words | PASS | Home copy 108 → 111 words (the new paragraph has 26). The note is 18 words and 2 links, shown only when a kommun is named. |
| Småverk 2: everything lines up | **FAIL** | B5 (32 px) and B6 (an empty box under the field). |
| Småverk 3: nothing spills on a phone | PASS | Runner: no sideways scroll at 320 or 390. |
| Småverk 4: the demo shows the mechanism | PASS | Unchanged. |
| Småverk 6 and 11: no permanence wording | PASS | |
| Småverk 8: honest about limits | PASS | The note says plainly "Ånge är inte med än: Talarlistan har 42 av 290 kommuner". The home promise matches /bevakning/ and the data. The method note covers machine transcription; B7 is a defect, not a hidden limit. |
| Småverk 9: the quality pass before shipping | PASS so far | Nothing public. |
| Småverk 10: every fix adds a gate check | **FAIL** | No runner check yet for B4's tokens, B7's chair words, B6's drawn `hidden` element, B3's outlier meetings, B2's short page or B5's top edges. |
| Småverk 12, 13, 15, 16 | PASS | Counts from data; only the own host; one shell; nothing about how it is built. |
| Global: review standards; UI ownership; ambition; the Missions quality gate | PASS | Benchmark reused from pass 3 (today); 390, 1366 and 1920, light and dark; rules flagged; next improvements. |

## Benchmark

Reused from pass 3, checked live today: Riksdagen webb-tv, OpenCouncil.gr, UK Hansard, TheyWorkForYou, Hamlet and citymeetings.nyc (see that file). No judgement here needed a new look.

- **Gaps closed since pass 3:** the width gap (rails beside the text, filters beside the hits). The not-covered note is a step none of them takes: Riksdagen and Hansard cover one parliament and never need to say "not covered".
- **Gaps that remain:**
  - playback at the time (Riksdagen, Hamlet, OpenCouncil);
  - summaries or chapter titles (citymeetings, OpenCouncil);
  - party minutes per subject (OpenCouncil);
  - **attribution.** Hansard and Riksdagen print the chair's procedure as the chair's (Hansard: "Mr Speaker"; Riksdagen: "Talmannen"), and so must Talarlistan (B7).

## Rules that have fallen behind (proposals; A decides, nothing was changed)

1. **`Qa.ts` tap targets** (lines 54–58 and 187) do not follow WCAG 2.2.
   - Apply the inline exception (2.5.5 and 2.5.8) to links inside a sentence or a line of text.
   - Count a control's `<label>` as part of its target.
   - Skip controls that are not rendered (`checkVisibility()`), and the parked skip link.
   - Evidence: ruling 2. The runner already applies the inline exception.
2. **Gate line 17** (`SKILL.md` line 169) says "tap targets at least 44 px" with no exception, while the runner applies WCAG's.
   - Add: "Links inside a sentence or a line of text are exempt, as in WCAG 2.5.5 and 2.5.8; a checkbox's target includes its label; no two targets' hit areas overlap."
3. **`Qa.ts`'s empty band** (lines 101–106 and 196) allows 64 px anywhere, which is below the Webdesign section token (5rem, 80 px at desktop).
   - Keep 64 px under the last painted element and above the first.
   - Allow up to twice the section token (160 px) between two painted elements.
   - Vertical r10c (208 and 262 px), the case the rule was written for, still fails. Talarlistan after B2 passes.
4. **`Qa.ts`'s empty-side check skips every `nav`** (line 153), which pushed a contents list into an `<aside>`.
   - Skip only the page chrome (`body > header`, `body > footer`), as the runner does.
5. **`Qa.ts`'s words, grade and media checks ignore the page's mode** (lines 33, 190 and 192).
   - It counts English syllables on Swedish text (Flesch–Kincaid), allows 240 words on a 9,000-word debate, and wants a demo in the first phone screen of a legal page.
   - Take the mode from the gate: apply the word budget and the first-screen visual to Persuade pages only, and use LIX for Swedish.
6. **Text size.** `Qa.ts` blocks text under 15 px (lines 63 and 188); gate line 17's floor is 14 px. Talarlistan's secondary text is 14.4–14.7 px. A decides which floor binds.
7. **Runner sampling and state checks** (`scripts/measure.mjs`). The largest and the median page of a type miss layout outliers (B3), and a page load never sees a state bug (B6).
   - Add picks by risk: the meeting with the longest run without debate, the meeting with the longest h1, a one-kommun topic, an empty topic, a single-speech debate, a whole-meeting item, and the shortest page at 1440 × 1300.
   - Add "no `[hidden]` element is drawn" to every view.
   - Add one clear step on /sok/.
   - Proposed for the gate itself, as a line 23 addendum: "undo or clear each state the walk entered, and check nothing of it remains."
8. **Carried from pass 3:**
   - gate line 5 against "No empty side";
   - the 75ch unit;
   - internal links in line 20 (`0fb79cd` removed four pages; a link sweep is cheap, and this one found 0 dead links);
   - the CLS threshold: 0.05 in line 13, still 0.1 in `BUDGET.cls` (`scripts/measure.mjs` line 23);
   - the gate's sizes: 1280 against A's 1366 and 1920;
   - an INP line;
   - `ReferenceBar.md` has no records product.

## Reach (A's 2026-11-27 rule)

- **The scarce thing is unchanged:** a growing archive of named speeches across kommuner. It passes the clock and weekend tests, and B7 is part of what makes it trustworthy enough to cite.
- **First arrival is still search.** The not-covered note is good reach design: someone searching their own kommun gets a one-tap "Be om Ånge", which is the demand signal Gate 0 needs, captured in the product rather than asked for by A. Nobody can arrive while production is a holding page with `noindex`.
- **Effort check:** this is the fourth design pass today, with no outside user yet. Five blockers remain:
  - B2, B5 and B6: CSS lines;
  - B3: a build regrouping;
  - B7: a pattern change.

  Fix them, ship, and let the first "Be om <kommun>" requests say which kommuner come next.

## Next improvements (to pass the leaders)

1. **The live speaking order.** Mark the speech in view in the rail with `aria-current="true"` from an IntersectionObserver, and scroll the rail with it. Riksdagen's list is not tied to reading, and no one else has the order at all.
2. **Hear it where it was said** (carried). Every time stamp and rail row opens the kommun's recording at that second. Riksdagen, Hamlet and OpenCouncil play at the time; with the rail, Talarlistan would pass all three. First move: list each player's start-time parameter.
3. **Party speaking time per subject, across kommuner** (should-fix 3, grown). Each topic page shows who talks about the subject, by party and by kommun, over time. OpenCouncil shows party minutes per subject within one meeting; nobody shows them across 42 kommuner.

VERDICT: DO NOT SHIP
