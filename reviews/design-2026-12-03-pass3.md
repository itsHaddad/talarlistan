# Talarlistan design review, pass 3, 2026-12-03

Reviewer: Designer agent. This follows pass 2 (`reviews/design-2026-12-03-pass2.md`, DO NOT SHIP, 22 of 27) and pass 1 (`reviews/design-2026-12-03.md`).

## What was judged

**The build.** http://localhost:4174/, a frozen copy of commit `8b0f418`.
- `/build.txt` reads `8b0f41806498119e6394849ceb40a3c7fb13e41e` (curl, 2026-12-03).
- 1,216 pages: the sitemap plus /sok/ and 404. `/__probe/` was ignored.
- Seen in Brave, braved tab `designer`, as iframes in the 1,522 px window at 320, 390, 1366 and 1920 px, light and dark through `data-theme`.
- Whole-build scans, by HTTP GET to localhost:4174 only:
  - every `#t-` link;
  - the first-view weight of every page;
  - every long-speech opening;
  - every page with a withheld public turn.

**The runner.** Run 47022428337 measured main at `da47ee8` and passed.
- `git diff --stat 8b0f418 da47ee8` lists only `scripts/measure.mjs` (7 lines in, 2 out). So the runner built the same site sources as the judged build. The only output file that differs is `/build.txt`.
- The run checked its own stamp: "build.txt da47ee85…, expected da47ee85… (GITHUB_SHA)".
- It measured its own served copy, not an address. That is enough for this verdict. Line 19 is measured again on the deployed preview (release steps, under S9).

**Production was not judged.** It serves a holding page (the B0 ruling below).

**Verdict: DO NOT SHIP.** 19 of the 27 gate lines pass and 8 fail: lines 4, 5, 6, 15, 17, 21, 23 and 24.

**What pass 2 asked for is done.** Lines 12, 13 and 19 now pass on the runner:
- worst CLS 0.024;
- LCP 0.56–0.66 s, and 2.48 s on /sok/;
- every first view under 120 KB, now that each speech is printed once and long debates are split.

Also done: the kicker's "· § n" is gone, two residents' names are now "[namn]", and the runner checks the form, the breadcrumb and the duration tokens.

**A's new rule fails on 12 of 15 page types.** "No empty side" (A, 2026-12-03, UiStandard):
- At 1366 and 1920, 440–915 px of the container is empty on every debate, part, person and topic page, and on /amne/, /moten/, /kommuner/, /sok/, /om/ and /integritet/.
- The lower halves of home and /bevakning/ are the same.
- This finding alone fails lines 5, 15, 21 and 24.

**Three faults were already in pass 2's build, and pass 2 did not check for them.** That is on the review, not on the build:
- hit areas that overlap their neighbours (line 17);
- 47 links to speeches that are not on the page (line 23);
- spacing outside the token block (lines 4 and 6).

**Privacy.** Three replies still name the resident. There are five pages with a withheld public turn, and these replies are on three of them (P1).

**One wait has nothing moving:** the first search on a phone (W1).

---

## Standards applied

**The gate.** The Webdesign gate, all 27 lines, with the garbage-UI tells (`/home/please/.claude/skills/Webdesign/SKILL.md`).

**A's recorded corrections:**
- Global: review standards and UI ownership (2026-11-23), ambition (2026-11-27) and the Missions quality gate (2026-09-18).
- UiStandard (`/home/please/.claude/skills/Missions/References/UiStandard.md`):
  - "No empty side" (A, 2026-12-03);
  - "no two interactive hit rectangles may overlap";
  - "every wait over a second: a named step in human words and a moving indicator".

**Småverk's studio rules** (`feedback-smaverk-ux-rules.md`). I applied them as in passes 1 and 2, because /om/ says "Talarlistan görs av Småverk". The S9 ruling explains why the release steps bind either way.

**The product's own privacy text:** /integritet/, "Vad vi publicerar".

**Outside guidance:**
- WCAG 2.2: 2.5.8 was read today.
- The Core Web Vitals.
- Baymard on line length, read today.

Talarlistan still has no design notes of its own; it has a README only.

## Surfaces and modes

| Surface | Mode | Gate lines 1, 3, 5, 8 |
|---|---|---|
| `/` (home) and `/bevakning/` | Persuade | bind |
| meeting, debate, debate part (`…/del-N/`, new), kommun, person, topic, `/amne/`, `/kommuner/`, `/moten/`, `/om/`, `/integritet/`, 404 | Read | do not bind |
| `/sok/` | Operate | do not bind |

A's "No empty side" binds every mode.

## What was covered

**Routes.** All 15 page types.

**Pages walked:**
- `/`, `/bevakning/`, `/kommuner/` and `/moten/`
- `/amne/` and the topic `/amne/budget/`
- the kommun page `/kommun/halmstad/`
- the meeting `/kommun/vastervik/2026-11-02/`
- the debates Hudiksvall 2026-02-23 § 11 (Tigerberget), Ystad 2026-11-19 § 17 (the budget) with its part 2, and Lerum 2026-11-19 § 7 and § 8
- the person Elin Sjölander Landerdahl (Västervik)
- `/sok/` with `?q=budget`, plus "vindkraft" typed at 390 and "skolan" typed at 1366
- `/om/`, `/integritet/` and `/404.html`
- the five pages with a withheld public turn: Halmstad 2026-11-26 § 3, Säter 2026-11-26, Kalix 2026-04-27 § 22, Varberg 2026-10-20 § 8 and Varberg 2026-09-22 § 7

**States:**
- *Empty:* `/sok/` before a query; the /bevakning/ form sent empty.
- *Full:*
  - Ystad § 17 part 2: 25,646 words.
  - `/moten/`: 66 meetings.
  - `/amne/budget/`.
- *Errors:* "namn@foretag" in the e-post field.
- *Confirmation:* shown with the endpoint stubbed inside the page (`fetch` replaced, `form.submit` blocked). Nothing left the machine.
- *Privacy:* every page with a withheld public turn, read for names.

**Language.** Swedish only.

### Screenshots

All are in `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/`, where pass 2's are.

| Shot | Path |
|---|---|
| Hudiksvall § 11 at 1366 (light) and 1920 (dark), in the speeches: the empty right side | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267803913-vw7j89.jpg` |
| Home, "Så fungerar det" and "För organisationer", at 1366 (light); /bevakning/ "Piloten i vinter" and the form at 1366 (dark) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267820459-2vefgb.jpg` |
| /kommuner/ "Alla kommuner efter län" at 1366, with 915 px empty; /bevakning/ "Så fungerar det" at 1366 | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796268234738-kw89bc.jpg` |
| /sok/ with "skolan" typed at 1366: filters stacked above the hits and the right side empty. A long speech opened at 1366 (dark) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267869969-8s88wd.jpg` |
| Hit areas drawn: Hudiksvall § 11 at 390 and 320, and /amne/budget/ at 390. Red and blue boxes overlap | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267839160-mm2anj.jpg` |
| Home load moment frozen at about 450 ms, at 390 and 1366 (bars mid-draw) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267385247-fb1eib.jpg` |
| The same pages after the load moment | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267399090-ltd8he.jpg` |
| /sok/ with "vindkraft" typed at 390 (dark); /bevakning/ errors with "namn@foretag" at 390 (dark) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267433688-p4dlfi.jpg` |
| /bevakning/ confirmation at 390 (endpoint stubbed) | `/home/please/.claude/projects/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/tool-results/mcp-braved-blob-1796267887838-wxqq93.jpg` |
| Benchmark: UK Hansard; TheyWorkForYou; Riksdagen | `…/mcp-braved-blob-1796267317598-u349st.jpg`; `…/mcp-braved-blob-1796267926000-5dm7xm.jpg`; `…/mcp-braved-blob-1796267938261-andjjr.jpg` |
| Benchmark: Hamlet (two); citymeetings.nyc; OpenCouncil.gr | `…/mcp-braved-blob-1796267945696-6min07.jpg`, `…/mcp-braved-blob-1796267953408-f3bnjv.jpg`; `…/mcp-braved-blob-1796267960105-j0k1gm.jpg`; `…/mcp-braved-blob-1796267975321-eii9yr.jpg` |

In the last two rows, `…` is the same tool-results folder.

---

## Pass 2's items: where they stand

| Pass 2 | Now | Evidence |
|---|---|---|
| L19: the first view too heavy | Fixed | Each speech is printed once (`splitHead`). A debate over budget is split into `del-N/` parts, with a part line, a pager, a breadcrumb and `#t-` forwarding; I checked part 1 to 2, part 2 to 1, and the meeting to each part. No page is over 120 KB. The heaviest is Lerum § 7 at 104.7 KB of HTML, CSS and JS (gzip 6). |
| /sok/ at 270 KB | Passes as the runner reads UiStandard | 271.8 KB on the wire, of which 111.2 KB is the page itself. The engine's worker fetches count toward the 2 MB total, not the 120 KB first view (`d3555a1`). A can overrule this reading. |
| R: the runner had not measured the build | Done | Run 47022428337 (table below). |
| B0 | Closed | See the ruling below. |
| S9 | A release step, not a block | See the ruling below. |
| S10 | Done for pass 2's fixes | `scripts/measure.mjs` checks the bare "Punkt" crumb (line 175), the form's `novalidate` (179), the empty topic's ranked list (180) and literal durations (`cssTimes`, 184). It also checks the empty submit: "messages under 4 of 4 fields, browser bubbles 0, left the page false". `95523d3`'s redaction has no check (line 24). |
| Should-fix 1: time links play the recording | Open | |
| Should-fix 2: "qqxzv" | Open | |
| Should-fix 3: lane segments | Open | |
| Should-fix 4: residents' names | Partly | "[namn]" on Halmstad § 3 and Säter. Three more cases are in P1. |
| Should-fix 5: the kicker "· § n" | Fixed | |
| Should-fix 6: the empty left column under the home figures | Open | Folded into E1. |
| Should-fix 7: CSP | Open | `build.ts` lines 757–760 now refuse a CSP without the theme script's hash, but `vercel.json` has no CSP. |
| Should-fix 8: lanes on phones | Open | |
| Should-fix 9: `-dirty` in `build.txt` | Open | There is no "dirty" or "porcelain" in `build.ts`. |
| Should-fix 10: Västervik "utan namn" at 37% | Open | This is the coordinator's data. |

## The runner: run 47022428337, and the `da47ee8` change

**What it measured.** The runner checked 16 page types in 8 views each:
- 390, 1366 and 1920, light and dark;
- 390 with reduced motion;
- 320 × 640.

On every type, the worst CLS in these views was 0.000, no target was under 44 px, nothing scrolled sideways, and there were no errors.

**The phone profile** (390 px, 4× CPU, 1.6 Mbit/s, 150 ms):

| | On the wire | LCP | CLS |
|---|---|---|---|
| 13 other types | 62.3–83.2 KB (the 48.8 KB font included) | 0.56–0.59 s | at most 0.0007 |
| Lerum § 7 | 152.8 KB; without the font, 104.7 KB by my gzip-6 count | 0.66 s | 0.0005 |
| Ystad § 17, part 2 | 121.8 KB | 0.66 s | 0.0007 |
| `/sok/?q=budget` | 271.8 KB (20 requests; the page's own 111.2 KB) | **2.48 s** | 0.0236 |

Other results:
- INP stand-in: 32 ms on Lerum § 7.
- Every page makes 4 requests to its own host (/sok/ makes 20).

**Ruling on `da47ee8`: it is sound, and it does not weaken the gate.**

*What changed.* For an inline control, `smallTargets` counts the running text in its block, to decide whether WCAG's inline exception applies.
- Before: it counted only text that is shown. A link inside a closed `<details>` was still measured, because Chrome lays out a closed fold when asked. But its running text, hidden with it, counted for nothing, so a link inside a sentence looked like a lone link. That is how 70 speaker links on /amne/budget/ failed in run 47021702247.
- Now: when the control itself is hidden, the text hidden with it counts.

*Why it is sound:*
- Every control is still measured, open or closed. Nothing is skipped.
- The exemption is decided on what the reader sees once the fold is open. That is how the ten visible quotes with the same markup are judged, and they pass.
- The new self-test keeps a lone 14 px link in a closed fold failing ("Gömd länk"). A link in running text inside one passes ("dolda texten").

*The one gap.* With the control hidden, every piece of text in the block counts. That includes text that stays hidden when the fold opens (`display: none`, `[hidden]`), so a lone link beside such text would be exempted wrongly. Nothing on Talarlistan has that shape, so no result changes. Tighten it anyway, in `scripts/measure.mjs`, `smallTargets()`, the text-walk line:

```js
if (!t.parentElement.closest(CONTROL) && (open ? shown(t.parentElement) : t.parentElement.getClientRects().length > 0)) n += words(t.data);
```

- `getClientRects()` returns boxes for text inside a closed `<details>`, which Chrome lays out, and none under `display: none`. I checked this in Brave.
- Rename `open` to `visible`, because it is the control's visibility, not the fold's state.

*What the tap check still misses: overlap.* A 44 px box that covers its neighbour's by 22 px passes. That is T1 below, and it needs its own check.

## Line 24: rulings on B0 and S9

**B0 (pass 1 public before a SHIP): closed.** A has nothing to do, and it does not block a SHIP of this build.
- *Evidence.* Today I fetched `https://talarlistan.vercel.app/kommun/kalix/2026-04-27/22-allmanhetens-fragestund/`, a page that printed a withheld turn in pass 1. It returns the 621-byte holding page "Talarlistan. Sidan öppnar snart.", with `x-robots-tag: noindex` and `<meta name="robots" content="noindex">`, last modified 02:44:46 GMT.
- Pass 1's own deployment URL is behind Vercel's login, according to the brief.

The coordinator has three conditions to meet:
1. The next production deploy is the build that gets SHIP, with nothing in between.
2. That deploy drops the `X-Robots-Tag: noindex` route from `vercel.json` (should-fix 5). Otherwise nobody can arrive by search.
3. Check whether the Internet Archive captured pass-1 pages while they were up (`https://web.archive.org/web/*/talarlistan.vercel.app/*`). noindex does not stop the archive. If it holds captures, ask for them to be removed.

**S9 (the cold-user round): A does not need to decide anything for this verdict, and it does not block a SHIP of this build.** It is a release step after a SHIP.

Pass 2 had the wrong frame on two counts:
- It asked A whether Småverk's studio rules bind Talarlistan. A's global correction of 2026-09-18 ("Missions quality gate") already requires Quality.md parts 1 to 4 before any public link of a mission tool, whatever the studio rules say. Talarlistan is a mission (`~/projects/missions/talarlistan/MISSION.md`), and /om/ says "Talarlistan görs av Småverk".
- It read rule 9 as "two people outside the project on their phones". Quality.md part 2 defines the cold user differently: an agent with a real persona drives the live page in a remote browser (`ci.sh browser`) and writes `assets/verification/cold-user.md`, ending in `OPEN BLOCKING: <n>`. There is nobody to recruit, and "the pass is the permission".

The order after a SHIP:
1. Deploy the SHIP build to a protected Vercel preview, and give the runner the bypass secret.
2. Run `measure.yml` with `base_url` set to that preview, so that line 19 is measured on the address's own bytes.
3. On the same preview, run Qa.ts (part 1, with the fix in "Rules that have fallen behind", item 4), the cold user (part 2) and the phone state matrix (part 4).
4. Move the production alias only at `OPEN BLOCKING: 0`. Then I check the live page.

If A ruled that UiStandard does not bind Talarlistan, only W1 would leave the blocking list:
- E1 rests on A's own words and on gate lines 5, 15 and 21.
- T1 rests on line 17 and WCAG 2.5.8.

There is one optional decision for A: one line in the project README saying "Småverk's UiStandard and Quality.md apply", so that no review has to infer it again.

---

## Blocking findings and their fixes

### E1. Empty sides at desktop width (UiStandard "No empty side", A 2026-12-03; gate lines 5, 15, 21 and 24)

**How it was measured.** The method is Qa.ts's thresholds, measured against the container.
- The container is the header's `.wrap` minus its padding: x 104–1248 at 1366 and x 380–1524 at 1920. `--maxw` caps it at 74rem, so the gaps are the same at both widths.
- Ink is the text line boxes, controls, media and data bars in `main`. Header, footer, nav, hidden and off-canvas elements are skipped.
- The page is read in bands of 120 px. A run fails when one side is empty by more than max(320 px, 30% of the container) for 360 px or more.
- The script is `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass3/emptyside.js`.

| Page type | Page | Empty side, at both 1366 and 1920 |
|---|---|---|
| Home (Persuade) | `/` | right 442 px, y 1560–2040 ("Så fungerar det", "För organisationer") |
| /bevakning/ (Persuade) | `/bevakning/` | right 458 px, y 480–960 ("Så fungerar det"); right 460 px, y 1080–2160 ("Piloten i vinter", the form) |
| Debate | Hudiksvall § 11 | right 440 px, y 120–4440: the whole page |
| Debate part | Ystad § 17 `del-2/` | right 440 px, y 120–24600: the whole page |
| Person | Elin Sjölander Landerdahl | right 440 px, y 0–3480 |
| Topic | `/amne/budget/` | right 440 px, y 0–4920 |
| `/amne/` | | right 440 px, y 0–960 |
| `/moten/` | | right 439 px, y 0–5400 |
| `/kommuner/` | | right 915 px, y 1680–3000: 21 län in one 229 px column |
| `/sok/` | `?q=budget` | right 440 px, y 0–3000. The first hit sits at y ≈ 778 at 1366, under three stacked filter groups. |
| `/om/` | | right 443 px, y 0–1680 |
| `/integritet/` | | right 442 px, y 0–960 |
| Meeting, kommun, 404 | | none |

**Cause.** `.wrap.read` and `:where(.wrap.read) > * { max-width: var(--read) }` (`site/assets/style.css` lines 60–63) put every block in a 44rem column on the left of a 74rem container. The `.section.read` blocks on home and /bevakning/ do the same. Nothing uses the other 440 px.

**The column is also too wide to read.** Speeches at 1366 are 686 px of 17 px text: 75–95 characters per line, median 90. Baymard's range is 50–75. Narrowing it frees more width for the side.

**Fix.** Use the width with what belongs there. A rail keeps the shared left edge (line 25); centring the column would break it.

1. **Debate and part pages.** In `scripts/site/build.ts`, the item body at line 342:
   - wrap the turns in `<div class="speeches">`;
   - move the "Talare i ordning" strip into `<aside class="rail" aria-labelledby="tl">` before them, inside `<div class="item-body">`;
   - render the strip on every part: drop `!k` at line 352, and point each row at the part that holds the speech (`partPath`);
   - keep today's first ten rows and the "Visa alla N inlägg" fold, so the phone order above the speeches stays as short as it is now; on desktop the opened list scrolls inside the sticky rail.

   In `site/assets/style.css`:
   ```css
   .wrap.read > .item-body { max-width: none; }
   @media (min-width: 1100px) {
     .item-body { display: grid; grid-template-columns: minmax(0, 36rem) minmax(16rem, 1fr); column-gap: 3rem; align-items: start; }
     .item-body > .speeches { grid-column: 1; grid-row: 1; }
     .item-body > .rail { grid-column: 2; grid-row: 1; position: sticky; top: 1rem; max-height: calc(100svh - 2rem); overflow: auto; overscroll-behavior: contain; }
   }
   ```
   36rem holds about 75 characters at 17 px. Below 1100 px the rail stays where the strip is today, above the speeches, so 390 does not change.
2. **Person pages (line 487) and topic pages (line 519).** Use the same `.item-body` grid. The person's bars and the topic's party and kommun bars go in the rail; the quotes stay in the column.
3. **`/sok/` (line 719).** Lay out Pagefind's drawer as filters | results from 1024 px. The hits then move into the first screen:
   ```css
   .wrap.read > #search { max-width: none; }
   @media (min-width: 1024px) {
     #search .pagefind-ui__drawer { display: grid; grid-template-columns: 15rem minmax(0, 40rem); column-gap: 3rem; align-items: start; }
     #search .pagefind-ui__filter-panel { position: sticky; top: 1rem; }
     #search .pagefind-ui__form { max-width: calc(15rem + 3rem + 40rem); }
   }
   ```
4. **`/om/` and `/integritet/` (line 732).** Use the same grid with `<nav class="rail" aria-label="På den här sidan">`, listing the h2s (6 and 5). Give each h2 an `id`.
5. **`/amne/` (line 705) and `/moten/` (line 668).** From 1100 px, show the rows in two columns: `display: grid; grid-template-columns: 1fr 1fr; column-gap: 3rem` on the list, with `max-width: none`.
6. **`/kommuner/` "Alla kommuner efter län" (line 687):** `display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); column-gap: 3rem`.
7. **Home (lines 657 and 660).** Wrap the two `.section.read` blocks in `<div class="pair">`, and drop `read` on them. Also put "Senaste mötena" under the figures, in the hero's empty left column (pass 2's should-fix 6). The CSS:
   ```css
   @media (min-width: 1024px) {
     .pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); column-gap: 3rem; align-items: start; }
     .pair.lead-right { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); }
   }
   ```
8. **`/bevakning/` (`scripts/site/prose.ts` lines 56–88):**
   - Lay out `ol.steps` as three columns, as `.offer` already is.
   - Wrap "Piloten i vinter" and "Anmäl intresse" in `<div class="pair lead-right">`: the terms beside the form.
9. **Check (Småverk rule 10).** Add `emptySide()` from the script above to `scripts/measure.mjs`, run at 1366 and 1920. Fail on any run it returns.

### P1. A resident is still named in three replies (the product's privacy text; pass 2's should-fix 4; line 24)

/integritet/ says: "Talarlistan publicerar vad förtroendevalda säger … med namn och parti … Inlägg från allmänheten publiceras inte." The legal basis it gives (art. 6.1 f, 9.2 e) covers what elected officials say. A resident's name in a reply breaks that promise.

Five pages have a withheld public turn. Halmstad § 3 and Säter are redacted. These three are not (I have left the names out of this file on purpose):
- `/kommun/kalix/2026-04-27/22-allmanhetens-fragestund/#t-10961`: "Om det var svar på din fråga, <Förnamn>?"
- `/kommun/varberg/2026-10-20/8-allmanhetens-fraga-om-sjukvarden-ks-2026-0027-35/#t-1076`: "…undrar jag om <Förnamn> <Efternamn> har en följdfråga? Är <Förnamn> på plats?"
- `/kommun/varberg/2026-09-22/7-allmanhetens-fraga-om-konkurrens-ks-2026-0027-26/#t-807`: "Och det är <Förnamn> <Efternamn>, har rätt att ställa en följdfråga…"

The exact phrases are in `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass3/names.md`, lines 175–186.

**Fix, now.** Add three entries to `data/redact.json`, in the shape of the Halmstad entry, for `kalix-2026-04-27` and `varberg-2026-10-20` and `varberg-2026-09-22`.

**Fix, for the next meetings.** In `scripts/build-meetings.ts`, add these patterns beside `ASKER` (line 312), and apply them at line 320 the way `ASKER` is applied:

```ts
const RESIDENT = [
  /((?<!\p{L})(?:din|er)\s+fråga,\s+)(\p{Lu}\p{Ll}{2,})()(?=\s*[?!.])/gu,
  /((?<!\p{L})om\s+)(\p{Lu}\p{Ll}{2,}(?:\s+\p{Lu}\p{Ll}{2,})?)(\s+har\s+en\s+följdfråga)/gu,
  /((?<!\p{L})[Ää]r\s+)(\p{Lu}\p{Ll}{2,})(\s+på\s+plats)/gu,
  /((?<!\p{L})det\s+är\s+)(\p{Lu}\p{Ll}{2,}(?:\s+\p{Lu}\p{Ll}{2,})?)(,?\s+(?:som\s+)?har\s+rätt\s+att\s+ställa\s+en\s+följdfråga)/gu,
];
// line 320 becomes:
    for (const t of item.turns.slice(first + 1)) {
      if (!t.text) continue;
      for (const re of [ASKER, ...RESIDENT]) t.text = t.text.replace(re, (all, a, name, b) => (NOT_A_NAME.has(name) ? all : (n++, `${a}[namn]${b}`)));
    }
```

**Scope.** Keep the scope `ASKER` already has: only turns after a withheld public turn.
- Run over every meeting in `data/meetings`, the four patterns match five places.
- Four are the names above, all after a withheld turn.
- The fifth is Halmstad 2026-10-22, "Ledamöternas frågestund": "Tack för din fråga, <Förnamn>." There the name is a councillor's, and the item has no withheld turn, so the scope leaves it alone. Widening the scope would redact a councillor.

These were tested with bun on the three sentences and on two controls:
- All three sentences come out as "[namn]".
- "Biltema" and "Varberg" stay.
- "Där <Förnamn> på plats" does not match, because the lookbehind stops "är" inside "Där".

`95523d3`'s message says the Halmstad and Säter cases were the only ones; this scan shows they were not.

**Check (Småverk rule 10; `95523d3` added none).** On every page with an "Allmänheten" turn:
- list the capitalised words in later turns that are neither a speaker of the meeting nor in an allow-list (`data/names-ok.json`, for places, organisations and councillors named in passing);
- fail on any new word.

The scan used here is `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass3/names.ts`.

### T1. Hit areas overlap (gate line 17; UiStandard "no two interactive hit rectangles may overlap"; WCAG 2.2 2.5.8 at 320)

**Measured** with `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass3/overlaps.js`. It compares the line fragments of every visible control, at 320, 390 and 1366, on 13 page types. The boxes are drawn in shot …mm2anj.

| Page | 320 | 390 | 1366 |
|---|---|---|---|
| Debate (Hudiksvall § 11; every debate shares its crumbs and kicker) | 3: crumbs 22.4 px, kicker 10.4 px | 3: kicker over the three crumbs, 10.4 px | 3 (10.4 px) |
| Topic (`/amne/budget/`) | 39 (22.4 px) | 38 (22.4 px) | 34 (22.4 and 13.6 px) |
| `/sok/?q=budget` | 6 | 6 | 6 |
| Home, /bevakning/, meeting, kommun, person, /amne/, /moten/, /kommuner/, /om/, 404 | 0 | 0 | 0 |

The six on /sok/ are the clear button over the search field (58 px) and five result titles over their first nested hit (6.8–9.2 px).

What the numbers mean:
- **At 390, a crumb's own area is 35.6 px tall.**
- **At 320, the second row of crumbs covers the first by 22.4 px.** That leaves 23.6 px, under WCAG 2.2's 24 px. The 24 px circles intersect, and crumbs are not text in a sentence, so 2.5.8 fails.
- **On topic pages, the names after "Tog också upp det:" wrap onto several lines, and each name's box is 22.4 px taller than its line,** so each row covers the next by 22.4 px. At 1366 the source link's box also reaches 13.6 px into the speaker link under it.
- **The search clear button sits inside the field.** "Rensa" (58 px) covers the right end of the input. A tap there to put the cursor at the end clears the query. That is the shape of the 2026-09-21 key-wipe bug the UiStandard rule names (UiStandard line 36).

**Cause.** Links are made 44 px tall by padding that reaches past their own line:
- `display: inline-block; padding-block: .7rem; margin-block: -.7rem` on `.crumbs a` (`style.css` line 104), `.kicker a` (112), `.quote .src a` (326) and `.quote p.also a` (334);
- `padding-block: .7rem` on the inline `.quote a.who` (328);
- `.6rem` the same way on `#search .pagefind-ui__result-link` (414).

Pagefind's own stylesheet places the clear button over the field. The runner's 44 px check passes each box on its own while neighbouring boxes overlap. Pass 2, my previous review, proposed this technique for `.kicker a` and `.quote .src a`.

**Fix:**
1. **The debate kicker becomes plain text.** In `build.ts` line 345, use `<p class="kicker">Kommunfullmäktige i ${esc(kname)}, ${nb(dateSv(m.date))}</p>`. The crumb "23 februari 2026" already goes to the same meeting. Delete `.kicker a` (`style.css` line 112).
2. **Crumbs: a wrapping row of real 44 px targets.** Replace lines 103–106 with:
   ```css
   .crumbs { display: flex; flex-wrap: wrap; align-items: center; column-gap: .35rem; font-size: .92rem; color: var(--muted); margin: 1rem 0 .25rem; }
   .crumbs a { color: var(--muted); display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; justify-content: center; }
   .crumbs a:hover { color: var(--accent-2); }
   ```
   Wrapped rows are then 44 px apart and nothing overlaps.
3. **Quotes on topic and person pages (`style.css` lines 325–334; markup at `build.ts` lines 501 and 559).**
   - `.quote p.also a` (334): remove `display: inline-block; padding-block: .7rem; margin-block: -.7rem`. The names sit in a sentence ("Tog också upp det: …"), which WCAG 2.5.8 and the runner's inline rule exempt (inside the closed fold too, since `da47ee8`).
   - `.quote a.who` (328): remove `padding-block: .7rem`. It opens the quote's sentence and is exempt the same way.
   - `.quote .src` (325) and `.quote .src a` (326): the source link stands alone on its line, so it keeps a real 44 px, as a row instead of a box that reaches into the quote:
     ```css
     .quote .src { display: flex; flex-wrap: wrap; align-items: center; column-gap: .35rem; min-height: 44px; font-size: .9rem; color: var(--muted); margin-bottom: 0; }
     .quote .src a { color: var(--ink-2); display: inline-flex; align-items: center; min-height: 44px; }
     ```
   Today the `.src a` box reaches 11.2 px below its line and the `a.who` padding 11.2 px above its own, with 6.4 px of margin between: that is the 13.6 px at 1366.
4. **Search.**
   - Take the clear button out of the field:
     ```css
     #search .pagefind-ui__form { display: flex; align-items: center; border: 1px solid var(--field-line); border-radius: var(--r-sm); background: var(--surface); }
     #search .pagefind-ui__search-input { flex: 1; min-width: 0; border: 0; padding-right: 1rem; }
     #search .pagefind-ui__search-input:focus-visible { outline: none; }
     #search .pagefind-ui__search-clear { position: static; flex: none; min-height: 44px; }
     #search .pagefind-ui__form:focus-within { outline: 3px solid var(--focus); outline-offset: 2px; }
     ```
   - Result titles: replace line 414 with real 44 px rows, so a title and the nested hit under it no longer share 6.8–9.2 px. A margin on `.pagefind-ui__result-nested` alone would not clear the 9.2 px at 320.
     ```css
     #search .pagefind-ui__result-title { display: flex; align-items: center; min-height: 44px; margin: 0; }
     #search .pagefind-ui__result-link { display: inline-flex; align-items: center; min-height: 44px; }
     ```
5. **Check.** Add `overlaps()` from the script above to `scripts/measure.mjs` at every view, and fail on any entry.

### D1. 47 links to speeches that are not on the page (gate line 23)

**Measured.** I followed all 8,167 `#t-` links on 1,216 pages, through the `#items` map to the right part. 47 point at an id that is not on the target page.

Examples, with the duration as the link shows it:
- Ystad § 17, "Jennie Littgren V 1 s" (`#t-5804` and `#t-5834`)
- Lerum § 8, Glenn Sjögren 2 s (`#t-18926`) and Christian Eberstein 54 s (`#t-19098`)
- Halmstad 2026-11-26 § 4, Christofer Lundholm 3 s (`#t-3774`)
- Habo § 12, Christian Ghaemi Nordberg 10 s (`#t-9894`)
- person pages: Jennie Littgren (4 dead links), Elin Sjölander Landerdahl (3), Lennart Fjellman (2)

A tap on such a row in "Talare i ordning" goes nowhere.

**Cause.** `turnHtml` (`build.ts` line 292) prints nothing for a turn without text. But three things keep such turns:
- `speakingTurns` (line 55);
- `speechTurns` (line 60);
- the people map (line 144).

They feed "Talare i ordning", the person bars and the counts.

**Fix.** Use one rule, so that lists, counts and pages agree:

```ts
const speakingTurns = (i: Item) => i.turns.filter(t => t.speaker && !t.hidden && t.text);                          // line 55
const speechTurns = (i: Item) => i.turns.filter(t => (t.speaker && !t.hidden && t.text) || (!i.procedural && unnamedSpeech(t))); // line 60
  if (!turn.speaker || turn.hidden || !turn.text) continue;                                                        // line 144
```

This also corrects any "N inlägg" that counted empty turns.

**Check.** At the end of the build or in the runner, every `href="…#t-N"` must resolve on its page or through `#items`. The scan used here is `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass3/scan.ts`.

### S1. Spacing outside the token block (gate lines 4 and 6)

**Measured.**
- `style.css` has 38 distinct raw spacing values in margin, padding and gap, from .05em to 4.5rem. None of its spacing declarations uses a token.
- Section spacing comes in five sizes:
  - `.section` 2.75rem;
  - `.pager` and `.head.top-gap` 2.5rem;
  - `.hero` 3, 3.5 or 2rem;
  - `.pitch` 2.5 or 3.5rem;
  - `.foot` 4.5rem.

Pass 2 passed line 4 without checking spaces.

**Fix.**
- Add the Webdesign scale to `:root` (from `/home/please/.claude/skills/Webdesign/Assets/tokens.css` lines 27–36):
  ```css
  --s-1: .25rem; --s-2: .5rem; --s-3: .75rem; --s-4: 1rem; --s-5: 1.5rem; --s-6: 2rem; --s-7: 3rem; --s-8: 4rem; --s-9: 5rem;
  --section: clamp(3.5rem, 2.6rem + 4vw, 5rem);
  ```
- Map each value to the nearest step.
- Section spacing (`.section`, `.pager`, `.head.top-gap`, `.hero`, `.pitch`, `.foot`) becomes `var(--section)`.
- The tap paddings mostly go with T1.

**Check.** A `cssSpaces(css)` beside `cssTimes` in `scripts/measure.mjs`. It fails on a rem or px value in margin, padding or gap outside the token block, and allows 0, auto and em values under .2em.

### W1. The first search on a phone waits with nothing moving (UiStandard "every wait over a second"; line 24)

**Measured.** On the runner's phone profile, `/sok/?q=budget` paints its hits at 2.48 s. That is 1.9 s after the 0.56–0.66 s at which every other page type paints. The engine (worker, wasm and index) is 160 KB of the 271.8 KB.

In that time the status line says "Söker efter ”budget” …" and nothing moves. Pass 2's CLS fix hides the placeholder hits until they are filled. The LCP is also 20 ms from the 2.5 s budget, so a slower runner day fails line 19.

**Fix:**
1. Preload the engine in /sok/'s head:
   - `<link rel="modulepreload" href="/pagefind/pagefind.js">`
   - `<link rel="preload" href="/pagefind/pagefind-entry.json" as="fetch" crossorigin>`
   - `<link rel="preload" href="/pagefind/wasm.sv.pagefind" as="fetch" crossorigin>`
2. In `site/assets/app.js`, right after `var ui = new window.PagefindUI({…});` (line 106; `box` is `#search`), add a moving bar under the field while the message says "Söker":
   ```js
   var bar = document.createElement("div"); bar.className = "busy-bar"; bar.setAttribute("aria-hidden", "true"); bar.innerHTML = "<span></span>";
   var form = box.querySelector(".pagefind-ui__form"); if (form) form.after(bar); else box.prepend(bar);
   new MutationObserver(function () { var m = box.querySelector(".pagefind-ui__message"); box.classList.toggle("busy", !!m && /^Söker/.test(m.textContent)); })
     .observe(box, { childList: true, subtree: true, characterData: true });
   ```
   ```css
   .busy-bar { height: 2px; overflow: hidden; visibility: hidden; }
   #search.busy .busy-bar { visibility: visible; }
   .busy-bar span { display: block; width: 40%; height: 100%; background: var(--accent); transform: translateX(-100%); }
   @media (prefers-reduced-motion: no-preference) { #search.busy .busy-bar span { animation: sweep var(--dur-hero) var(--ease-out) infinite; } }
   @media (prefers-reduced-motion: reduce) { #search.busy .busy-bar span { width: 100%; transform: none; animation: pulse var(--dur-hero) ease-in-out infinite alternate; } }
   @keyframes sweep { to { transform: translateX(250%); } }
   @keyframes pulse { to { opacity: .35; } }
   ```
   - It animates transform and opacity only (line 13).
   - The timing comes from tokens, so `cssTimes` stays green.
   - The bar always takes its 2 px, so nothing shifts.

## Should fix

1. **16 of the 2,395 long-speech openings end mid-sentence.**
   - Examples: Varberg 2026-11-17 § 13 VA-taxa, "…det skulle vi ju ha sagt för flera år"; Söderköping 2026-11-16 § 7, "…som det brukar heta, vilket".
   - Opened, the rest starts a new paragraph in lower case.
   - Fix: in `splitHead` (`build.ts`), cut only at a sentence end between words 30 and 90. Print the 16 speeches with none in full.
2. **"Visa mindre" at the foot of a long speech leaves the reader far down the page.** Fix in `app.js`:
   ```js
   document.addEventListener("toggle", function (e) { var d = e.target; if (!(d instanceof HTMLDetailsElement) || d.open || !d.closest(".turn")) return;
     var t = d.closest(".turn"); if (t.getBoundingClientRect().top < 0) t.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }, true);
   ```
3. **"Talare i ordning" lists runs of the same speaker.** Ystad § 17 has Jennie Littgren at 1 s, 9 s and 20 s in a row. Fix: in `stripRows`, merge consecutive turns by the same speaker into one row, sum their time and link the first.
4. **Add the CSP header to `vercel.json`** (pass 2's should-fix 7). `build.ts` lines 757–760 already check it against the theme script's hash.
5. **Drop the `X-Robots-Tag: noindex` route in `vercel.json` in the SHIP deploy.** Without that, the first-arrival plan (search) never starts.
6. **Add `data-demo` to the home strip and to the /bevakning/ example email,** so that Qa.ts treats them as the demo.
7. **Säter 2026-11-26 (the whole meeting) names the recipient of a prize by first name, in a councillor's speech.** A person honoured in a public meeting is a borderline case. A decides. If the name goes, add an entry to `data/redact.json`.
8. **A speech can start in lower case where the recording cut in.** Hudiksvall § 11, Mikael Löthstam at 1:58:59: "ordförande, ledamöter!". Fix: upper-case the first letter at build time.
9. **Pass 2's items 1, 2, 3, 8, 9 and 10 are still open** (the table above).

## Swedish

| Where | Now | Proposed |
|---|---|---|
| Part line, `build.ts` line 338 | "Del 2 av 3: inlägg 61–120 av 180. Talare i ordning finns på del 1." | Drop the second sentence once the rail (E1) shows the order on every part. |
| A speech that starts mid-phrase (Hudiksvall § 11, 1:58:59) | "ordförande, ledamöter! Jag börjar…" | "Ordförande, ledamöter! Jag börjar…" |
| The search wait (W1) | "Söker efter ”budget” …", alone | The same words, with the moving bar under the field |
| /om/ and /integritet/ rail (E1) | none | "På den här sidan" |

**Read and kept:**
- "[namn]" in replies: "Och [namn] för din fråga" reads naturally.
- "Läs hela inlägget (635 ord)" and "Visa mindre".
- "Tog också upp det: …".
- "88 träffar för ”skolan”", with Swedish quotation marks.
- The errors, and "Tack! Vi hör av oss inom två arbetsdagar."
- The holding page: "Talarlistan. Sidan öppnar snart."

---

## What I changed

Nothing in the project: this pass was read-only.

The scan and check scripts are in `/tmp/claude-1000/-home-please-projects-yc/0f996248-f364-46db-9484-b3189fa963a1/scratchpad/pass3/`: `scan.ts`, `privacy.ts`, `names.ts`, `emptyside.js` and `overlaps.js`. They only read the frozen build over HTTP, and they are not part of the project.

---

## The gate (27 lines)

| # | Result | Evidence |
|---|---|---|
| 1 | PASS | Persuade. The home strip is in the first screen at 390 (shot …fb1eib). /bevakning/'s email is beside the copy at 1366. Both are unchanged since pass 2's 66% and 67%. |
| 2 | PASS | The home "Sök" button is 52 px at 390, in the first screen (…fb1eib). The /bevakning/ button is unchanged at 46 px. |
| 3 | PASS | The h1 rule is unchanged: Source Serif 4 at 650, 2.2× the body at 390, at least 3× at 1280. |
| 4 | **FAIL** | Spaces (S1): 38 raw values and no spacing token. Colours, radii and durations still pass: the token block is untouched since pass 2, and the runner checks durations (`cssTimes`). |
| 5 | **FAIL** | Persuade pages, lower halves. Home y 1560–2040 is one column with the container's right 442 px empty. /bevakning/ y 480–960 and 1080–2160 have 458–460 px empty (E1). The two heroes pass. |
| 6 | **FAIL** | Section spacing comes from five raw values, with no token (S1). Left edges (x 104 at 1366), shared row edges, and more space above headings than below all pass. |
| 7 | PASS | The token block is untouched since pass 2's measurements: muted text 5.50:1 in light and 7.21:1 in dark, field borders 3.40–4.47:1. Both themes were seen this pass (the shot table). |
| 8 | PASS | Home: 4 bars at 390 and 8 at 1366 grow from 150 ms and end at 1050–1330 ms. Frozen at 433 and 452 ms they are mid-draw (…fb1eib), and done by 1.4 s (…ltd8he). The h1, the lead and the button do not move. /bevakning/ is unchanged. |
| 9 | PASS | Unchanged: a global hover, a 3 px focus ring, and a press scale on buttons, all at `--dur-press` (150 ms). |
| 10 | PASS | Every page type people return to has its visual. Part pages (`del-2/` onwards) have none, but they are reached from part 1 or search, not returned to; E1's rail gives them one. |
| 11 | PASS | The figures count once to the values in the HTML (66, 42 and 2 600 after the run). The bar widths are in the HTML. |
| 12 | PASS (runner) | Run 47022428337, on `da47ee8`, whose site sources equal `8b0f418`: the 390 reduced-motion view on 16 page types, with no failure. |
| 13 | PASS (runner) | The worst CLS in the views is 0.000 on all 16 types. On the phone profile the worst is 0.024 (/sok/), under 0.05. |
| 14 | PASS | In Brave, hits appear 165 ms after "skolan" is typed. The speech fold opens at once. Nothing animates while typing. |
| 15 | **FAIL** | Tell 1 (a page that is one narrow column on a desktop) is present on 12 page types at 1366 and 1920 (E1). The other tells were counted as in pass 2: no column of more than three sibling boxes, and no glyph icons. |
| 16 | PASS | There is a skip link and every field has a label. "namn@foretag" gives `aria-invalid="true"`, `aria-describedby="e-email"`, and the message 6 px under the field. An empty submit moves focus to Namn. The confirmation takes focus. |
| 17 | **FAIL** | Overlapping hit areas (T1). At 320 the crumbs have 23.6 px of their own area, under WCAG 2.2 2.5.8. The runner itself finds 0 targets under 44 px and no sideways scroll at 320 and 390 on 16 types. |
| 18 | PASS | Unchanged: lanes by position and label, share bars with gaps and a text form, and numbers on the rank bars. |
| 19 | PASS (runner) | Every first view is under 120 KB of HTML, CSS and JS. There is 1 font file of 48.8 KB. LCP is 0.56–0.66 s, and 2.48 s on /sok/; /sok/ totals 271.8 KB. Only the site's own host is used. To be measured again on the preview's own bytes before release (S9). |
| 20 | PASS | Brave's console on every walked localhost page shows no error from the site; the only 404 was a URL I mistyped. The runner reports 0 errors on 16 types. There is no CSP yet (should-fix 4), so "no policy violations" proves little. |
| 21 | **FAIL** | The weakest screen is Ystad § 17 part 2 at 1366 and 1920: 25,646 words, no visual, one 686 px column, and 440 px of the container empty for 24,480 px. **10 page types have a live visual and 5 do not** (part pages, /sok/, /om/, /integritet/, 404). Beside Riksdagen (the recording with the anförandelista beside it) and OpenCouncil (the summary beside the party minutes), it reads as a document. The gaps are density at desktop width and imagery. |
| 22 | PASS | The load moment, frozen mid-way and after, at 390 and 1366. Interactions: search typed at 390 ("vindkraft", 12 träffar) and at 1366 ("skolan", 88 träffar); a speech opened at 1366; form errors at 390; the confirmation at 390. Form errors at 1366 rest on pass 2, since `app.js` is unchanged since then (`git diff 5eee7a6 8b0f418`). |
| 23 | **FAIL** | Dead speech links (D1). The rest of the path works: typed search; an empty form gives four Swedish errors, focus on Namn and no navigation; "namn@foretag" gives the e-post error; a valid form gives "Tack! Vi hör av oss inom två arbetsdagar." with focus, with the endpoint stubbed in the page. |
| 24 | **FAIL** | E1, T1 and W1 (UiStandard), P1 (the privacy text), and Småverk 10 (`95523d3` has no check). B0 is closed, and S9 is a release step (rulings above). |
| 25 | PASS | The brand and h1 are at x 104 on every page type at 1366 (container 104–1248). There is one header and one footer, and `scrollbar-gutter: stable` (`style.css` line 41). E1's rails keep this edge. |
| 26 | PASS | The runner: "novalidate true, messages under 4 of 4 fields, browser bubbles 0". The page draws its own errors, in Swedish. |
| 27 | PASS | The messages are unchanged. "12 träffar", "88 träffar" and "2 600 inlägg" use the Swedish locale. |

**Totals:** 19 PASS and 8 FAIL (lines 4, 5, 6, 15, 17, 21, 23 and 24). Each fix closes:
- E1: lines 5, 15 and 21, and part of 24;
- S1: lines 4 and 6;
- T1: line 17;
- D1: line 23;
- P1 and W1, with the two checks: the rest of line 24.

## A's recorded corrections, one by one

| Rule | Result | Evidence |
|---|---|---|
| UiStandard: No empty side (A, 2026-12-03) | **FAIL** | 12 of 15 page types (E1). |
| UiStandard: no overlapping hit rectangles | **FAIL** | Debate pages, topic pages and /sok/, including a clear button over the field (T1). |
| UiStandard: every wait over a second gets a named step and a moving indicator | **FAIL** | /sok/ first query on a phone: words, nothing moving (W1). |
| UiStandard: weight | PASS | The runner: under 120 KB on every first view. The search engine loads for the query, and the total is under 2 MB. |
| The product's privacy text (/integritet/) | **FAIL** | Three residents named (P1). |
| Småverk 1: few words | PASS | `prose.ts` is untouched since pass 2: home 108 words, /bevakning/ 236. |
| Småverk 2: everything lines up | PASS | x 104 on every page type. |
| Småverk 3: nothing spills on a phone | PASS | The runner: no sideways scroll at 320 or 390 on 16 types. |
| Småverk 4: the demo shows the mechanism | PASS | Unchanged. |
| Småverk 6 and 11: no permanence wording | PASS | rg finds no "aldrig", "någonsin", "alltid", "garanti" or "garanterar" in `scripts/site/`. |
| Småverk 8: honest about limits | PASS | The note on every meeting and debate. |
| Småverk 9: the quality pass before shipping | PASS so far | Nothing is public (B0 closed). The cold user is a release step (S9). |
| Småverk 10: every fix adds a gate check | **FAIL** | Pass 2's fixes now have checks. `95523d3`'s redaction has none (P1 gives it one). |
| Småverk 12: ripple | PASS | Counts come from data. |
| Småverk 13: privacy claims against the network log | PASS | Only the site's own host, on the walked pages and in the runner. |
| Småverk 15: one look | PASS | One shell. |
| Småverk 16: never say how it is built | PASS | Unchanged. |
| Småverk 5, 7, 14 and 17–20 | n/a | |
| Global: review standards (2026-11-23) | PASS | 6 products live today, 4 guidance sources, rules flagged, and three next improvements. |
| Global: UI ownership (2026-11-23) | PASS | Nothing ships before a SHIP (holding page). Checked at 390, 1366 and 1920, light and dark. |
| Global: the Missions quality gate (2026-09-18) | PASS so far | There is no public link. Quality.md parts 1, 2 and 4 are release steps (S9). |
| Global: ambition (2026-11-27) | PASS | The next improvements aim to beat the leaders on their own screens. |

## Benchmark (checked live 2026-12-03 in Brave, tab `designer`, at 1,507 px)

| Product | What I saw today | What it does that Talarlistan does not |
|---|---|---|
| Riksdagen webb-tv, the budget debate of 12 Nov 2026, https://www.riksdagen.se/sv/webb-tv/ | The recording (805 px) with the **Anförandelista** beside it (402 px): time and speaker (party) for every speech, as a list as tall as the video. 36 px h1; the duration as a badge; Lättläst, Teckenspråk and "Aktivera lyssna" in the header. | It uses the desktop width for the speaker order beside the record, and it plays the speech. |
| OpenCouncil.gr, Papagou-Cholargos, 16 Nov 2026, https://opencouncil.gr/ | An app with a left rail of the meeting's sections and agenda, and an illustrated hero for each subject. "12 ομιλητές · 182 λεπτά", and similar subjects from the last six months. The summary is marked "Κείμενο από ΤΝ" (text by AI). Beside it, a card "Η συζήτηση" with a **party-minutes donut**, and a party-coloured timeline of the meeting along the bottom. | Talking time per party per subject. Pass 2's claim that Talarlistan is the only one drawing who spoke and for how long is withdrawn. It also has a summary, imagery and the width used. |
| UK Hansard, "Economic Growth", 25 Nov 2026, https://hansard.parliament.uk/ | Name, constituency and party at each contribution, a Share link, Previous and Next debate, Download text, and a date badge. Inside the card, a right-hand column is empty beside the first contributions. Reached this time; pass 2 could not. | Little. It leaves an empty side too. |
| TheyWorkForYou, "Civil Service Pension Scheme", 24 Nov 2026, https://www.theyworkforyou.com/ | A 593 px speech column. Each speaker starts a full-width band with a photo, name, role and "Link to this speech: In context / Individually". Inside a long speech the right side is empty, but the bands carry the width. | A link to each speech, and full-width speaker bands. |
| Hamlet, a Denver committee meeting, https://www.myhamlet.com/ | The video centred (733 px), with tabs for Transcript, Agenda and About. "Only published remarks appear here. The full transcript is not published." Transcripts and alerts are sold: "Alerts when your issues come up at its meetings, and every transcript in full." The footer says "Searchable public meetings in 1,700+ cities and counties, through Dec 3, 2026." | Coverage and freshness in one line. On the other hand, it now hides the full text that Talarlistan gives away. |
| citymeetings.nyc, Committee on Finance, 30 May 2025, https://citymeetings.nyc/ | A centred 529 px column. A summary, then 154 "meeting chapters", each with a sentence title ("Speaker Adams advocates for increased parks funding"). On arrival, a one-question modal: "Is citymeetings.nyc useful to you? … What do you do?", with five answers. | Chapter titles, and learning who its visitors are. |
| CivicSearch and OpenParliament.ca | Not reached: CloudFront 403 from Sweden, and a Cloudflare check. | |

**Current guidance:**
- **WCAG 2.2, Understanding 2.5.8**, https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html (read today):
  - the minimum target is 24 × 24 px;
  - an undersized target passes only if 24 px circles centred on it do not intersect another target;
  - where one target clips another, only the uncovered part counts.

  The crumbs at 320 fail it (T1).
- **Baymard, "Readability: The Optimal Line Length"** (published 2022-05-10, read today), https://baymard.com/blog/line-length-readability: 50–75 characters per line. Talarlistan's speeches have 75–95 (median 90).
- **Core Web Vitals**, https://web.dev/articles/vitals: LCP 2.5 s or less, INP 200 ms or less and CLS 0.1 or less, at the 75th percentile. /sok/ is 20 ms inside the LCP limit on the runner's phone profile.
- **NN/g on mobile faceted search**, https://www.nngroup.com/articles/mobile-faceted-search/ (read in pass 2 today): results on the first screen, with filters one tap away. At 1366, /sok/ has its first hit at y ≈ 778.

**Where Talarlistan leads:**
- It covers Swedish kommuner, which none of the others do.
- It gives the speaking order with the time of each speech for every debate, and party lanes for every meeting. Only OpenCouncil comes close, per subject.
- The full text is free. Hamlet now holds the full transcript back for paying customers.
- Every page notes that the text is machine-transcribed.
- It has a load moment; none of the others has one.

**Where it trails:**
- the desktop width (Riksdagen, OpenCouncil);
- playback at the time (Riksdagen, Hamlet, OpenCouncil);
- summaries and chapter titles (citymeetings, OpenCouncil);
- imagery (OpenCouncil);
- knowing who its visitors are (citymeetings).

## Rules that have fallen behind (proposals; A decides, nothing was changed)

1. **Gate line 5 contradicts A's "No empty side".** See `/home/please/.claude/skills/Webdesign/SKILL.md` line 148.
   - Today its long-reading exception allows "one column", starting on the shared left edge. That is exactly what A rejected on 2026-12-03.
   - Proposal: "Long reading may be one column of 50–75 characters per line on the shared left edge. The other side holds a sticky rail of what belongs there: speakers, contents, filters or related pages. A page with nothing to put there centres its column inside the container."
   - Line 25 (line 186) would then add: "a centred reading column is allowed when the page has no rail; the header keeps the shared edge."
2. **Line 5's "No block wider than 75ch" measures the wrong unit** (line 148).
   - `ch` is the width of "0". At 17 px system-ui, 44rem passes as 75ch, yet holds 75–95 characters per line (median 90).
   - Proposal: "50 to 75 characters per line, counted on the rendered page", which is Baymard's range.
3. **Line 17 has no overlap clause, and the runner rewards padding tricks** (line 169; `scripts/measure.mjs` `smallTargets`).
   - Proposal for line 17: add "and no two targets' hit areas overlap (WCAG 2.5.8 counts only the uncovered part)".
   - Proposal for the runner: add `overlaps()` (T1), plus the `getClientRects` tightening of `da47ee8`.
4. **Qa.ts's empty-side check cannot see this product's failure** (`/home/please/.claude/skills/Missions/Tools/Qa.ts`, about lines 130–199).
   - It measures each band against the ink's own extent and skips the header. A page that is one left column all the way down therefore never has a gap.
   - It also counts the skip link parked at x −9999 as ink.
   - Proposal: measure against the container (the header's inner box), and drop ink at `right <= 0`. `emptyside.js` does both, and it finds the 12 page types in E1.
5. **Line 20 does not cover links within the site.** 47 dead `#t-` links pass "no failed requests".
   - Proposal: add "every internal link and fragment resolves", checked by the build or the runner.
6. **The CLS threshold still differs between the gate and the runner.** Line 13 says 0.05; `BUDGET.cls` in `scripts/measure.mjs` line 23 is 0.1. Carried over from pass 2; use 0.05 in both, as every page here meets it.
7. **The gate's sizes** (under "## The gate") are 390 × 844 and 1280. A's rule is 390, 1366 and 1920, plus 320 from the runner. Carried over.
8. **INP.** The runner now measures an INP stand-in (32 ms), but the gate has no INP line. Add "INP under 200 ms for the page's main interaction" to line 19. Carried over, partly done.
9. **`References/ReferenceBar.md` (dated 2026-11-18) is not stale, but it has no records product.** Add three references:
   - Riksdagen's video page (the record beside the speaker order);
   - an OpenCouncil subject page (the summary beside the party minutes);
   - citymeetings.nyc's chapters.

## Reach (A's 2026-11-27 rule)

- **The scarce thing is unchanged:** an archive of named speeches across kommuner that grows every week. It passes the clock test and the weekend test.
- **First arrival is search.** The 461 debate titles match searches like "<kommun> kommunfullmäktige <fråga>". But production is a holding page with noindex on every path, so nobody can arrive until a SHIP. E1 is the last design block between this build and the first visitor, and P1 is the last privacy block.
- **Effort check.** This is the third design pass today, and there is still no outside user. Gate 0 (Demand) is due 2026-12-12, per `MISSION.md` as cited in pass 2.
- **The cheapest demand evidence is citymeetings.nyc's idea.** On /bevakning/, add one question, "Vad jobbar du med?", with four answers. It is counted by the existing counter, stores nothing personal, and says who comes.

## Next improvements (to pass the leaders)

1. **The speaking order as a live rail, beside the text.**
   - "Talare i ordning" sits sticky beside the speeches (E1). The row of the speech in view is marked as you read, with `aria-current="true"` set from an IntersectionObserver. Each row's bar shows the speech's length and party.
   - Riksdagen has the list beside the video, but it is not tied to reading. OpenCouncil has the party minutes, but not the order. Nobody combines the order, the time and the text.
   - First move: E1's rail.
2. **Hear it where it was said** (carried over).
   - Every time link and rail row plays the kommun's recording from that second.
   - Riksdagen and Hamlet play at the time, and OpenCouncil has a player bar. Combined with the rail, Talarlistan would pass all three.
   - First move: list each kommun player's start-time parameter.
3. **Give the first alert away, and ask one question.**
   - On topic and kommun pages, "Så hade mejlet sett ut" shows the alert the last meeting would have sent, followed by one field.
   - On /bevakning/, add the one question from Reach.
   - Hamlet now sells alerts and transcripts together. Giving the alert's result away free, before any signup, is the reciprocity Hamlet gave up.

VERDICT: DO NOT SHIP
