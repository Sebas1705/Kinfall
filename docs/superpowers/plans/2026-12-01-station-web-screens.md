# Station web screens (S2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the second hub game playable on the web: a campaign of the station simulator (station grid, build sheet, shift report, end screen), saved and resumable, Spanish and English, with the console layout fit proofs, e2e and axe checks, all in a lazy chunk.

**Architecture:** The S1 core (`packages/core/src/station/`) stays the only source of rules. This plan adds platform-neutral view-models and a station controller in `packages/core` (so Android in S3 reuses them untouched), station strings registered lazily, and web screens under `apps/web/src/view/station/` that are `import()`ed from the hub card. Kinfall's code, goldens and initial web bundle are not touched beyond the hub card flipping to playable.

**Tech Stack:** TypeScript, Vite, vitest (core and web unit), Playwright (chromium + phone projects), axe, the existing console layout (`layout/spec.ts`) and DOM helpers (`screens/dom.ts`, `sheet.ts`).

**Spec:** `docs/superpowers/specs/2026-11-29-station-simulator-design.md` (sections 5 screens, 6, 7, 11 are binding). S1 plan: `docs/superpowers/plans/2026-11-30-station-core-simulation.md`.

**Base:** this plan stacks on branch `feat/station-design` (S1 is not merged; design section 11.5 asked for S2 to be planned once S1 is merged, so the numbers of S1 feed back). Work on a new branch `feat/station-web` cut from it.

## Global Constraints

- Kinfall goldens (battle, run, art) stay byte-identical; `apps/web` initial load stays at or under `BUDGET = 38_000` gzipped bytes (about 230 B of headroom today): **all station code, strings and CSS ship in lazy chunks**; only the hub card change and a tiny loader may touch the initial bundle, and the measured initial size must not grow by more than 150 B.
- Platform-neutral code in `packages/core` (no DOM, no React Native); deterministic: no `Math.random`, `Date`, timers; allowed Math members as in the S1 plan (floor, min, max, abs).
- Spanish and English for every user-visible string (parity test, as for the hub); repo content (code, comments, docs, commits) in English; commits with no trailers of any kind; never `--no-verify`; no push, PR, merge, tag or release in this plan.
- Console layout: landscape and portrait, no page scroll and no clipped text at 640x360 and 360x640, text 100% and 130%, es and en; screens use the `screen-primary` / `screen-rail` regions and the sheet pattern of the hub and event screens. Everything operable by keyboard; focus moves into each new screen's heading; the announcer says each screen name and each order result.
- Reduced motion (`html.reduce-motion` or the toggle) replaces the tick animation with the final report at once.
- The simulation never waits for the UI: the controller calls `endPlan` synchronously and the screen animates the returned `report.ticks`.
- No daily scenario, no share code, no unlock codex, no result sharing in this plan (S4). Unlocks are `[]`.
- Autosave only in the `plan` phase (design section 5); a save that fails validation is reported and offered for discard, never deleted silently (same rule as `runStorage`).
- Do not run `playwright install`; use the repo's existing e2e setup. State in the QA note what could not be run (device, Firefox, WebKit).

## Review Focus

- Language switch while on the station, shift and end screens re-renders without losing selection, orders left or the report (hub precedent: the focused item survives re-render).
- A reload in each phase: in `plan` resumes the exact state; during or after `report` resumes at the plan of the next shift (never replays a resolved shift, never loses it); a corrupt or older save shows the discard prompt and the hub still works.
- Rejected orders (not enough credits, no free crew, locked slot, no orders left) are explained in words by the announcer and never silently ignored or thrown.
- Long Spanish module names, 4 resource bars at 130% text, 5x4 grid at 360 px wide: no clipping, every cell reachable and at least 44 px (touch target) or a documented reason.
- The end screen after a loss at shift 1 to 3 (do-nothing campaign) and after a shift-30 tier-1 loss (the S1 balance caveat: the steady bot never wins the campaign, so the win card is covered with a hand-built state).
- Returning to the hub from the station and opening Kinfall afterwards: Kinfall's title, save and "Games" button behave exactly as in 0.4.0 (existing hub e2e keeps passing).

## File Structure

- `packages/core/src/platform/strings.station.ts` (new): `stationEn`, `stationEs`, `StationStringKey`; `packages/core/src/platform/i18n.ts` (modify): `registerStrings(en, es)` extending the tables at runtime and `t` accepting `StringKey | StationStringKey`.
- `packages/core/src/models/station.ts` (new): `buildStationModel`, `buildShiftModel`, `buildStationEndModel` and the selection and action-list helpers.
- `packages/core/src/models/stationController.ts` (new): the platform-neutral controller (orders, end of plan, continue, resume).
- `packages/core/src/platform/stationStorage.ts` (new): the save slot `kinfall.station.v1`.
- `packages/core/src/layout/spec.ts` (modify): `ScreenId` gains `'station'` and `'shift'`; `MIN_BUDGET` entries (measured in Task 6).
- `packages/core/src/games/registry.ts` (modify): `simulator` becomes `playable`; display name "Station" / "Estación" (provisional, id stays `simulator`).
- `apps/web/src/view/station/` (new): `stationPage.ts` (entry, lazy), `stationScreen.ts`, `shiftScreen.ts`, `buildSheet.ts`, `station.css`.
- `apps/web/index.html`, `apps/web/src/view/router.ts`, `apps/web/src/view/runPage.ts`, `apps/web/scripts/check-size.mjs` (modify).
- Tests: `packages/core/tests/models/station*.test.ts`, `tests/platform/stationStorage.test.ts`, `tests/platform/strings.station.test.ts`, `apps/web/tests/view/station*.test.ts`, `apps/web/tests/e2e/station*.spec.ts`.

---

### Task 1: Lazy station strings and the registry flip

**Files:**
- Create: `packages/core/src/platform/strings.station.ts`
- Modify: `packages/core/src/platform/i18n.ts`, `packages/core/src/games/registry.ts`, `packages/core/src/platform/strings.hub.ts`
- Test: `packages/core/tests/platform/strings.station.test.ts`, `packages/core/tests/games/registry.test.ts`

**Interfaces:**
- Consumes: the existing `STRINGS`, `t`, `createI18n` and the hub strings.
- Produces:
  - `stationEn` (const object) and `stationEs: Record<keyof typeof stationEn, string>`; `type StationStringKey = keyof typeof stationEn`.
  - `registerStrings(en: Record<string, string>, es: Record<string, string>): void` in `i18n.ts`: adds the keys to the shared tables, idempotent, and `t(key: StringKey | StationStringKey, params?)` resolves them. The `StationStringKey` import in `i18n.ts` is `import type` only, so the initial bundle gains no station text.
  - Key groups (exact names are the implementer's, but every group below must exist): `screen.station`, `screen.shift`, resource names and units, module names and one-line descriptions (10), crew roles (4), event names (15) and their response labels, order verbs (build, upgrade, repair, assign, mode, hull, recruit, respond), rejection reasons (one per `OrderResult` failure the S1 `applyOrder` can return), report lines (per resource delta, crew lost, event outcome), end titles (won, lost, the three loss causes), score formula lines, save prompts (resume, corrupt, discard), a11y labels for the grid.
  - Hub strings: `hub.game.simulator.name` becomes `Station` / `Estación`, the tagline becomes a real one-liner in both languages, and `simulator` is `playable` in `GAMES`.

- [ ] **Step 1: Write the failing tests:** `stationEs` has exactly the keys of `stationEn` and no empty values; every `{param}` placeholder in a string appears in its translation; `registerStrings` makes `t('station...')` return the Spanish text after `setLang('es')`; calling it twice is a no-op; `initialFocus(null)` is still `kinfall`; `findGame('simulator').status === 'playable'`; `gameFromSearch('?game=simulator')` returns `'simulator'`; the existing hub registry tests are updated where they asserted `soon` for the simulator (survival stays `soon`).
- [ ] **Step 2: Run** `cd packages/core && npx vitest run tests/platform tests/games`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above. Every module, event and response id in `STATION_CONTENT` needs a name key; add a test that iterates the content and asserts a key exists for each id (so S4 content additions fail loudly).
- [ ] **Step 4: Run** `npx vitest run` in `packages/core` and `npm run typecheck`. Expected: PASS, Kinfall goldens unchanged.
- [ ] **Step 5: Commit** `feat(core): lazy station strings and a playable hub entry`.

---

### Task 2: Station view-models

**Files:**
- Create: `packages/core/src/models/station.ts`
- Test: `packages/core/tests/models/station.test.ts`

**Interfaces:**
- Consumes: `StationState`, `StationContent`, `forecast`, `applyOrder`, `crewCapacity`, `moduleCrew`, `slotUnlocked`, `stationScore`, the `t` strings of Task 1.
- Produces:
  - `interface SlotCell { slot: number; state: 'locked' | 'empty' | 'module'; moduleId?: ModuleId; level?: 1 | 2 | 3; health?: number; offline?: boolean; crew?: number; crewNeeded?: number; mode?: string; label: string }` where `label` is the full spoken label ("Slot 3, Greenhouse level 2, health 80, 1 of 2 crew, offline").
  - `interface StationModel { resources: { id: ResourceId; value: number; delta: number | null; label: string }[]; shift: number; shiftsTotal: number; orders: number; tier: 1 | 2 | 3; slots: SlotCell[]; forecast: { text: string; category: string; severity: 1 | 2 | 3 } | null; response: { options: { id: string; label: string; costCredits: number; affordable: boolean }[]; chosen: string | null } | null; crew: { id: string; role: CrewRole; morale: number; slot: number | null; label: string }[]; canEndPlan: boolean }`.
  - `buildStationModel(state, content): StationModel`.
  - `interface SlotAction { order: Order; label: string; enabled: boolean; reason: string | null }` and `slotActions(state, content, slot: number): SlotAction[]`: for an empty unlocked slot, one `build` action per module the tier allows (and unlock allows); for a module, upgrade, repair, assign (each free crew), unassign if the order exists, mode toggles; plus the global actions (hull, recruit, respond options) from `globalActions(state, content)`. `enabled` and `reason` come from a dry run of `applyOrder` on a clone, never from duplicated rules.
  - `interface ShiftModel { shift: number; ticks: { n: number; lines: string[] }[]; event: { text: string; outcome: string } | null; deltas: { id: ResourceId; delta: number; label: string }[]; lostCrew: string[]; next: { text: string } | null; ended: boolean }` and `buildShiftModel(state, content): ShiftModel` reading `state.report`.
  - `interface StationEndModel { result: 'won' | 'lost'; title: string; cause: string; score: number; lines: { label: string; value: string }[] }` (the score formula shown term by term, each term computed with the same numbers as `stationScore`, and `sum === score` is tested) and `buildStationEndModel(state, content): StationEndModel`.

- [ ] **Step 1: Write the failing tests:** the model of a fresh station has 4 resources in a fixed order, 20 cells of which 8 are unlocked, orders 4, a forecast whose text names category and severity only and never an outcome; `slotActions` on an empty slot lists only buildable modules, marks an unaffordable one `enabled: false` with the S1 rejection reason in words, and never mutates the input state (hash unchanged); enabled flags equal what a real `applyOrder` would accept for every action over 30 random bot states (property test); `buildShiftModel` after `endPlan` lists 6 ticks and the event outcome without a roll number; `buildStationEndModel` terms sum to `stationScore`; all labels exist in both languages (render the models under `en` and `es` and assert no key falls back to its id); long Spanish labels stay under 60 characters for slots and under 100 for the shift lines.
- [ ] **Step 2: Run** `npx vitest run tests/models/station.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `station.ts`. Models are plain data (no functions) so Android serialises them the same way.
- [ ] **Step 4: Run** `npx vitest run tests/models tests/sim/determinism-guard.test.ts` and typecheck. Expected: PASS. Add `'packages/core/src/models'` handling only if the guard already scans it; the models must not use disallowed Math members either way.
- [ ] **Step 5: Commit** `feat(core): station view-models`.

---

### Task 3: Save slot and controller

**Files:**
- Create: `packages/core/src/platform/stationStorage.ts`, `packages/core/src/models/stationController.ts`
- Test: `packages/core/tests/platform/stationStorage.test.ts`, `packages/core/tests/models/stationController.test.ts`

**Interfaces:**
- Consumes: Task 2 models, `serializeStation`, `deserializeStation`, `validateStation`, `createStation`, `endPlan`, `advance`, `applyOrder`, `StorageLike` from `runStorage.ts`, `describe`.
- Produces:
  - `STATION_STORAGE_KEY = 'kinfall.station.v1'` and `createStationStorage(storage: StorageLike | null, content): { save(state): SaveResult; load(): StationLoadResult; clear(): SaveResult }` with `StationLoadResult = none | ok(state) | corrupt(error) | unavailable(error)` (same semantics as `RunStorage`: corrupt text is left in place).
  - `interface StationUi { showStation(m: StationModel, opts: { focus: boolean }): void; showShift(m: ShiftModel): void; showEnd(m: StationEndModel): void; showSavePrompt(kind: 'corrupt' | 'unavailable', error: string): void; announce(message: string): void }`.
  - `createStationController({ content, storage, ui, newSeed: () => string }): StationController` with `start(): void` (resume if a valid save exists, else a new campaign), `newCampaign(): void`, `select(slot: number | null): void`, `act(action: SlotAction): void`, `endPlan(): void`, `continue(): void`, `discardSave(): void`, `refresh(): void` (re-renders the current phase after a language change), `current(): 'station' | 'shift' | 'end'`.
  - Rules: a successful order saves; `endPlan` resolves, **does not** save the report phase but saves nothing until `continue()` advances to the next plan (a reload during the report resumes at that next plan, per Review Focus), then autosaves; a finished run keeps its final state in the slot until `newCampaign()` (so a reload on the end screen shows the end screen again, not a fresh game); a rejected order calls `ui.announce(reason)` and changes nothing.

- [ ] **Step 1: Write the failing tests:** storage round trip, `none` when empty, `corrupt` for tampered text with the text left in place, `unavailable` when `storage` is null or throws, a save over quota reports `{ ok: false }`; controller with a fake `ui`: `start()` with no save shows a fresh plan; an accepted order changes the model and saves; a rejected order announces its reason and the state hash is unchanged; `endPlan` then `continue` advances `shift` by one and saves; reload (new controller over the same storage) after `endPlan` and before `continue` resumes at the plan of the next shift with the report of the previous one **not** repeated; a do-nothing campaign driven only through the controller reaches `showEnd` with a lost result and never throws; `refresh()` re-emits the current screen's model without changing state; `newCampaign()` after the end replaces the slot.
- [ ] **Step 2: Run** `npx vitest run tests/platform/stationStorage.test.ts tests/models/stationController.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files; the controller holds no DOM and no timers.
- [ ] **Step 4: Run** the core suite and typecheck. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station save slot and controller`.

---

### Task 4: Router, layout contract and the lazy entry

**Files:**
- Modify: `packages/core/src/layout/spec.ts`, `apps/web/src/view/router.ts`, `apps/web/index.html`, `apps/web/src/view/runPage.ts`, `apps/web/scripts/check-size.mjs`, the mobile files that pattern-match every `ScreenId` (find them with `grep -rn "ScreenId\|MIN_BUDGET" apps/mobile/src apps/mobile/__tests__`)
- Create: `apps/web/src/view/station/stationPage.ts`
- Test: `packages/core/tests/layout/spec.test.ts`, `apps/web/tests/view/router.test.ts`, `apps/web/tests/view/runPage.test.ts`

**Interfaces:**
- Consumes: Task 1 registry flip, Task 3 controller.
- Produces:
  - `ScreenId` in `layout/spec.ts` and in `router.ts` gains `'station' | 'shift'`; `MIN_BUDGET.station` and `.shift` start at the provisional values `{ landscape: 275, portrait: 480 }` and `{ landscape: 250, portrait: 460 }` and are replaced by measured values in Task 6 (the comment block in `spec.ts` gets the measurement text, as the hub's has).
  - `index.html` gains `<section class="screen" data-screen="station" id="screen-station" hidden>` and `shift`, plus a build sheet host; the end screen reuses `screen-end`.
  - `startStationPage(host: StationHost): Promise<StationHandle>` in `stationPage.ts`, where `StationHost` carries the router, the announcer, the storage and the section elements, and `StationHandle` has `show()`, `refreshText()`, `leave()`; `runPage.ts` calls `import('./station/stationPage')` from the hub's `onPlay('simulator')` (and for `?game=simulator`), shows a short "Loading" announcement, and on import failure announces and stays on the hub.
  - The HUD "Games" button is offered on the station screen and on the end screen (never mid-shift report), and leaving the station keeps the save.
  - `check-size.mjs` reports the station chunk gzipped (information first; set `STATION_BUDGET` after Task 6 measures it, with the measurement in a comment as the other budgets have) and asserts the initial bundle did not grow by more than 150 B over the 0.4.0 measurement (37_768).
  - Mobile: only the type-level exhaustiveness fixes needed to keep `apps/mobile` typechecking and its tests passing; the Android station screens are S3. `'station'` and `'shift'` budgets are exercised by the mobile fit proofs only when S3 adds the screens, and this plan states that in the QA note.

- [ ] **Step 1: Write the failing tests:** router `show('station')` and `show('shift')` isolate their sections and announce `screen.station` / `screen.shift` in both languages; `layoutSpec` accepts the new ids and returns console mode at 640x360 text 1.0 and fallback above the budget; `runPage` with the hub card for `simulator` triggers the dynamic import (mock the module) and shows the station screen; import failure keeps the hub and announces; `?game=simulator` opens the station directly.
- [ ] **Step 2: Run** `npx vitest run` in `packages/core` and `apps/web`. Expected: FAIL.
- [ ] **Step 3: Implement** the changes with a stub `stationPage` that renders only the heading (screens come in Task 5), so this task is reviewable on its own.
- [ ] **Step 4: Run** `npx vitest run` (root), `npm run typecheck`, `npm run build`, `npm run size`. Expected: PASS, initial load within 150 B of 37_768, Kinfall goldens unchanged, mobile tests unchanged.
- [ ] **Step 5: Commit** `feat(web): route the station through a lazy chunk`.

---

### Task 5: Station, shift and build screens

**Files:**
- Create: `apps/web/src/view/station/stationScreen.ts`, `shiftScreen.ts`, `buildSheet.ts`, `station.css`
- Modify: `apps/web/src/view/station/stationPage.ts`
- Test: `apps/web/tests/view/stationScreen.test.ts`, `shiftScreen.test.ts`, `buildSheet.test.ts`

**Interfaces:**
- Consumes: Task 2 models, Task 3 controller (`StationUi`), `el`, `sheetStore` and the sheet helpers, the end screen renderer `renderEnd` (adapted through a small adapter from `StationEndModel`, not by changing Kinfall's `EndModel`).
- Produces:
  - `renderStation(host, model, handlers)`: primary region = the resource bars row and the 5x4 grid (`role="grid"`, one `role="gridcell"` button per slot with roving tabindex, arrows move by row and column, Enter selects, Escape clears the selection); rail = Orders left, **End shift**, and the context actions of the selected slot (`slotActions`), the global actions (hull, recruit) and the response options when an event is pending; info/sheet = selected slot detail, crew list, forecast. Disabled actions stay focusable with `aria-disabled` and their reason as accessible description.
  - `renderShift(host, model, handlers)`: the six ticks animate one line at a time (about 350 ms per tick, `aria-live` off during the animation and one polite announcement of the summary at the end), **Continue** is focused at once and skips the animation when pressed; reduced motion renders everything immediately.
  - `openBuildSheet(slot, actions, onPick)`: the picker for an empty slot as a sheet over `station` (not a route), modules with cost, power and crew need, unaffordable ones disabled with the reason.
  - CSS in `station.css` imported by `stationPage.ts` so it lands in the lazy chunk; it uses the existing dusk tokens and the `screen-primary`/`screen-rail` contract; icons are text initials for now (pixel icons are S4) and the resource bars have text values, not colour alone.

- [ ] **Step 1: Write the failing tests (jsdom):** the grid has 20 cells, 12 of them `aria-disabled` locked at tier 1; arrow keys move the roving tabindex across rows and columns and wrap per row; Enter on an empty slot opens the build sheet with focus inside it and Escape returns focus to that cell; picking a module calls the handler with the `build` order and closes the sheet; End shift is a real `button` and its handler runs once on double activation; an unaffordable build is `aria-disabled` with its reason readable by `aria-describedby`; the shift screen shows 6 tick rows after the animation, none before the first timer, and all at once under reduced motion; pressing Continue mid-animation shows the rest immediately and calls `continue()` once; every string in the DOM comes from `t` (no raw ids visible, test over both languages).
- [ ] **Step 2: Run** `npx vitest run tests/view/station*.test.ts tests/view/buildSheet.test.ts` in `apps/web`. Expected: FAIL.
- [ ] **Step 3: Implement** the three modules and the CSS; wire them in `stationPage.ts` (controller creation with web storage, `StationUi` implementation, router calls, end screen through `renderEnd`, the save prompt as an inline confirmation using `confirmInline`).
- [ ] **Step 4: Run** `npx vitest run` and `npm run typecheck` in `apps/web`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): station, shift and build screens`.

---

### Task 6: Measured budgets, fit proofs and e2e

**Files:**
- Create: `apps/web/tests/e2e/station.spec.ts`, `apps/web/tests/e2e/station-layout.spec.ts`, `apps/web/tests/e2e/station-a11y.spec.ts`
- Modify: `packages/core/src/layout/spec.ts` (measured budgets and comment), `apps/web/scripts/check-size.mjs` (`STATION_BUDGET`), `apps/web/tests/e2e/hub.spec.ts` (the simulator card is playable now)

**Interfaces:**
- Consumes: everything above; `run-helpers.ts` (`setLanguage`, `setTextSize`, `tabTo`), the fit helper pattern of `hub.spec.ts`.
- Produces: measured `MIN_BUDGET.station` and `.shift` (the maximum of minimum-fitting-height / text scale over text 1.0, 1.3, 1.5, landscape 640 and 914 wide, portrait 360 and 320 wide, English and Spanish, with the budget and the 320 px minimum lifted while measuring, rounded up to 5, and the method written in the comment as for the hub); the lazy chunk size and its `STATION_BUDGET`.

- [ ] **Step 1: Write the e2e (chromium project unless noted):**
  - flow: hub, choose Station, new campaign shows the plan with 4 orders and 8 unlocked slots; build a module (Docking Bay) with the keyboard only; orders left is 3; End shift shows the six ticks and the report; Continue lands on shift 2; reload resumes at shift 2 with the same orders reset to 4; language switch to es re-renders every visible string;
  - a do-nothing campaign driven by repeated End shift / Continue reaches the end screen (lost) and "New campaign" starts again; the hand-built win card is covered in the view test, not here;
  - fit: the station and shift screens at 640x360 and 360x640, es and en, text 100% and 130%, no page scroll, no clipped boxes, every grid cell and rail button inside the window (the `expectFits` pattern of the hub spec);
  - a11y: axe finds no violations on station, build sheet open, shift and end; focus lands on each screen's heading; the announcer text is asserted for a rejected order;
  - the three phone projects run the flow and the fit test where the existing projects do; Kinfall's own e2e still pass; Kinfall's "Games" button and the hub card for `survival` unchanged.
- [ ] **Step 2: Run** `cd apps/web && npx playwright test tests/e2e/station.spec.ts tests/e2e/station-layout.spec.ts tests/e2e/station-a11y.spec.ts`. Expected: FAIL (fit proofs fail against the provisional budgets, the rest against missing behaviour).
- [ ] **Step 3: Measure** the budgets as described, put the numbers and the method in the `spec.ts` comment, set `STATION_BUDGET` to the measured gzipped size rounded up with a short headroom, fix any real overflow found in `station.css` rather than raising the budgets above what the screens need.
- [ ] **Step 4: Run** from the repo root: `npx vitest run`, `npm run typecheck`, `npm run build`, `npm run size`, and the full `npx playwright test` in `apps/web`. Expected: PASS; initial load unchanged within 150 B; Kinfall goldens unchanged.
- [ ] **Step 5: Commit** `test(web): station e2e, fit proofs and measured layout budgets`.

---

### Task 7: Docs and QA note

**Files:**
- Create: `docs/station.md` (how the station game is structured and played, the screens, the save slot, the lazy chunk)
- Modify: `docs/owner-steps.md` (device checks for the web station on a phone), `README.md` or the docs index where the hub is described, the QA note file the repo already uses for releases (find it with `grep -rn "QA" docs | head`)

- [ ] **Step 1:** Write the docs in English following `docs-conventions` (read that skill first); record what was and was not run (no real phone, no Firefox or WebKit, Android not started), the S1 balance caveat (campaign not winnable by the steady bot; S4 retunes), and the provisional name.
- [ ] **Step 2: Run** the repo's docs checks if any exist (`npm run` scripts named docs or lint) and the full test suite once more.
- [ ] **Step 3: Commit** `docs: station web screens and QA note`.
