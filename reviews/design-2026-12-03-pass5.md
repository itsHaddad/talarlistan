# Talarlistan design review, pass 5, 2026-12-03

Reviewer: Designer agent. This follows pass 4 (`reviews/design-2026-12-03-pass4.md`, DO NOT SHIP for `0fb79cd`, 22 of 27).

**Verdict for the release candidate `2ca0a7c`: DO NOT SHIP.** It passes 25 of 27 gate lines (21 and 24 fail), and five blockers are open:

| Blocker | Status on `2ca0a7c` |
|---|---|
| B3, empty side on meeting pages | 64 of 66 meetings fixed; 2 still fail |
| B7, the chair's words in members' speeches | narrowed from 343 turns to 6 on the runner's grammar (all six are members' own words); about 48 more in wording the runner does not check |
| B8, members' speeches filed under the chair | new since `0fb79cd` |
| B9, Arboga 2024-05-30: a debate under the wrong item | new since `0fb79cd` |
| B10, the empty /sok/ page is blank below the field | missed by pass 4 |

B1, B2, B4, B5 and B6 are fixed.

## What was judged

**The release candidate: commit `2ca0a7c`** ("The chair's thanks by name, cut from 19 member turns").
- Served at http://localhost:4199 (plain files, probe pages in `/__probe/`) and http://localhost:45285 (the same files with `vercel.json`'s headers).
- `/build.txt` reads `2ca0a7ce0332fbd5d5e1fa9eb41d81568b1f1042` on both addresses (curl), and in the page at 4199 and 45285.
- 45285 serves the CSP and `x-robots-tag: noindex` (curl headers on `/sok/`).
- **Runner 47054574707 checked this exact commit:** "dist/build.txt `2ca0a7ce0332`, expected `2ca0a7ce0332` (input expect_commit): ok". It caught 35 of 35 planted faults with 0 false alarms, every text assert is at 0, and it ended **GATE RUNNER: PASS**.

**The commits since pass 4:** 9875c3d, ddef9ad, 9227c77 and 2ca0a7c.
- 9875c3d and ddef9ad carry every CSS, JS and template change: B2, B3, B5, B6, the B4 and B7 asserts, speaking time, the clock, the anchors and the kommun-page links.
- 9227c77 and 2ca0a7c change only the text of 18 and 19 turns, plus the `?v=` asset stamp.
- Layout was measured on 4199 while it served 9227c77 and again on `2ca0a7c`. The CSS and templates are identical in both, and the numbers matched.

**How it was seen.**
- In Brave, braved tab `designer`, as iframes at 390, 1366, 1440 × 1300 and 1920 px, light and dark through `data-theme`. The real tab (1,522 px) was used for the console on 45285 and for typing on `/sok/`.
- Every page was fetched with curl and swept with scripts in `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/`:
  - `sweep5.ts`: links, tokens, ids and the chair's grammar, in both builds;
  - `resid.ts`: a wider chair grammar;
  - `overcut.ts` and `overcut2.ts`: members' words inside the chair's turns;
  - `openings.ts`: the meeting's opening inside a debate.

**Production was not judged.** It serves the holding page.

## Standards applied

As in pass 4:
- the Webdesign gate (`/home/please/.claude/skills/Webdesign/SKILL.md`);
- UiStandard's "No empty side" and its other rules;
- A's 28 Oct 2026 remark on empty space at the bottom of a big screen;
- Småverk's rules;
- the global corrections;
- the product's privacy text.

Talarlistan still has no design notes of its own.

**Modes:**
- Persuade: `/` and `/bevakning/`.
- Operate: `/sok/`.
- Read: every other page.

A's "No empty side" binds every mode.

## What was covered

**Pages checked on `2ca0a7c` (or on 9227c77, with the same CSS and templates):**
- **All 66 meeting pages:** the runner's own `emptySide()` at 1366 and 1920.
- **All 1,205 sitemap pages:** links (1,211 unique internal paths), speech-recogniser tokens and duplicate ids.
- **All 455 debate pages:**
  - the chair's words at the edges of members' turns, with the runner's grammar and with a wider one;
  - members' words inside the chair's turns;
  - the meeting's opening inside a debate.
- **Long pages, the gap before the footer:** home, Halmstad 2026-11-26, Hudiksvall 2026-02-23 § 11, `/amne/`, `/kommuner/`, Halmstad, `/om/`, a person page and `/amne/budget/`.
- **Short pages:** `/404.html`, `/amne/` and `/amne/integration/` at 1440 × 1300, and the 404 at 1920 × 1080.
- `/om/` and `/integritet/` at 1366 and 1920.
- **`/sok/`:**
  - empty;
  - `?q=budget`;
  - `?q=Ånge`, then "Rensa";
  - "budget" typed, then cleared.
- **On 45285, with the console:** home, Hudiksvall § 11 (fold opened), Halmstad 2026-11-26, `/bevakning/` and `/sok/?q=Ånge`.
- **Debates read in full where the sweeps pointed:**
  - Lerum 2026-11-19 § 7 and § 8;
  - Vallentuna 2026-11-09;
  - Bjuv 2026-10-26 § 5;
  - Arboga 2024-05-30;
  - Hudiksvall 2026-02-23 § 11.

**States:**
- Empty: `/sok/` before a query and after "Rensa".
- Full: Halmstad's 67 points, and Lerum § 7 through the runner.
- First entry: Halmstad 2026-10-15, a meeting with two debates.
- The rest is unchanged since pass 4.

**Language:** Swedish only.

### Screenshots

Unless a full path is given, shots are in `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/` (written `…/` below).

| Shot | Path |
|---|---|
| Halmstad 2026-10-15, end of the agenda: 390 light, 1366 light, 1920 dark (B3, still open) | `…/mcp-braved-blob-1796281837963-q068ek.jpg` |
| Sunne 2026-11-23: 390 dark; 1366 light and 1920 dark with B3's fix applied in the page | `…/mcp-braved-blob-1796281874803-invwcj.jpg` |
| `/sok/`: empty at 390 light; `?q=budget` at 1366 dark; `?q=Ånge` after "Rensa" at 1920 light (B6 fixed; B10 at 1920) | `…/mcp-braved-blob-1796281899293-o5z3xp.jpg` |
| Lerum § 7, end of Dennis Ramberg's speech, 390 dark (B7); Vallentuna 2026-11-09, the fold, 1366 light (B8); Bjuv § 5, the fold, 1920 dark (B8) | `…/mcp-braved-blob-1796281978402-c8a9qn.jpg` |
| 404 at 1440 × 1300 light (B2 fixed); `/om/` 1366 light and `/integritet/` 1920 dark (B5 fixed) | `…/mcp-braved-blob-1796282017452-u7k3yw.jpg` |
| Halmstad 2026-10-15 at 390 and 1366, light | `…/mcp-braved-blob-1796281796498-rg30th.jpg` |
| Runner summary, `2ca0a7c` | `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/run-47054574707-artifact/measure/summary.md` |
| B7: the 67 hits of the wider grammar | `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/resid-hits.txt` |
| B8: the chair's turns holding members' words | `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/overcut2-hits.txt` and `overcut-new.txt` |

---

## Release candidate `2ca0a7c`: what changed, and what it does

| Change | Result | Evidence |
|---|---|---|
| **B2:** `body` a flex column at `min-height: 100svh`; `body > .foot { flex: 1 0 auto }` | **Fixed** | 404 at 1440 × 1300: the footer runs from y 383 to 1300, the window's bottom. `/amne/` and `/amne/integration/` at 1440 × 1300: footer bottom 1300. 404 at 1920 × 1080: 1080. Long pages keep their gap before the footer (82–116 px, the same as block layout) except `/amne/`: 106 px against 82 (should-fix 2). Runner: `footerGap()`, with plants. |
| **B3:** quiet runs of four or more in two columns from 1100 px; `.meeting-top` grid | **Mostly fixed** | `emptySide()` is clean on 64 of 66 meetings at 1366 and 1920. These include every meeting pass 4 named: Halmstad 2026-11-26, Tanum, both Katrineholm meetings, Hallsberg, Varberg 2026-09-22, Alingsås and Töreboda 2026-11-30. **Two still fail**, see B3 below. The runner's new picks (Tanum, Katrineholm 2026-09-21) pass. |
| **B5:** `.item-body > .rail.toc { display: block; margin-top: var(--section) }` | **Fixed** | Rail top 141 and h1 top 141 on `/om/` and `/integritet/` at 1366 and 1920. Runner: `topEdges()`. |
| **B6:** `#search .kommun-note[hidden] { display: none }`; the "Rensa" handler | **Fixed** | Empty `/sok/` at 390: the note is hidden and not drawn; no `[hidden]` element is drawn. `?q=budget` at 1366 dark: the same; "140 träffar för ”budget”" sits right under the field. `?q=Ånge` at 1920: the note is drawn (95 px). After "Rensa", the note is hidden, the field empty, and there are 0 hits. Runner: `hiddenDrawn()` and a clear run. |
| **B4:** the token assert | **Fixed** | "speech-recogniser token": 0, with a plant. 0 tokens on 1,205 pages. |
| **B7:** `chairEdges()` cuts at sentences; reviewed cuts (53 in `2ca0a7c`); the runner assert with an allow-list | **Narrowed, not closed** | On the runner's nine patterns, 6 of 2,554 members' turns, all on the allow-list (ruling 1); 343 on `0fb79cd`. Turns ending in the chair's thanks by name: 3, all members' own closings (my sweep agrees). Still open: about 48 turns in wording outside the nine patterns (B7), and new over-cuts (B8). |
| Speaking time counts speech (`t.spoke`) | **Correct** | Katrineholm's list agrees with the person pages: Johan Söderberg 46 min first, Björn Wahlund 19. |
| Clock calibration (`agendaFit`, `titleClock`) | **Hudiksvall correct; Arboga wrong in a new way (B9)** | Hudiksvall 2026-03-30: each debate opens with its own announcement. Arboga 2024-05-30: § 4 onward start right, but the new un-numbered "Interpellationer" item holds the meeting's opening and the tertial-report debate. |
| Unique turn anchors | **Fixed** | 0 duplicate ids on 1,205 pages. |
| Two debate pages removed (Gävle 2026-11-23 § 5, Västervik 2026-06-16 § 5) | **Correct** | 1,205 pages (1,209 before). The clock also moved Västervik 2026-06-16 § 20, Hudiksvall 2026-03-30 § 6, and Arboga § 5 and § 14. It added Hudiksvall § 19 "Motion – Yalla Trappan" and Arboga "Interpellationer". No page links to a removed page: 0 broken of 1,211 internal paths. |
| Kommun pages' top-25 links (`personPath(p.kommun.slug, …)`) | **Fixed** (missed by pass 4, see ruling 2) | 0 broken links. The runner has a link check. |
| 9227c77: 18 turns of leftovers; 2ca0a7c: 19 thanks and calls by name | **Correct as far as they go** | Stefan Nordin 2:15:18 now ends with his own quotation. The thanks that are followed by more of the chair's words are still inside members' turns, e.g. Jennie Littgren (V), Ystad § 17: "Tack så mycket, Jenny Littgren, Vänsterpartiet. Vi bara ajournerar oss lite grann …" (B7). |

## Pass 4's items: where they stand

| Pass 4 | `0fb79cd` | `2ca0a7c` | Evidence |
|---|---|---|---|
| B1 reduced motion | Fixed | Fixed | Runner 47054574707: reduced-motion views clean. |
| B2 band under the footer | Open | **Fixed** | Above. |
| B3 empty side on meetings | Open | **2 of 66 left** | B3 below. |
| B4 tokens | Fixed | Fixed, with an assert | |
| B5 rail above the h1 | Open | **Fixed** | |
| B6 the note on /sok/ | New | **Fixed** | |
| B7 the chair's words | Partly fixed | **Narrowed** | B7 below. |
| Should-fix 1–10 | Open | Open | The coordinator: next after the blockers. |
| Pass 2 items 1, 2, 3, 8; item 10; the Säter prize recipient | Open | Open | |

## The runners

| | 47053705589 on 9227c77 | 47054574707 on `2ca0a7c` |
|---|---|---|
| Stamp | `9227c776c19a`, ok | `2ca0a7ce0332`, ok |
| Self-test | 35 of 35, 0 false alarms | 35 of 35, 0 false alarms |
| Text asserts (15) | 0 hits over 1,209 files | 0 hits, including "the chair's words at the edge of a member's turn" |
| INP stand-in (Lerum § 7, "Läs hela inlägget") | 32 ms | 40 ms (48, 40, 32) |
| LCP | 0.60–0.76 s; `/sok/?q=budget` 2.46 s | 0.61–0.81 s; `/sok/?q=budget` 2.46 s |
| Worst CLS | 0.023 (`/sok/`); others ≤ 0.001 | the same |
| Largest first view, HTML + CSS + JS | Lerum § 7: 93.7 + 12.8 + 5.2 = 111.7 KB | Lerum § 7: 93.7 + 12.8 + 5.2 = 111.7 KB |
| Taps under 44 px, sideways scroll, errors | 0, none, 0 | 0, none, 0 |
| Result | PASS | **PASS** |

The coordinator reports run 47053048838 on ddef9ad as a success; I did not re-read it.

**What the runner does not see on `2ca0a7c`:**
- **B3:** it measures picked meetings, and the two failing meetings are not among them.
- **B7:** the assert knows nine phrases. Pass 4's fix, item 2, asked for the wider grammar.
- **B8:** nothing checks for members' words inside the chair's turns.
- **B9:** nothing checks for the opening inside a debate.
- **B10:** its only short-page view at desktop is the 404.

---

## Rulings

### 1. Does a six-entry list of members' own words meet "fail above 0, with a reviewed allow-list for true exceptions"?

**Yes, for what the assert checks. But the assert checks too little, so B7 stays open.**

Each entry was read in its transcript, and each is the member's own words:

| Turn | Words | Reading |
|---|---|---|
| Joen Sjölander (M), Västervik 2026-11-02 § 26, 5:51:56 | "Jag gissar på att vi tar en votering …" | his prediction |
| Malin Sjölander (M), the same item, 6:18:14 | "Vad kommer hända i den voteringen?" | her question |
| Anne Olofsdotter (M), Ystad § 17, 4:35:18 | "Så det är bara varsågoda och kör efter arbetsskor." | her figure of speech |
| Christian Eberstein (KD), Lerum § 7, 3:12:58 | "… för nu är det bara replikskifte …" | his remark |
| Fredrik Ängdervik (MP), Lerum § 7, 4:01:05 | "… när ett replikskifte redan är igång?" | his point of order |
| Peter Asp-Vilén (SD), Hudiksvall 2026-02-23 § 23, 2:55:08 | "Jag har begärt ordet. Tack ordförande …" | his own opening |

The check works in both directions:
- it fails on any hit that is not listed;
- it fails on any listed entry that is no longer found (`scripts/measure.mjs` lines 315–320).

Each entry quotes its words and gives a reason (`data/chair-edges-ok.json`).

**The condition.** The rule was "fail above 0" on the grammar in pass 4's fix, item 2. The runner kept the nine sweep patterns (`scripts/measure.mjs` line 271), so the turns in B7 below pass unseen.
- Widen the grammar (B7, fix 1).
- Add the true exceptions it finds to the list, each with its words and its reason. About ten are already known:
  - Roger Hedlund's request for an adjournment;
  - Harald Hjalmarsson's "om du nu som ordförande ska ajournera kaffe";
  - Daniel Gynnerfelt's point of order;
  - Vincent Nordgren's "vi går till punkt 11";
  - nominations "på punkt 5".

### 2. What pass 4 missed

- **The broken kommun-page links.** In 20bc0cd and 0fb79cd, the top-25 speaker links on kommun pages went to `/kommun/undefined/politiker/…`: 25 on Halmstad alone. My pass-4 sweep checked links to removed pages, not every internal link. The team found it, fixed it and added a link check. Today's sweep of all 1,211 internal paths finds 0 broken.
- **The empty `/sok/` at desktop (B10).** Pass 4 judged the empty state only at 390.

---

## Blocking findings and their fixes

### B3. Two meeting pages still have an empty side at 1366 and 1920 (UiStandard "No empty side"; gate line 24)

Every meeting was measured with the runner's own `emptySide()` at 1366 and 1920:

| Meeting | 1366 and 1920 |
|---|---|
| Halmstad 2026-10-15 | right side 793 px empty at y 960–1320 |
| Sunne 2026-11-23 | right side 606 px empty at y 1440–1800 |
| The other 64 | clean |

**Cause.** Each page ends with a run of two quiet points ("§ 10 Valärenden", "§ 11 Anmälan om ändrat gruppledarskap"; "§ 18 …", "§ 21 …"), then "Ämnen på mötet". Runs shorter than four stay as full-width rows of short text. Each run is exactly 360 px, the limit.

**Fix.**

1. `scripts/site/build.ts` line 454: group runs of two or more quiet points, not four.
   ```ts
   const flush = () => { if (run.length >= 2) out.push(`<li class="quiet-run"><ol>${run.join("")}</ol></li>`); else out.push(...run); run = []; };
   ```
   Applied in the page:
   - Halmstad 2026-10-15 and Sunne 2026-11-23 return no empty run at 1366 or 1920.
   - Tanum and Halmstad 2026-11-26 stay clean.
   - Phones are unchanged: below 1100 px the run is a plain list.

   Shot: `…/mcp-braved-blob-1796281874803-invwcj.jpg`.

2. `scripts/measure.mjs`: run `emptySide()` on **every** meeting page at 1366 and 1920, not only on the picks. It needs no screenshots: 132 page loads, about a minute.

### B7. The chair's words still sit at the edges of about 48 members' turns, in wording the runner does not check

**How they were found.** A wider grammar (`resid.ts`) checks the first 140 and last 220 characters of all 2,554 members' turns. It finds 67 turns. I read every hit:
- about 48 are the chair's words;
- about 10 are members' own words;
- the rest are unclear.

**Where they are.** Eleven are on Lerum 2026-11-19 § 7, the runner's own "largest item". Nine of them:

| Member | The turn ends (or is) |
|---|---|
| Dennis Ramberg (M), 1:36:07 | "… Tack för mig! Tack så mycket och då har vi replik begärd av Glenn Sjögren, Sverigedemokraterna." |
| Glenn Sjögren (SD), 51:46 | "… Tack för ordet. ¶ Näste man på talarlistan är Robert Lindeblom, från C…" |
| Annelie Ängdervik (MP), 1:17:42 | "… Bifall till Miljöpartiets budget. ¶ Tack! Tack så mycket! Och då har vi en replik begärd a…" |
| Miriam Lilja (KD), 1:28:45 | "… Tack för ordet. ¶ replik begärd av Renée Bengtsson …" |
| Renée Bengtsson (S), 1:31:54 | "… Tack så mycket. ¶ Replik begärd av Miriam …" |
| Fredrik Ängdervik (MP), 1:46:13 | "… ¶ Tack! Tack så mycket! Vår första person på talarlistan är Anders Johansson …" |
| Eva Andersson (C), 2:50:25 | "… Tack så mycket. ¶ Fredrik Engdevik får replik." |
| Vincent Nordgren (M), 4:42:35 | "… Tack så mycket och med det så står ingen nyttigare på talarlistan. ¶ Innan vi går vidare …" |
| **Eva Andersson (C), 5:01:48** | **the whole turn:** "Går vidare till punkt 9, riktlinjer för elitidrottsstöd i Lerums kommun." |

Elsewhere:
- Viktor Lundblad (M), Lerum § 8, 5:20:40, begins "Emanuel Fyrbacken utgår, och Vänsterpartiet har ingen ersättare. Vi har kommit till punkt 10 …".
- Gävle 2026-11-23 § 4, Roger Hedlund (SD): "… Ni har hört hur vi har ersatt. Då klubbar vi det. Har vi på talarlistan …".
- Gävle § 8, Elizabeth Puhls (SD): "… Då går vi vidare på talarlistan. ¶ Då har vi Vanja Dahlén från Sverigedemokraterna."
- Ystad § 17: Jennie Littgren (V) and Sverker Meyer (M), 1:53:07 and 8:06:15. Ystad § 17, part 2: Marcus Bräutigam (L), whose turn opens "Då ser jag inte att det är fler på talarlistan. Därmed avslutar vi debatten om gymnasienämnden …".
- Kiruna § 12 and § 16: "Ingen på talarlistan. Är det då fullmäktiges mening …".
- Skurup § 15, Varberg 2026-09-22 § 34, Sigtuna § 12, Laholm (five turns), Kalix (two), Hudiksvall 2026-02-23 § 3 ("Kan vi då med de svaren anse …"), and Västervik 2026-11-02, items 5 and 23 b–d (five turns).
- Shot of Dennis Ramberg's ending at 390 dark: `…/mcp-braved-blob-1796281978402-c8a9qn.jpg`.

**Fix.**

1. **Widen the runner's grammar** (`scripts/measure.mjs` line 271): add these to `CHAIR_WORDS`.
   ```js
   /replik (?:begärd|begärt) (?:av|från)|(?:har|med) replik på|får replik\b|vilka repliker|begär(?:t|s)? (?:replik|genmäle)/iu,
   /(?:ingen|inga|inget|inte (?:fler|några))(?: fler| mer| ytterligare| nyttigare)?(?: talare)? på talarlistan|näste? (?:man|talare|person) på talarlistan|första (?:person|talare) på talarlistan|går vi vidare på talarlistan/iu,
   /ajourner\p{L}*|bryta för (?:fika|kaffe)|fikan har kommit/iu,
   /(?:^|[.!?¶] )(?:och )?(?:då |nu )?(?:går|gå|tar) (?:vi )?(?:vidare )?(?:till )?(?:punkt|ärende)(?: nummer)? \d+/iu,
   /kan vi (?:då )?(?:med [^.?!]{1,30} )?(?:besluta|anse)|är det (?:då )?fullmäktiges mening|kan (?:då )?fullmäktige (?:också )?(?:besluta|fastställa)|frågar (?:jag )?fullmäktige|debatten (?:är )?(?:därmed )?avslutad|avslutar vi debatten|klubbar vi/iu,
   ```
2. **Teach the build the same forms**, so the sentence cut in `chairEdges()` finds them without hand cuts:
   - as calls (`hand`): "replik begärd av …", "… får replik", "… har replik på …", "Näste man / Vår första person på talarlistan är …", "går vi vidare på talarlistan";
   - as the chair's procedure (`chair` or `stop`): "ingen (fler) på talarlistan", "Kan vi då med de svaren anse", "är det fullmäktiges mening", "debatten är avslutad", "klubbar vi", "ajournerar", "bryta för fika", "(Då) går vi vidare till punkt N".

   A member's turn made only of these, like Eva Andersson's 5:01:48, then goes to the chair through the existing `fo < 0` branch.
3. **Review what the wider assert finds.** Cut the rest in `data/chair-cuts.json`, and put the true exceptions on `data/chair-edges-ok.json` (ruling 1).

### B8. Members' speeches are filed under "Ordföranden och övrigt" and hidden in the fold (new since `0fb79cd`)

**What it is.** At least 20 of the chair's turns, on 19 debate pages, hold a member's own words after the chair's call: 1,726 words. These are speeches, replies and motions. They are labelled "Ordföranden och övrigt" and sit inside the closed "Ordförandens ord och korta inpass" fold. The member is missing from the speaking order and from their speaking time.

On `0fb79cd`, the same test (a speech opening after the first sentence of a chair's turn of 60 words or more) found 0. Chair's turns of 60 words or more went from 1 to 161.

**Examples:**
- **Bjuv 2026-10-26 § 5, 14:59, in the fold:** "Har vi någon mer som begär ordet? Där har jag, Linda Fareli har begärt ordet. Tack fru ordförande, presidium ledamöter … Jag vill bara yrka bifall till förslaget …". Her motion is under the chair, and the rail lists her nowhere.
- **Vallentuna 2026-11-09, 2:45:10, 160 words:** "Då går ordet till Sanna Anpaschi. Socialdemokraterna. Tack herr ordförande. Ordförande, jag fastnade faktiskt för två saker här …". Also 3:00:00: "Då tar vi Torbjörn Einarsson. Ulf Sellgren, lite siffror här. Vår budget för 2027 är 755 miljoner …".
- Håbo § 7, 1:21:00 (Liberalerna, 155 words).
- Halmstad 2026-11-26 § 6, 1:35:44 ("Varsågod Kristoffer. Tack så mycket herr ordförande … Vi Moderater …").
- Hudiksvall 2026-02-23 § 23, 2:52:58 (Ruben Andrén's reply, 131 words).
- Varberg 2026-09-22 § 24, 2:56:36 ("… Jag vill bara yrka bifall till liggande förslag …").
- Lerum § 7: 3:59:11, 4:49:12 and 4:58:23.
- Gävle 2026-06-15 § 19, 8:20:08.
- Shots: Vallentuna at 1366 light and Bjuv at 1920 dark, `…/mcp-braved-blob-1796281978402-c8a9qn.jpg`.

**Cause.** Two paths in `chairEdges()` (`scripts/build-meetings.ts`):
1. **Lines 306–307.** A call late in a turn, with the next speaker's words after it, is split off only when those words can go to the next turn (`toNext`) or back to this speaker (`self`). Otherwise `split` is false, and the chair's part takes everything from the call to the end: `text(mB, split ? carryFrom : n)`.
2. **The merge at line 321.** A turn with no name and under 60 words counts as `chairish`. It is folded into the moved chair's part next to it, even when it opens like a speech ("Tack fru ordförande …").

**Fix**, in `scripts/build-meetings.ts`:
```ts
type Out = Turn & { moved?: true; own?: true };
// lines 305–316: the words after the call never go to the chair
if (mB < n) {
  const after = carryFrom >= 0 && carryFrom < n, chairEnd = after ? at(carryFrom) : t.end;
  out.push({ start: endM, end: chairEnd, speaker: null, label: null, text: text(mB, after ? carryFrom : n), moved: true });
  if (after && self) out.push({ ...t, start: chairEnd, end: t.end, text: text(carryFrom, n) });
  else if (after && toNext) { /* today's carry to the next turn, unchanged */ }
  else if (after) out.push({ start: chairEnd, end: t.end, speaker: null, label: null, text: text(carryFrom, n), own: true });
}
// line 321: a speech without a name is never the chair's
const chairish = (t: Out) => !t.speaker && !t.hidden && !t.own && (t.moved || (wordCount(t.text) < 60 && !OPENING.test(t.text)));
// line 330: drop `own` with `moved`
return merged.map(({ moved, own, ...t }) => (moved ? { ...t, chair: true as const } : t));
```
**Name the split-off words.** When the call's target (`tg`) matches exactly one speaker of the meeting, give the words that speaker. Otherwise they show as "Talare utan namn" in the running order. Either is better than the fold.

**Runner assert** (`scripts/measure.mjs`, next to `CHAIR_EDGE`): "a member's words in the chair's turn". In each `div.turn.chair`, after the first sentence that is a call, fail on 12 or more words containing:
```js
/\b(?:jag|vi) (?:yrkar|vill (?:yrka|börja|bara|också|säga)|tycker|anser|menar|föreslår)\b|\byrka(?:r)? (?:bifall|avslag|återremiss)|\bbifall till\b/iu
```
- Keep a reviewed allow-list for the rare chair who speaks to the matter.
- Plant a fault: "Varsågod Per. Tack ordförande. Jag yrkar bifall till förslaget …".
- Today it finds 20 turns (`overcut2.ts`).

### B9. Arboga 2024-05-30: the tertial-report debate is titled "Interpellationer", and opens with the meeting's opening (new since `0fb79cd`)

**What the page shows.** `/kommun/arboga/2024-05-30/2-interpellationer/` is a debate with 4 inlägg under the h1 "Interpellationer". In `data/meetings/arboga-2024-05-30.json` the item is `n: null, start: 0, end: 1343.97`. It holds:
- **"Talare utan namn", 0:00, 908 words:** the welcome ("God kväll allihopa och välkomna till vårt sammanträde …"), the roll call, the five added items, and then the KS chair's presentation, ending "Jag yrkar bifall till kommunstyrelsens förslag till beslut. Tack!".
- **Marianne Samuelsson (L), 12:58:** "Rickard Fallqvist är ju inte här idag. Han har skickat några kommentarer till tertialrapporten …".
- "Talare utan namn", 14:23, 599 words: "socialnämndens prognos visar noll resultat …".
- Bo Molander (S), 21:03: "… yrka bifall till kommunstyrelsens förslag …".
- The chair, 21:47: "Kan vi då gå till beslut? Där har Jonna Lindman, Marianne Samuelsson, och Martin Nyqvist och Bo Molander yrkat …".

This is the tertial report, a decision. It is not interpellations. Named politicians are shown debating the wrong item, and the meeting's opening is printed as the debate's first speech.

The `openings.ts` scan of all 455 debate pages finds no other debate that opens with the welcome and roll call outside "Inledning" or "Hela mötet". On `0fb79cd`, this debate sat inside the unlinked "Inledning" (hidden, not wrong).

**Fix.**
1. **Data.** Take the item before § 4 from Arboga's protocol of 2024-05-30 (the tertial report, with its number) and put it in the agenda source. Drop the un-numbered "Interpellationer": it is the notice's section heading, and the interpellations are § 17 and the added items 21 and 23.
2. **The clock.** An item never starts at 0 when "Inledning" exists. Split the 0:00 turn where the chair announces the first item, so the welcome and the roll call stay in "Inledning" and the KS chair's presentation opens the debate.
3. **Runner assert:** "the meeting's opening inside a debate". A debate other than "Inledning" or "Hela mötet" fails when its first turn's first 400 characters match:
   ```js
   /välkomna? till (?:dagens |kvällens |vårt |detta )?(?:sammanträde|möte)|vi börjar (?:nu )?med upprop/i
   ```
   Today it finds this one page.

### B10. The empty /sok/ page is a field over blank ground (A, 28 Oct 2026; gate lines 21 and 24): missed by pass 4

**What it is.** `#search { min-height: 100svh }` (`site/assets/style.css` line 419) keeps a window's height for the results. Before a query, that space is empty:

| View | Field ends | Footer starts |
|---|---|---|
| 1920 × 1000 | y 321 | y 1337 |
| 390 × 1000 | y 339 | y 1331 |

- At 1920 × 1080 the first screen is about 70% blank, and the footer is below the fold.
- This is the page the "Sök" link in the header opens, and the state "Rensa" returns to.
- It is A's 28 Oct remark ("empty space at the bottom" of a big screen) on the product's one Operate page.
- Shot: `…/mcp-braved-blob-1796281899293-o5z3xp.jpg`, 1920 light.

**The leaders, live today:**
- Riksdagen's empty search shows categories with counts ("Alla (676,018)", "Ledamöter (3,535)", "Webb-tv (29,061)"), "Populära sökningar", the latest propositions and the latest decisions. Content runs to y 2,988.
- Hansard's shows the House, date and sort filters, and four help sections, before any query.

**Fix: ways in, in the reserved space, gone once a query is typed. No JS change.**

`scripts/site/build.ts`, `searchPage()` (line 812): wrap the mount, and add a start panel after it. Reuse the home's "Ämnen" chips (line 740) and `meetingRow()` (line 755).
```ts
const tries = ["budget", "vindkraft", "skola", "äldreomsorg", "bostäder"];
`<div class="search-wrap"><div id="search" data-kommuner="${esc(JSON.stringify(list))}"></div>
<section class="search-start" aria-label="Förslag">
  <div><h2>Prova</h2><ul class="chips big">${tries.map(q => `<li><a class="chip" href="/sok/?q=${encodeURIComponent(q)}">${q}</a></li>`).join("")}</ul>
  <h2>Senast debatterat</h2><ul class="list">${latest.slice(0, 5).map(meetingRow).join("")}</ul></div>
  <div><h2>Ämnen</h2>${/* the home's topic chips, with counts */""}</div>
</section></div>`
```
`site/assets/style.css`:
```css
#search { min-height: 0; }
.search-wrap { min-height: 100svh; }
.search-wrap:has(.pagefind-ui__drawer:not(.pagefind-ui__hidden)) .search-start { display: none; }
.search-start { margin-top: var(--s-6); }
@media (min-width: 1100px) { .search-start { display: grid; grid-template-columns: minmax(0, 1fr) minmax(16rem, 22rem); column-gap: var(--s-7); } }
```

**Why this works:**
- Pagefind marks its drawer `pagefind-ui__hidden` while the field is empty: measured, and again after "Rensa". So the panel shows exactly in the empty state.
- The wrapper keeps the window's height, so the footer never moves (no new CLS).
- The panel is plain HTML, so it adds nothing to the LCP path.

**Runner check:** a 1920 × 1080 view of `/sok/` with no query. It fails when more than 30% of the first screen has no ink.

---

## Should-fix (not blocking)

1. **404: show the way on** (pass 4's should-fix 7). After B2 the footer takes 917 of the 404's 1,300 px at 1440. Add the three latest meetings and the topic chips under the buttons.
2. **The gap before the footer on `/amne/`** is 106 px, against 82–98 elsewhere: the flex body keeps the last child's margin. Add `main > :last-child { margin-bottom: 0; }`.
3. **Speech-recogniser loops in members' turns:**
   - Peter Asp-Vilén (SD), Hudiksvall § 11, 2:10:26, ends "Vi har inte heller rekommenderat. Det har vi inte." twice;
   - Miriam Lilja (KD), Lerum § 7, 1:32:37: "… lönerliga löner för löneringar".

   Drop a sentence pair repeated word for word right after itself, with a reviewed list for real repetition.
4. **The chair's thanks without a name after a member's close:** "Tack. Tack för det." (Sven Bergström Trolin, 1:52:00) and "Tack! Tack för det!" (Gunnar Kanslätt, 2:19:30). Low priority.
5. **`/sok/?q=budget` LCP is 2.46 s on the phone profile**, against 2.5 s (2.40 s in pass 4). Keep B10's panel in the HTML.
6. **Carried from pass 4:**
   - should-fix 1–6 and 8–10: the toc as `<nav>`; what the home rows debated; topic rails; "Vindkraft i alla kommuner"; "Tog också upp det" line height; the skip link; `var form`; "Menar du Håbo?";
   - pass 2's items 1, 2, 3 and 8;
   - drop `noindex` in the SHIP deploy.

---

## The gate (27 lines)

The verdict is for `2ca0a7c`. The `0fb79cd` column is pass 4's.

| # | `2ca0a7c` | `0fb79cd` | Evidence |
|---|---|---|---|
| 1 | PASS | PASS | Persuade templates unchanged since `0fb79cd`. The flex body does not move the first screen; runner home and `/bevakning/` views clean. |
| 2 | PASS | PASS | Unchanged: home "Sök" 52 px, `/bevakning/` button 46 px. |
| 3 | PASS | PASS | Unchanged. |
| 4 | PASS | PASS | The new CSS uses tokens only (`--s-2`, `--s-4`, `--s-6`, `--s-7`, `--section`, `--line`). Runner: 0 spaces and 0 times outside tokens. 3 radii, no shadow. |
| 5 | PASS | PASS | Persuade pages unchanged. |
| 6 | PASS | **FAIL** | B5 fixed (141 = 141 at 1366 and 1920; runner `topEdges()`). B6's stray box is gone. Should-fix 2 is a 24 px difference. |
| 7 | PASS | PASS | Colour tokens unchanged; every shot in both themes. |
| 8 | PASS | PASS | Unchanged. |
| 9 | PASS | PASS | Unchanged. |
| 10 | PASS | PASS | Unchanged: 12 of 15 types have a live visual; 3 are exempt. |
| 11 | PASS | PASS | Unchanged. |
| 12 | PASS (runner) | PASS (runner) | 47054574707: reduced-motion views clean. |
| 13 | PASS (runner) | PASS (runner) | Worst CLS 0.023 (`/sok/` phone); others ≤ 0.001. |
| 14 | PASS | PASS | "budget" typed: hits in 362 ms; nothing animates while typing. |
| 15 | PASS | **FAIL** | Meeting pages now fill both columns at 1366 and 1920. No page is one narrow column. The two 360 px tails are counted under 24. |
| 16 | PASS | PASS | Unchanged. "Rensa" is Pagefind's `<button>`. |
| 17 | PASS (runner) | PASS (runner) | 0 taps under 44 px at 390; no sideways scroll at 320 or 390; 0 overlaps. |
| 18 | PASS | PASS | Unchanged. |
| 19 | PASS (runner) | PASS (runner) | Largest first view 111.7 KB (Lerum § 7). 1 font file, 48.3 KB. LCP 0.61–0.81 s; `/sok/` 2.46 s (should-fix 5). |
| 20 | PASS | PASS | 45285: home, Hudiksvall § 11 (fold opened), Halmstad 2026-11-26, `/bevakning/` and `/sok/?q=Ånge` log only navigations: no error, no CSP violation. 0 broken internal links of 1,211. |
| 21 | **FAIL** | **FAIL** | The weakest screen is now the empty `/sok/` at 1920: a heading, a field and blank ground. Riksdagen's and Hansard's empty searches show ways in (B10). Meeting pages are no longer the weakest. |
| 22 | PASS | PASS | Load moment unchanged; busy line; fold opened; "Rensa" seen in the flow. |
| 23 | PASS | PASS | At 390: "Ånge" → note → "Rensa" → note gone; typed search; the form. What the reader finds on the way is B8. |
| 24 | **FAIL** | **FAIL** | "No empty side": 2 meetings (B3). A's 28 Oct remark: the empty `/sok/` (B10). B2 is fixed. |
| 25 | PASS | PASS | One header and one footer on every type; the flex body keeps the chrome full width. |
| 26 | PASS | PASS | Swedish only. |
| 27 | PASS | **FAIL** | B6 fixed: after "Rensa" no status stands. |

**Totals:**
- **`2ca0a7c`: 25 PASS, 2 FAIL** (lines 21 and 24). B7, B8 and B9 block outside the 27 lines.
- **`0fb79cd`: 22 PASS, 5 FAIL** (lines 6, 15, 21, 24 and 27).

## A's recorded corrections, one by one (`2ca0a7c`)

| Rule | Result | Evidence |
|---|---|---|
| UiStandard: No empty side (A, 2026-12-03) | **FAIL** | B3: Halmstad 2026-10-15 and Sunne 2026-11-23. The other 64 meetings and every other type pass. |
| A, 28 Oct 2026: no empty space at the bottom of a big screen | **FAIL** | B2 fixed (404, `/amne/`, empty topic). B10: the empty `/sok/`. |
| UiStandard: no overlapping hit rectangles | PASS | Runner: 0. |
| UiStandard: every wait gets a named step and a moving indicator | PASS | Unchanged. |
| UiStandard: weight | PASS | Line 19. |
| The product's privacy text | PASS | Unchanged. Arboga's roll call names councillors in their public role. |
| Småverk 1: few words | PASS | No new copy. |
| Småverk 2: everything lines up | PASS | B5 and B6 fixed. |
| Småverk 3: nothing spills on a phone | PASS | Runner. |
| Småverk 4: the demo shows the mechanism | PASS | Unchanged. |
| Småverk 6 and 11: no permanence wording | PASS | |
| Småverk 8: honest about limits | **FAIL** | The fold says "Ordförandens ord och korta inpass", and on 19 pages it holds members' speeches and motions (B8). |
| Småverk 9: the quality pass before shipping | PASS so far | Nothing public. |
| Småverk 10: every fix adds a gate check | PASS | Pass 4's blockers each have a check now: `footerGap`, the picks, the token assert, `topEdges`, `hiddenDrawn` and the clear run, the chair assert, links. Their reach is B3's and B7's fixes. |
| Småverk 12, 13, 15, 16 | PASS | Unchanged. |
| Global: review standards; UI ownership; ambition; the quality gate | PASS | Benchmark live today; 390, 1366 and 1920 in both themes; rules flagged; next improvements. |

## Benchmark (checked live today, 2026-12-03, in Brave)

| Product | What it shows | For Talarlistan |
|---|---|---|
| TheyWorkForYou, "Business of the House", 26 Nov 2026 (https://www.theyworkforyou.com/debates/?id=2026-11-26b.470.0) | 86 speeches. The Speaker's 4 interjections are each a separate speech under his name, median 9 words ("I call the acting Shadow Leader of the House."). | The chair's words stand apart, and no member's words sit under the chair (B7, B8). |
| UK Hansard search (https://hansard.parliament.uk/search), empty | "Find in Hansard" with the House, date and sort filters before any query, and help on searching, filtering, the graph and advanced search. It fills the first screen (ink to y 781 in a 736 px window). | B10 |
| Riksdagen search (https://www.riksdagen.se/sv/sok/), empty | Categories with counts, "Populära sökningar", latest propositions, members, laws, EU documents, committee reports and decisions. Ink to y 2,988. | B10 |
| OpenCouncil, Athens, 30 Nov 2026 (https://opencouncil.gr/athens/nov30_2026_2/subjects/cmx607q0207y4p4ocaqgpkxup) | A subject page: a summary, "Τοποθετήσεις (14)" (each position under a named speaker with a role such as Δήμαρχος), then the same subject over time in the city (5) and in other cities (5). The chair's procedure is not a position. | The fold is the right idea; a member's position must never go into it. |
| citymeetings.nyc, City Council, 7 Jan 2026 (https://citymeetings.nyc/meetings/new-york-city-council/2026-01-07-1200-pm-stated-meeting/) | A summary and typed chapters: INVOCATION (1), REMARKS (51), VOICE VOTE (1), VOTE OUTCOME (2). Every motion and nomination is a chapter named for its mover ("Council Member Sandra Ung moves to continue the 2024-2025 rules of the council"). | Motions by mover (next improvement 1); Linda Fareli's motion under the chair (B8) is what they never do. |

Outside guidance as read in pass 3 today: WCAG 2.2 (2.5.5, 2.5.8), Core Web Vitals (LCP 2.5 s, INP 200 ms, CLS 0.1) and Baymard on line length.

**Where Talarlistan already leads:**
- The not-covered note ("Ånge är inte med än …").
- The speaking-order rail.
- Topics across 42 kommuner.

**Gaps that remain:**
- attribution (B7, B8, B9);
- the empty search (B10);
- playback at the time;
- summaries or chapters;
- motions by mover.

## Rules that have fallen behind (proposals; A decides, nothing was changed)

1. **Measure the class, not a sample.** Gate runner rule and `scripts/measure.mjs`: checks that need no screenshot (empty side, footer gap, drawn `[hidden]`, top edges) run on every page of a type.
   - Evidence: B3's picks pass while 2 of 66 meetings fail. All 66 were measured in Brave in about a minute.
2. **An attribution line for records products.** `SKILL.md`, a new line 28, or an addendum to 24: "Every quoted word sits under the speaker and the item it belongs to. The runner asserts both directions (the chair's words in members' turns, members' words in the chair's turns) and the item, each with a reviewed allow-list."
   - Evidence: B7, B8 and B9 block outside the 27 lines.
   - Hansard, TheyWorkForYou and citymeetings attribute every interjection and every motion.
3. **Empty states show ways in.** An addendum to gate line 23: "An empty state offers examples, recent items or categories, never a bare field over blank ground; measure it at 1920."
   - Evidence: Riksdagen and Hansard (live today); B10.
4. **`ReferenceBar.md` still has no records product.** Add TheyWorkForYou's debate page and Riksdagen's search, with today's measurements.
5. **Carried from pass 4, items 1–8**, still undecided: `Qa.ts` tap targets; line 17's exception; `Qa.ts`'s empty band; its `nav` skip; mode-aware checks; the text-size floor; runner sampling (now item 1); the pass-3 carry-overs.

## Reach (A's 2026-11-27 rule)

- **The scarce thing is unchanged:** a growing archive of named speeches across kommuner. B7, B8 and B9 are about whether it can be cited: a quote under the wrong name or item costs the trust that makes it worth linking to.
- **First arrival is still search.** B10's start panel is reach work too: a first visitor who taps "Sök" gets ways in instead of a blank page. Nobody can arrive while production is a holding page with `noindex`.
- **Effort check:** this is the fifth design pass today, with no outside user yet. The blockers left are mostly data accuracy (B7, B8, B9), which is the moat and worth the effort, plus two small layout fixes (B3: one number; B10: one panel). Fix them, ship, and let the first "Be om <kommun>" requests say what comes next.

## Next improvements (to pass the leaders)

1. **Motions by mover.** Extract every yrkande (bifall, avslag, återremiss, tillägg) with who made it. Show "Yrkanden" at the top of each debate, and on person pages ("yrkade avslag i 4 debatter").
   - citymeetings names each motion's mover in one city; nobody does it across 42 kommuner.
   - It needs B8 first: the mover's words must be under the mover.
2. **Hear it where it was said** (carried). Every time stamp and rail row opens the kommun's recording at that second, as Riksdagen, Hamlet and OpenCouncil do.
3. **Party speaking time per subject, across kommuner** (carried). OpenCouncil shows it within one meeting.

VERDICT: DO NOT SHIP
