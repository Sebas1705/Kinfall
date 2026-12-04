# Station (the second game)

A turn-based space station manager, the second card of the game hub. **"Station" / "Estación" is a provisional display name**; the registry id is `simulator`. The rules live in `packages/core/src/station/` (phase S1) and the web screens in `apps/web/src/view/station/` (phase S2). Android has no station screens yet (phase S3): its hub shows the card as "coming soon" under the earlier name Simulator / Simulador, through a temporary override (`apps/mobile/src/platform/games.ts`) that S3 removes.

Design: [station simulator spec](superpowers/specs/2026-11-29-station-simulator-design.md). Plans: [S1 core](superpowers/plans/2026-11-30-station-core-simulation.md), [S2 web screens](superpowers/plans/2026-12-01-station-web-screens.md). What was and was not tested: [QA note](superpowers/notes/2026-12-03-station-web-qa.md). Where this page and the spec differ, this page describes the code.

## How it is played

Open the web game and press **Play** on the Station card, or open `/?game=simulator`. A valid save resumes at once and with no save a new campaign starts; a damaged save is reported instead and nothing starts until you discard it (see [Save slot](#save-slot)).

A campaign is 30 shifts. The station starts with a reactor, a solar array, life support, a greenhouse and a habitat, three crew (engineer, botanist, medic), nobody assigned, and 20 power, 30 air, 30 supplies and 60 credits.

Each shift has two steps:

1. **Plan.** Spend up to 4 orders: build, upgrade, repair, assign or unassign crew, set a module's mode (greenhouse: food or oxygen), expand the hull, recruit, or answer the announced event. The forecast gives the event's category and severity, never its result; the response group is headed by the event's name and severity. A response costs one order (some also cost credits). Doing nothing is the free default: the group states it ("If you do nothing: ...") and the `ignore` response is not offered as an order, although the rules still accept it. Each accepted order is announced with the orders left. Most orders that cannot be given stay listed with the reason (for example one you cannot pay for). Some are left out instead: upgrading a module at level 3, repairing an undamaged one, setting the current mode, building a module the hull tier or the unlocks do not allow, and expanding the hull at tier 3.
2. **Report.** **End shift** resolves six ticks; the event applies at tick 3. The report shows the six ticks, the resource changes, the event's outcome, crew lost and the next forecast. In every window, each tick writes the resource values without units and counts the offline modules, and the summary names those modules once. **Continue** during the animation shows the rest at once; the next press goes back to the plan, or to the end screen when the campaign is over. With reduced motion the whole report appears immediately.

Rules worth knowing:

- A module that needs crew produces in proportion to the crew assigned to it, so with nobody assigned it produces nothing. Reactor power does not depend on crew. The [design spec](superpowers/specs/2026-11-29-station-simulator-design.md) says an unassigned module runs at low output; S1 gives it none. **Ruling:** S2 keeps the S1 rule and only says so on screen (the slot's name and details read "no crew: not producing", and the first plan of a campaign hints at assigning crew); whether the rule changes is the owner's decision in S4.
- When power is short, the least important modules switch off first. A module at 0 health stays offline until repaired (2 supplies).
- Of the crew roles, only the medic has a rule of its own in this version (an illness has no effect while one is aboard). The workshop module has no effect yet.
- The hull has three tiers: 8, 14 and 20 unlocked slots, and room for 6, 7 and 8 crew. Expanding it costs credits (120, then 240) and needs upgraded modules and enough crew.
- The laboratory and the shield need an unlock, and so does the derelict ship event. A web campaign starts with no unlocks.
- The campaign is **lost** when no crew are left, when air is 0 at the end of two shifts in a row, or when shift 30 ends below tier 3. It is **won** by finishing shift 30 at tier 3.
- Score: shifts survived x 100, crew alive x 50, hull tier x 200, credits / 10. The end screen shows each term.
- The same seed and the same orders give the same station. The seed of a web campaign is random and is not shown.

### Balance

The campaign is not winnable by the repository's steady bot: over 500 seeds (`npm run bots:station`, 2026-12-03) it survived all 30 shifts but won 0%. Phase S4 retunes the numbers. Core changes there move `packages/core/tests/golden/station.golden.json` (`npm run golden:station`; review the diff).

### Not offered yet

The daily scenario (the core has it, the web does not start it), share codes, result sharing and the unlock codex are phase S4.

## Starting over

**Abandon campaign**, at the end of the plan's rail, asks first (the focus starts on **Keep playing**) and then replaces the saved campaign with a new one. A double tap or double click cannot confirm it: the question's **Abandon** button opens away from the spot that was activated, and a click or tap on it does nothing for the first half second, or as the second click of a double click. The keyboard is not delayed, since the focus is on **Keep playing**. A new campaign also starts from the end screen (**New run**), or after discarding a damaged save.

## Screens (web)

All use the console layout (`packages/core/src/layout/spec.ts`): a primary region and a rail, no page scroll.

| Screen | Primary region | Rail and sheets |
|---|---|---|
| `station` (plan) | Shift and tier, four resource bars, forecast, 5x4 slot grid | Orders left, **End shift**, the new-campaign hint, the selected slot and its orders, the event response, station orders, **Abandon campaign**. **Details** sheet: selected slot, the mark legend, crew list, forecast |
| Build picker | A sheet over `station`, opened from an empty slot | Every module the slot could take, with cost, power and crew need |
| `shift` (report) | Six ticks, then the summary | **Continue** |
| End | The shared end screen with the cause and the score terms | **New run** |

The HUD **Games** button returns to the hub from the station and end screens and keeps the save; it is hidden on the shift report. A language change redraws the current screen without replaying the animation.

Grid keys: arrows move between slots, Home and End go to the ends of a row, Enter selects (and opens the build picker on an empty slot), Escape clears the selection (from the rail it also returns the focus to the slot that was selected).

On portrait phones (up to 480 px wide and at least 600 px tall) and on portrait windows at least 800 px tall, the plan takes the height its content needs and the rail gets the rest, never less than `max(6.5rem, 16dvh)`. Other portrait windows cap the rail at that value.

### Layout budgets and the compact cell

`MIN_BUDGET` for `station` and `shift` is **276 in landscape and 492 in portrait** (window height divided by text scale). Both are real consoles at 640x360 and 360x640 with 100% and 130% text. Beyond that, for example those windows at 150%, they use the scrolling fallback, where the rail stays pinned and the grid may need scrolling.

To hold that, small console regions (rem container queries in `station.css`) use a compact face:

- A grid cell shows the module name plus a mark: `x` offline (also a dashed border and a struck name), `!` damaged, a hollow circle for short of crew (the **Details** sheet has the legend). Level, health and crew are in the **Details** sheet and in the cell's accessible name; a module idle for lack of crew says so there instead of its crew count.
- The report sets its ticks in two columns, in smaller type.

Roomier windows keep the full cell face. An Android client shares these budgets and needs its own compaction.

## Save slot

- One slot, `localStorage` key `kinfall.station.v1`, separate from Kinfall's `webgames.run.v1`. Format: version, checksum and state (`packages/core/src/station/codec.ts`).
- It is written when a campaign starts, after every accepted order and on **End shift**. End shift saves the next plan (or the final state) before the report is shown, so a reload during the report resumes at the next shift: no shift is replayed or lost, and the report is not shown again.
- A save that fails validation is reported and kept until the player confirms **Discard it**.
- If storage is blocked or a write fails, the campaign stays playable and a warning says it is not being saved.

## Code and lazy loading

| Path | Contents |
|---|---|
| `packages/core/src/station/` | State, content, orders, shift resolution, events, score, codec, bots, worst-case fit fixtures (`fixtures.ts`) |
| `packages/core/src/models/station.ts`, `stationController.ts`, `softBreaks.ts` | Screen view-models, the controller and the soft hyphenation of cell names, platform-neutral, for web and a future Android client |
| `packages/core/src/platform/stationStorage.ts`, `strings.station.ts`, `registerStrings.ts` | Save slot; Spanish and English strings, registered at run time |
| `apps/web/src/view/station/` | `stationPage.ts` (entry), the station and shift screens, the build sheet, `station.css` |

`runPage.ts` imports `stationPage` the first time the station is opened, so the engine, content, strings, screens and CSS ship in one lazy chunk. A failed load shows a notice and **Play** retries. Only the hub card, the loader, its two strings, the `?game=simulator` entry and the two layout ids are in the initial load.

`npm run size` (after `npm run build`), gzipped bytes on 2026-12-04:

| Measure | Size | Budget |
|---|---|---|
| Initial load | 38,437 | 38,440 |
| Station chunk, lazy | 22,544 | 22,650 |

The S2 plan allowed the initial load to grow by 150 bytes over 0.4.0 (37,768). It grew by 530 with the Station entry, so the allowance is exceeded: the two Station taglines, the race-safe loader with its two strings and the new entry points pass it on their own. The final review accepted that and lowered the budget to 38,300. The shared guard of the inline confirmation against a double activation, used by every game, then added 138 bytes (668 over 0.4.0) and raised the budget to 38,440; `check-size.mjs` prints the growth and enforces only the budgets. `registerStrings` lives in its own module (`platform/registerStrings.ts`) so that it ships with the station chunk.

## Hand-off to Android (S3)

- **Delete `apps/mobile/src/platform/games.ts` and its test (`apps/mobile/__tests__/platform/games.test.ts`)**, and import `GAMES`, `findGame` and `initialFocus` from `@kinfall/core/games/registry` again.
- Reuse the core view-models and controller; Android needs its own compaction to meet the layout budgets above.

## Tests

- Core: Vitest under `packages/core/tests` (rules, golden runs, view-models, controller, storage, strings, layout).
- Web: Vitest in `apps/web/tests/view`; Playwright in `apps/web/tests/e2e`: `station.spec.ts` (flows), `station-fit.spec.ts` (worst-case saves from `packages/core/src/station/fixtures.ts`, seeded by `station-fixtures.ts`, against the budgets), `station-layout.spec.ts`, `station-a11y.spec.ts` (axe, focus, announcements) and `hub.spec.ts`.
