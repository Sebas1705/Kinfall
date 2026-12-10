# Station (the second game)

A turn-based space station manager, the second card of the game hub. **"Station" / "Estación" is a provisional display name**; the registry id is `simulator`. The rules live in `packages/core/src/station/` (phase S1), the web screens in `apps/web/src/view/station/` (phase S2) and the Android screens in `apps/mobile/src/screens/station/` (phase S3). Both hubs offer the card as playable, from the shared registry (`packages/core/src/games/registry.ts`).

Design: [station simulator spec](superpowers/specs/2026-11-29-station-simulator-design.md). Plans: [S1 core](superpowers/plans/2026-11-30-station-core-simulation.md), [S2 web screens](superpowers/plans/2026-12-01-station-web-screens.md), [S3 Android screens](superpowers/plans/2026-12-04-station-android-screens.md). What was and was not tested: [web QA note](superpowers/notes/2026-12-03-station-web-qa.md), [Android QA note](superpowers/notes/2026-12-04-station-android-qa.md). Where this page and the spec differ, this page describes the code.

## How it is played

Open the web game and press **Play** on the Station card, or open `/?game=simulator`; on Android, choose the Station card on the hub and press **Play**. A valid save resumes at once and with no save a new campaign starts; a damaged save is reported instead and nothing starts until you discard it (see [Save slot](#save-slot)).

A campaign is 30 shifts. The station starts with a reactor, a solar array, life support, a greenhouse and a habitat, three crew (engineer, botanist, medic), nobody assigned, and 20 power, 30 air, 30 supplies and 60 credits.

Each shift has two steps:

1. **Plan.** Spend up to 4 orders: build, upgrade, repair, assign or unassign crew, set a module's mode (greenhouse: food or oxygen), expand the hull, recruit, or answer the announced event. The forecast gives the event's category and severity, never its result; the response group is headed by the event's name and severity. A response costs one order (some also cost credits). Doing nothing is the free default: the group states it ("If you do nothing: ...") and the `ignore` response is not offered as an order, although the rules still accept it. Each accepted order is announced with the orders left. Most orders that cannot be given stay listed with the reason (for example one you cannot pay for). Some are left out instead: upgrading a module at level 3, repairing an undamaged one, setting the current mode, building a module the hull tier or the unlocks do not allow, and expanding the hull at tier 3.
2. **Report.** **End shift** resolves six ticks; the event applies at tick 3. The report shows the six ticks, the resource changes, the event's outcome, crew lost and the next forecast. In every window, each tick writes the resource values without units and counts the offline modules, and the summary names those modules once. **Continue** during the animation shows the rest at once; the next press goes back to the plan, or to the end screen when the campaign is over. With reduced motion the whole report appears immediately.

Rules worth knowing:

- A module that needs crew produces in proportion to the crew assigned to it, so with nobody assigned it produces nothing. Reactor power does not depend on crew. The [design spec](superpowers/specs/2026-11-29-station-simulator-design.md) says an unassigned module runs at low output; S1 gives it none. The owner kept the rule (2026-12-10): the slot's name and details read "no crew: not producing", and the first plan of a campaign hints at assigning crew.
- When power is short, the least important modules switch off first. A module at 0 health stays offline until repaired (2 supplies).
- Of the crew roles, only the medic has a rule of its own in this version (an illness has no effect while one is aboard). The workshop module has no effect yet.
- The hull has three tiers: 8, 14 and 20 unlocked slots, and room for 6, 7 and 8 crew. Expanding it costs credits and supplies (20 cr and 150 crates, then 40 cr and 300 crates) and needs upgraded modules and enough crew.
- The laboratory and the shield need an unlock, and so does the derelict ship event. A web campaign starts with no unlocks.
- The campaign is **lost** when no crew are left, when air is 0 at the end of two shifts in a row, or when shift 30 ends below tier 3. It is **won** by finishing shift 30 at tier 3.
- Score: shifts survived x 100, crew alive x 50, hull tier x 200, credits / 10. The end screen shows each term.
- The same seed and the same orders give the same station. The seed of a web campaign is random and is not shown.

### Daily challenge

The same 12 shifts for everyone on a given **UTC date**: the date sets the order of the day's 12 events and the dice. Start, crew and resources are fixed, unlocks are ignored, and surviving all 12 shifts wins. Design: [daily spec](superpowers/specs/2026-12-10-station-daily-design.md).

- **Daily challenge** (under the orders on the plan, and on the campaign's end screen) opens a panel: **Play today**, **Continue** (an unfinished attempt, with its date), **Last result** (a finished one), a field for a code and **Back to campaign**. Starting another attempt while one is unfinished asks first.
- A code is `KF-S1-YYYYMMDD`. `S1` is `STATION_RULES` in `packages/core/src/station/daily.ts`: raise it whenever a change would make the same day play differently. Case and outer spaces are ignored; a malformed code, an impossible date, a day before 2026-12-01, a day after today (UTC) and another version are refused, each with its own message.
- The daily's end screen shows a text card (date and attempt, outcome and score, shifts, crew and hull, code). Web: **Share** where the browser has a share sheet, and **Copy**. Android: **Share**. Then **Try again** (a new attempt on the same date) and the way back to the campaign.
- Attempts are unlimited; the number counts the attempts started for that date on this device.
- The daily has its own save slot and never touches the campaign's.

### Balance

Measured over 500 seeds (`npm run bots:station`, 2026-12-10), with no unlocks (the daily column is one seed shape; a test also holds `steady` at 90% or more over 500 dates):

| Policy | Campaign wins | Daily wins |
|---|---|---|
| `steady` bot | 39.2% | 100% |
| `random` | 0% | 11.2% |

The targets (`steady` wins 30 to 50% of campaigns, `random` at most 1%, `steady` survives the daily in 90% or more) are held by a test in `packages/core/tests/station/bot.test.ts`. Both halves of the hull cost count, and the supply half is sharp: with the same bot, 125 and 250 crates win 71% and 175 and 350 win none. The figures describe this bot, not a person. See the [balance design](superpowers/specs/2026-12-10-station-balance-design.md). Changes to numbers or rules move `packages/core/tests/golden/station.golden.json` (`npm run golden:station`; review the diff).

### Not offered yet

The unlock codex is the rest of phase S4. There is no leaderboard and no replay screen; a code names a day, not a score.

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

Roomier windows keep the full cell face. The Android screens share these budgets and have their own compaction (below).

## Screens (Android)

`apps/mobile/src/screens/station/`, one native-stack route (`Station`, from the hub's **Play**) that draws every view of the station session (`apps/mobile/src/station/`): loading, the plan, the shift report, the end and the damaged save. The views are the web's, from the same core view-models and controller (`packages/core/src/models/station.ts`, `stationController.ts`), in the console layout of the other Android screens: no page scroll, sizes from `planMetrics.ts` and `shiftMetrics.ts`, which the fit tests prove for every console row of the layout contract (360x640 and 640x360 at 100% and 130% text included). Beyond the console the screens are the scrolling fallback: the primary region scrolls and the rail stays pinned. Each primary region also sits in a scroll view that keeps its least height, so system bars that eat into the window (the contract ignores them) make it scroll instead of cutting the grid.

| View | Primary region | Rail and sheets |
|---|---|---|
| Plan (`PlanView`) | The four resource bars, the forecast (the info band in portrait) and the 5x4 grid, with the compact cell face (name plus mark) | Orders left, **End shift**, the hint, the selected slot and its orders, the event response, station orders. **Details** sheet: the shift and hull tier (the HUD heading can be cut short), selected slot, mark legend, crew, forecast. **Settings** sheet: the app settings, **Games** and **Abandon campaign** |
| Build sheet (`BuildSheet`) | A sheet over the plan, opened from an empty cell or **Build here** | Every module the slot could take, each disabled one with its reason |
| Report (`ShiftView`) | Six ticks in two columns, then the summary | **Continue**. **Settings** holds **Games** |
| End (`StationEndView`) | The result, the score and the cause | **New run**, **Games**. **Details**: the score terms |
| Damaged save (`CorruptView`) | The notice | **Discard it** with an inline confirmation. **Settings** holds **Games** |

Differences from the web:

- **Games** and **Abandon campaign** live in the **Settings** sheet (the HUD has no room for them), not in the HUD and at the end of the rail. The end screen keeps **Games** in its rail.
- **Android back** never asks to abandon. On the plan it closes an open sheet, then drops the abandon question, then the selection, then leaves for the hub (the save stays). On the report it is **Continue** (with the same wait). On the end and the damaged save it leaves (after dropping an open question). The iOS swipe back leaves too.
- Taps carried over from the screen before are ignored: **End shift** and every order for 400 ms after a plan arrives (an open from the hub, the next shift, a new campaign; a selection, an order's redraw or a language change does not count), and orders again for 400 ms after one applies (`ORDER_GUARD_MS` in `apps/mobile/src/station/session.ts`); **Continue** for 400 ms after the report arrives, again after a press showed the rest and again when the ticks finish by themselves; the build sheet's modules and a tap outside it for 400 ms after it opens (its **Close** and Android back work at once); **New run**, **Games** and back on the end screen for 500 ms; and the yes of every inline confirmation for 1 s (the shared `ConfirmPanel`).
- The save is AsyncStorage key `kinfall.station.v1`, beside Kinfall's run, written in order (`apps/mobile/src/station/slot.ts`). A kill during the report reopens on the next plan, as a web reload does.

TalkBack:

- A new view takes the focus on its heading. An accepted order is spoken with the orders left (a polite live region in the rail; while the build sheet is open the sheet speaks it on its own line, and the "done" line of a build is held until the sheet is gone so it is not lost). An order or module that cannot be given stays pressable but is marked disabled for TalkBack, with its reason as the hint and as text under it; a press announces the reason.
- The report's summary is spoken once, after the ticks (at once with reduced motion, the system's or the app's own), in the language it completed in; a language change redraws the report without replaying or repeating it.
- The sheets hide the screen behind them from TalkBack while open, and closing one returns the focus to what opened it (a cell, **Build here**, **Details**, **Settings**).
- The report's ticks are not marked busy while they play: React Native on Android adds "busy" to an element's description and never takes it off, so TalkBack would keep saying it after the report completed.

The cell's mark sits in a 5 dp band above the name, in the cell's top right corner (`MARK_TOP`, `MARK_BAND` in `planMetrics.ts`; tests in `PlanView.test.tsx` and `planMetrics.test.ts` keep the name below the mark and the mark inside the selected cell's plate border on the right). In the tightest console cells (48 dp, for example 360x640 at text 130%) the mark still lies on the cell's top border, so it is backed by the frame's body colour (no extra height) and keeps its contrast over the border's lines; `PlanView.test.tsx` checks that backing in light and dark. A taller band does not fit the budgets. What was seen on the emulator and what was not checked is in the [Android QA note](superpowers/notes/2026-12-04-station-android-qa.md).

## Save slot

- One slot, `localStorage` key `kinfall.station.v1`, separate from Kinfall's `webgames.run.v1`. Format: version, checksum and state (`packages/core/src/station/codec.ts`).
- It is written when a campaign starts, after every accepted order and on **End shift**. End shift saves the next plan (or the final state) before the report is shown, so a reload during the report resumes at the next shift: no shift is replayed or lost, and the report is not shown again.
- A save that fails validation is reported and kept until the player confirms **Discard it**.
- If storage is blocked or a write fails, the campaign stays playable and a warning says it is not being saved.
- The daily challenge uses the same format under `kinfall.station.daily.v1`, with the attempts started per date in `kinfall.station.daily.attempts.v1` (web `localStorage`, Android AsyncStorage).

## Code and lazy loading

| Path | Contents |
|---|---|
| `packages/core/src/station/` | State, content, orders, shift resolution, events, score, codec, bots, worst-case fit fixtures (`fixtures.ts`) |
| `packages/core/src/models/station.ts`, `stationController.ts`, `softBreaks.ts` | Screen view-models, the controller and the soft hyphenation of cell names, platform-neutral, shared by the web and Android |
| `packages/core/src/station/daily.ts`, `platform/stationDaily.ts`, `models/stationDaily.ts` | Daily date, seed and code; its slot and attempt count; the panel and the result card |
| `packages/core/src/platform/stationStorage.ts`, `strings.station.ts`, `registerStrings.ts` | Save slot; Spanish and English strings, registered at run time |
| `apps/web/src/view/station/` | `stationPage.ts` (entry), the station and shift screens, the build sheet, `station.css` |
| `apps/mobile/src/station/` | The Android station session (`session.ts`), its ordered AsyncStorage slot (`slot.ts`) and the React provider |
| `apps/mobile/src/screens/station/` | The Android route (`StationScreen.tsx`), its views, the build sheet and the metrics the fit tests prove |

`runPage.ts` imports `stationPage` the first time the station is opened, so the engine, content, strings, screens and CSS ship in one lazy chunk. A failed load shows a notice and **Play** retries. Only the hub card, the loader, its two strings, the `?game=simulator` entry and the two layout ids are in the initial load.

`npm run size` (after `npm run build`), gzipped bytes on 2026-12-10:

| Measure | Size | Budget |
|---|---|---|
| Initial load | 38,436 | 38,440 |
| Station chunk, lazy | 26,231 | 26,231 |

The S2 plan allowed the initial load to grow by 150 bytes over 0.4.0 (37,768). It grew by 530 with the Station entry, so the allowance is exceeded: the two Station taglines, the race-safe loader with its two strings and the new entry points pass it on their own. The final review accepted that and lowered the budget to 38,300. The shared guard of the inline confirmation against a double activation, used by every game, then added 138 bytes (668 over 0.4.0) and raised the budget to 38,440; `check-size.mjs` prints the growth and enforces only the budgets. `registerStrings` lives in its own module (`platform/registerStrings.ts`) so that it ships with the station chunk.

## Tests

- Core: Vitest under `packages/core/tests` (rules, golden runs, view-models, controller, storage, strings, layout).
- Web: Vitest in `apps/web/tests/view`; Playwright in `apps/web/tests/e2e`: `station.spec.ts` (flows), `station-fit.spec.ts` (worst-case saves from `packages/core/src/station/fixtures.ts`, seeded by `station-fixtures.ts`, against the budgets), `station-layout.spec.ts`, `station-daily.spec.ts` (the daily: flows, codes, axe, fit), `station-a11y.spec.ts` (axe, focus, announcements) and `hub.spec.ts`.
- Android: Jest in `apps/mobile/__tests__/station/` (session, slot, every view, the fit proofs in `planMetrics.test.ts` and `shiftMetrics.test.ts`, whole campaigns in `campaignPath.test.tsx`, the daily in `daily.test.tsx`) plus the station rows of the screen sweep (`apps/mobile/__tests__/screens/Layout.test.tsx`) and the hub and back cases of `apps/mobile/__tests__/navigation.test.tsx`. The Maestro flow `apps/mobile/.maestro/smoke-station.yaml` (hub, one order, a shift, the hub, back to shift 2) has a Jest twin in `campaignPath.test.tsx`; Maestro itself has not been run (see the [Android QA note](superpowers/notes/2026-12-04-station-android-qa.md)).
