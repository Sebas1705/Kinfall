# Station web screens (S2): QA note

Date: 2026-12-03. Branch `feat/station-web`, stacked on `feat/station-design` (S1). The first run below was on commit `9939e0e`; the final review fix wave on top of `854c4e0` has its own run further down. This note says what was run, what was not, what is known to be limited, and what the owner still has to check. Nothing was pushed, merged, tagged or released, and no version was bumped.

The second hub card is now playable on the web: station plan, build sheet, shift report and end screen, saved under `kinfall.station.v1`, in Spanish and English, in a lazy chunk. How it works: [docs/station.md](../../station.md). "Station" / "Estación" is a provisional name.

## What was run (automated, on the development PC, Windows, 2026-12-03)

| Check | Command | Result |
|---|---|---|
| Core and web unit tests | `npx vitest run` | 82 files, 1439 tests passed |
| Typecheck, all workspaces | `npm run typecheck` | clean |
| Build | `npm run build` | ok |
| Size budget | `npm run size` | initial load 38,388 of 38,400 bytes gzipped; station chunk 21,366 of 21,500; scene art 24,205 of 60,000 |
| Web e2e, Microsoft Edge | `npm run test:e2e` (projects `chromium`, `mobile`, `phone-landscape`, `phone-portrait`) | 673 passed, 407 skipped (project and viewport gating), 0 failed, 10.5 min |
| Mobile unit tests | `npm run test:mobile` (Jest) | 49 suites, 1341 tests passed, on the later mobile fix (see below) |
| Station bots | `npm run bots:station` (500 seeds per row) | see Balance |
| Golden files | `git diff main --stat -- packages/core/tests/golden` | only the new `station.golden.json` (S1); the Kinfall goldens (battle, run, art) are unchanged |

What the station e2e covers:

- Flows (`station.spec.ts`): a keyboard-only shift with a build, a reload at the next plan and in the middle of a report, a rejected order, the language switch, a do-nothing campaign to the lost end and a new run, a damaged save, **Games** keeping the save, Kinfall's own save slot, reduced motion, grid arrow keys.
- Fit (`station-fit.spec.ts`): worst-case saves (fresh, a tier 1 station with one build, a full tier 1, a full tier 3 with the longest Spanish names, a blackout, lost crew), plan and report, es/en, text 100%, 130% and 150%. Both screens are consoles at 640x360 and 360x640 (100% and 130%), and fit at the budget heights (276 landscape, 492 portrait) for widths 640, 914, 360 and 320.
- Layout and accessibility (`station-layout.spec.ts`, `station-a11y.spec.ts`): the scrolling fallback beyond the budgets, 44 px targets, axe on the plan, build sheet, report and end screens (es/en, light/dark, text 130%), focus, announcements, labels.

The win card is covered by unit tests with hand-built states, because no bot wins the campaign.

## What was not run

None of the following is claimed as verified.

- No physical phone or other device, and no real screen reader (TalkBack, VoiceOver, NVDA). Phone sizes are Playwright viewports in desktop Microsoft Edge.
- No Firefox and no WebKit. Nothing from this branch has run in CI.
- Android: the station screens were not started (phase S3). No emulator run, no APK.
- 200% text on the web: the text-size slider stops at 150%.
- A failed load of the station chunk was tested against the Vite dev server only, not against a built, hashed chunk.
- The repository has no `docs` or `lint` npm script, so no automated documentation check ran.

## Mobile keeps the station "coming soon"

At `9939e0e` the mobile tests were red: the shared registry marks `simulator` playable and the Android hub read it, so 34 tests in 4 suites (`runMetrics`, `HubScreen`, `TitleScreen`, `navigation`) failed, 1293 passed, and **Play** on the card opened Kinfall's title.

Fixed after this note by a mobile-only override, `apps/mobile/src/platform/games.ts`: the app presents `simulator` as "coming soon" with its earlier name and tagline (Simulator / Simulador), and focuses Kinfall for a stored last game of `simulator`. The shared registry and the web are unchanged. With it, the full mobile Jest run passes (49 suites, 1341 tests), as do `npx vitest run` (82 files, 1439 tests), `npm run typecheck`, `npm run build` and `npm run size` (initial load still 38,388 bytes), and `expo export --platform android` bundles. No emulator or device run. The override is temporary: the Android station phase (S3) removes it with its test.

## Balance

The campaign is not winnable by the steady bot; phase S4 retunes it. Do not read the numbers as difficulty targets.

| Policy | Campaign: win rate, mean shifts | Daily scenario (core only): win rate, mean shifts |
|---|---|---|
| idle | 0.0%, 3.0 | 0.0%, 3.0 |
| random | 0.0%, 6.6 | 11.2%, 5.2 |
| steady | 0.0%, 30.0 | 100.0%, 12.0 |

## Final review fix wave

After the final whole-branch review (range ending at `854c4e0`), these were fixed:

- The `ignore` response is no longer offered as a paid order; the response group states what happens if nothing is done. The S1 rules are unchanged.
- The response group is headed by the pending event's name and severity.
- Accepted orders are announced with the orders left.
- A crew module with nobody assigned says it is not producing (slot name and details); the details sheet has a legend for the marks; the first plan of a campaign hints at assigning crew.
- The greenhouse and workshop descriptions claim only what the rules do.
- **Abandon campaign**, with a confirmation whose default is to keep playing. A re-review found that a double tap confirmed it; the yes now opens away from the activated spot and ignores the first half second and the later clicks of a double click.
- Portrait phones and tall portrait windows: the rail takes the height the plan leaves; the selected slot's orders come first.
- Escape from the rail returns the focus to the selected slot; an order whose button disappears leaves the focus on the grid's tab stop.
- **Play** shows a progress cursor and dims while the chunk loads.
- `registerStrings` moved out of `i18n.ts`; budgets lowered or reset (see below).
- The order guard uses `performance.now()`; the debug log, the assertions that could not fail and an unused string were removed.

### Final run (after the fix wave, same machine)

| Check | Command | Result |
|---|---|---|
| Core and web unit tests | `npx vitest run` | 82 files, 1459 tests passed |
| Typecheck, all workspaces | `npm run typecheck` | clean |
| Build and size budgets | `npm run build`, `npm run size` | initial load 38,298 of 38,300 bytes gzipped; station chunk 22,349 of 22,450; scene art 24,211 of 60,000 |
| Web e2e, Microsoft Edge | `npx playwright test`, `chromium` first and then the three phone projects | 702 passed, 458 skipped (project and viewport gating), 0 failed |
| Mobile unit tests | `npm run test:mobile` (Jest) | 49 suites, 1341 tests passed |

The new fit proofs cover the abandon question and a selected unstaffed module (es/en, text 100% and 130%), the portrait phone rail, and wide, tall and short portrait windows (also at 80% text). Station and shift keep `MIN_BUDGET` 276 landscape and 492 portrait.

### After the abandon double-activation fix

`npx vitest run`: 82 files, 1462 tests passed. Typecheck and build clean. `npm run size`: initial load 38,297 of 38,300, station chunk 22,570 of 22,650. Station and hub Playwright specs on all four projects: 291 passed, 405 skipped, 0 failed; Kinfall's abandon tests in `run.spec.ts` (`chromium`): 3 passed. New proofs: a double activation and a second tap after a pause keep a changed save (360x640 and 1280x800), and the yes opens clear of its trigger in 16 windows (es/en, text 100% and 130%). Mobile was not touched or rerun.

## Known limitations

- The initial web load is 529 bytes over 0.4.0 (38,297 against 37,768). The plan allowed 150: the allowance is **exceeded**, and the final review accepted it. `BUDGET` is 38,300; a different zlib or a different content hash moves the figure by a few bytes. The station chunk is 22,570 of 22,650.
- Kinfall's own **Abandon run** confirmation (map sheet and battle footer) still opens its yes partly over the button that opened it (17% to 55% of it, depending on the window), and has no arming delay. It was measured, not changed.
- At phone sizes the grid cell shows only the name and a mark; level, health and crew are in the **Details** sheet and the accessible name. The legend is in **Details** only. Locked and offline cells both use an `x`. The compact text is small (0.68rem) and has not been judged on a real phone.
- At text 150% on a phone the screens use the scrolling fallback; no whole grid cell is visible above the pinned rail without scrolling.
- Portrait windows that are neither a phone (480 px wide or less and 600 px tall or more) nor 800 px tall keep the rail capped at `max(6.5rem, 16dvh)`.
- The report no longer shows which modules were offline in which tick: each tick has a count, and the names are listed once. In Spanish the per-tick count does not say that it counts modules.
- At 360x640, text 130%, an offline "Invernadero" cell can break the word without a hyphen.
- No fit fixture carries a previous report into the plan, so the resource changes shown beside the bars from shift 2 on have no committed fit proof. A review probe found they fit.
- A blocked **End shift** is marked disabled for assistive technology but has no dimmed style (the station screen never shows it blocked).
- The load-failure notice keeps its language if the language changes while it is shown.
- The daily scenario, share codes, result sharing and unlocks are not offered (S4).
- A reload during a report lands on the next plan; that report is not shown again.
- The workshop module and the engineer, botanist and pilot roles have no rule of their own yet; the workshop's description says it has no effect.
- A module that needs crew produces nothing while nobody is assigned to it, where the [design spec](../specs/2026-11-29-station-simulator-design.md) says low output. The screen now says so; changing the rule is the owner's decision in S4.

## Owner checklist

See "Real-phone checks for the web station" in [owner-steps](../../owner-steps.md#real-phone-checks-for-the-web-station).
