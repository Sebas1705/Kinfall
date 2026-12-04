# Station Android screens (S3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the station playable in the Android app: a saved and resumable campaign (slot grid, build sheet, shift report, end screen), in Spanish and English, in the console layout, proven with Jest and tried on an emulator.

**Architecture:** The rules, view-models and controller in `packages/core` are reused. The controller takes a synchronous storage, so the app gives it an in-memory copy of the `kinfall.station.v1` slot that writes through to AsyncStorage in order. A plain TypeScript station session implements the controller's `StationUi` port and publishes a snapshot that React reads with `useSyncExternalStore`, as `run/session.ts` does for Kinfall. Screens live in `apps/mobile/src/screens/station/` and reuse `Screen`, `Hud`, `Sheet`, `ConfirmPanel` and `Button`.

**Tech Stack:** Expo 58, React Native 0.88, React Navigation native stack, AsyncStorage, Jest (`jest-expo`) with Testing Library, vitest and Playwright for the two shared changes.

**Spec:** `docs/superpowers/specs/2026-11-29-station-simulator-design.md` (screens, technical design and quality bar are binding). Behaviour reference: `docs/station.md` and the S2 web screens in `apps/web/src/view/station/`.

**Base:** new branch `feat/station-android` cut from `feat/station-web` (S1 and S2 are local, not merged). Task 1 merges `fix/abandon-double-tap` (open PR 4) into it.

## Global Constraints

- Android reuses `@kinfall/core/models/station` and `models/stationController` without changing their behaviour. No rule is copied into the app.
- Kinfall goldens stay byte-identical. The station balance is not touched (S4). No daily scenario, share code, codex or result sharing.
- Console layout: `MIN_BUDGET.station` and `.shift` stay 276 landscape / 492 portrait. No page scroll at 640x360 and 360x640 at 100% and 130% text, es and en. Only the rail's list of orders, sheets and the fallback layout scroll.
- Every touchable has a role, a name, its state and a 48 dp target (the sweep in `__tests__/screens/Layout.test.tsx`).
- Spanish and English for every visible and spoken string; new keys go in both tables (parity tests). Repo content in English.
- Save slot: the key and format of `packages/core/src/platform/stationStorage.ts` (`kinfall.station.v1`). A save that fails validation, or could not be read, is never overwritten or deleted without the player's confirmation.
- Web budgets: `STATION_BUDGET = 22_650` holds. The initial-load `BUDGET` may rise from 38_300 to **at most 38_450**, only for the shared confirm guard merged in Task 1.
- Commits with the configured identity and no trailers; never `--no-verify`; no push, PR, merge into another branch, tag or release in this plan. Never run `playwright install`. Do not install Maestro or any other tool.
- Emulator: other sessions may share adb. Start an own instance (`-read-only`, own `-port`) and pass `-s <serial>` to every adb command.

## Review Focus

- A failed or slow AsyncStorage: a read that fails once must not let a new campaign overwrite the saved one; quick consecutive orders land in order; leaving and re-entering the station while a write is pending reads the latest state.
- Double taps on controls that move: an order list that redraws under the finger, a build sheet that slides over the tapped cell, Continue where End shift was, New run where Continue was.
- Leaving at any moment (Android back, Games, process death) and returning: the plan resumes exactly; during a report it resumes at the next shift.
- Real phones lose height to system bars, which the layout contract ignores: the bottom grid row must stay reachable (the primary region scrolls when it is short) on a 360x640 window with 72 dp of insets.
- Language switch on the plan, report, end and corrupt screens keeps the selection and does not replay the report.

## File Structure

- Core: `packages/core/src/station/fixtures.ts` (moved from the web e2e), `packages/core/src/models/softBreaks.ts` (moved from the web screen).
- `apps/mobile/src/station/slot.ts` (storage bridge), `session.ts` (state and `StationUi`), `useStationSession.tsx` (context and hook).
- `apps/mobile/src/screens/station/`: `StationScreen.tsx` (route: view choice, back, language), `PlanView.tsx`, `SlotGrid.tsx`, `OrderRail.tsx`, `BuildSheet.tsx`, `ShiftView.tsx`, `StationEndView.tsx`, `CorruptView.tsx`, `planMetrics.ts`, `shiftMetrics.ts`.
- Changed: `App.tsx`, `src/navigation/AppNavigator.tsx`, `src/screens/HubScreen.tsx`, `src/screens/hubMetrics.ts`. Deleted: `src/platform/games.ts` and `__tests__/platform/games.test.ts` (Task 8).

---

### Task 1: Base branch with the shared double-tap guard

**Files:**
- Modify: `apps/web/src/view/station/stationScreen.ts` (`askAbandon`), `apps/web/scripts/check-size.mjs`, `docs/station.md` (size table)
- Test: existing `apps/web/tests/e2e/confirm-guard.spec.ts`, `station*.spec.ts`

**Interfaces:**
- Produces: `confirmInline(trigger, { ..., onYes: (e: Event) => void })` that already ignores a double activation; `ConfirmPanel` with exported `ARM_MS = 1000`; test helper `apps/mobile/test-utils/answerLater.ts`.

- [ ] **Step 1:** `git switch -c feat/station-android feat/station-web`, then `git merge --no-ff fix/abandon-double-tap -m "merge: the double tap guard for abandon and discard"`. Expected: no conflicts.
- [ ] **Step 2:** In `askAbandon`, remove its own timing and `detail` check (and its `ARM_MS`); `onYes: () => onYes()`. Keep the placement of the buttons.
- [ ] **Step 3:** Run `npm test`, `npm run typecheck`, then in `apps/web` `npm run build && npm run size` and the Playwright specs `confirm-guard`, `station`, `station-a11y`. Expected: all pass except possibly the initial budget.
- [ ] **Step 4:** Set `BUDGET` to the measured initial size rounded up to the next 10, never above 38_450, with a comment giving the measurement; update the size table in `docs/station.md`. `npm run size` passes.
- [ ] **Step 5:** Commit `refactor(station): use the shared confirm guard for abandon`.

### Task 2: Share the fit fixtures and the soft hyphenation

**Files:**
- Create: `packages/core/src/station/fixtures.ts`, `packages/core/src/models/softBreaks.ts`
- Modify: `apps/web/tests/e2e/station-fixtures.ts`, `apps/web/src/view/station/stationScreen.ts`
- Test: `packages/core/tests/station/fixtures.test.ts`, `packages/core/tests/models/softBreaks.test.ts`

**Interfaces:**
- Produces: `FIXTURES = ['fresh','t1one','t1full','late','blackout','crewlost'] as const`, `type Fixture`, `fixtureState(name: Fixture): StationState` (from `@kinfall/core/station/fixtures`); `softBreaks(text: string): string` (from `@kinfall/core/models/softBreaks`).

- [ ] **Step 1:** Failing tests: `for (const f of FIXTURES) expect(deserializeStation(serializeStation(fixtureState(f)), STATION_CONTENT).ok).toBe(true)`; `expect(softBreaks('Invernadero')).toContain('­')`; `expect(softBreaks('Carga')).toBe('Carga')`.
- [ ] **Step 2:** Run `npm test -- fixtures softBreaks`. Expected: FAIL, module not found.
- [ ] **Step 3:** Move the bodies unchanged. The web e2e file keeps only `openStationFixture` and re-exports `FIXTURES`, `Fixture`, `fixtureState`.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, web build, size, `station-fit.spec.ts`. Expected: PASS, both budgets hold.
- [ ] **Step 5:** Commit `refactor(core): share the station fixtures and soft hyphenation`.

### Task 3: Storage bridge and station session

**Files:**
- Create: `apps/mobile/src/station/slot.ts`, `session.ts`, `useStationSession.tsx`
- Test: `apps/mobile/__tests__/station/slot.test.ts`, `session.test.ts`; Create `apps/mobile/test-support/stationFixtures.ts` (a session over `memoryStorage()` seeded with a core fixture)

**Interfaces:**
- Consumes: `createStationController`, `StationUi`; `AsyncStorageLike`; `STATION_STORAGE_KEY`; `memoryStorage()` from `test-support/runFixtures`.
- Produces:

```ts
// slot.ts
export interface StationSlot { storage: StorageLike | null; whenIdle(): Promise<void> }
export function openStationSlot(storage: AsyncStorageLike | null, on: { writeFailed(error: string): void; wrote(): void }): Promise<StationSlot>;

// session.ts
export const ORDER_GUARD_MS = 400;
export type StationView = 'loading' | 'station' | 'shift' | 'end' | 'corrupt';
export interface StationSnapshot {
  view: StationView;
  station: StationModel | null; shift: ShiftModel | null; end: StationEndModel | null;
  selected: number | null; actions: SlotAction[];
  announcement: { n: number; text: string } | null;
  saveWarning: string | null;   // storage error text; the screen builds the sentence
  arrival: number;              // bumped when a screen is newly shown (focus), not on redraws
}
export interface StationSession {
  getSnapshot(): StationSnapshot; subscribe(l: () => void): () => void;
  open(): Promise<void>;        // waits for pending writes, re-reads the slot, starts the controller
  select(slot: number | null): void; act(action: SlotAction): void; endPlan(): void; continue(): void;
  abandon(): void; discardSave(): void; refresh(): void; dismissSaveWarning(): void; whenIdle(): Promise<void>;
}
export function createStationSession(deps: { content: StationContent; storage: AsyncStorageLike | null; newSeed: () => string; now?: () => number }): StationSession;
// useStationSession.tsx
export function StationSessionProvider(p: { session: StationSession; children: ReactNode }): ReactElement;
export function useStationSession(): { session: StationSession; snapshot: StationSnapshot };
```

The session module registers the station strings (`registerStrings(stationEn, stationEs)`) on import.

- [ ] **Step 1:** Failing `slot.test.ts`:
  - `reads the slot once and serves it synchronously`
  - `writes land in order and one at a time` (hold, three `setItem`, release: `writes` equals the three values, `maxInFlight === 1`)
  - `a failed read makes every write and removal throw, and storage is untouched` (`writes` empty, `removes === 0`, `getItem` on the bridge throws the read error)
  - `a failed write calls writeFailed and keeps later writes going`
  - `null storage gives storage: null`
- [ ] **Step 2:** Failing `session.test.ts`: `a first open starts a campaign and saves it`; `re-opening resumes the exact plan, also with a write still pending`; `during a report a new session opens at the next shift`; `a corrupt save shows the corrupt view and is left in place until discardSave`; `an unreadable slot plays with a warning and never writes`; `two enabled orders within ORDER_GUARD_MS apply once, after it apply twice`; `a disabled order only announces its reason`; `one warning per failure streak, cleared by a good write`; `actions before open resolves do nothing`; `the older of two overlapping opens changes nothing`; `refresh after setLang('es') re-labels without changing view, selection or arrival`.
- [ ] **Step 3:** Run `npm test -w @kinfall/mobile -- station`. Expected: FAIL, modules not found.
- [ ] **Step 4:** Implement. The guard covers any enabled order, not only the same one, because the list redraws under the finger. A generation counter discards stale opens.
- [ ] **Step 5:** Tests and `npm run typecheck` pass. Commit `feat(mobile): station session over an ordered async save slot`.

### Task 4: Plan screen

**Files:**
- Create: `screens/station/PlanView.tsx`, `SlotGrid.tsx`, `OrderRail.tsx`, `CorruptView.tsx`, `StationScreen.tsx`, `planMetrics.ts`
- Test: `__tests__/station/PlanView.test.tsx`, `planMetrics.test.ts`

**Interfaces:**
- Consumes: Task 3; `fixtureState`, `softBreaks`; `Screen`, `Hud`, `Sheet`, `useSheetBackdropProps`, `useSettingsSheet`, `ConfirmPanel`, `SaveBanner`'s look, `lineHeight`, `textLines`, `consoleRows`.
- Produces: `StationScreen({ onExit }: { onExit: () => void })` (calls `session.open()` on mount; draws loading, corrupt or plan; report and end arrive in Tasks 6 and 7); `PlanView({ onExit, onBuild }: { onExit(): void; onBuild(slot: number): void })`. testIDs: `station-screen`, `station-slot-<n>`, `station-order-<index>`, `station-end-shift`, `station-details`, `station-games`, `station-abandon`, `station-abandon-confirm`, `station-discard`, `station-message`.

Layout (screen id `station`): HUD title "shift · tier" (`station.shift`, `station.tier`), extra button `station.detail.open`, Settings with **Games** (`hub.games`) and **Abandon campaign** (two steps with `ConfirmPanel`, as on the Kinfall map). Primary: four resource bars (2x2 portrait, one row of 4 landscape), the forecast in landscape, the 5x4 grid. Portrait info band: the forecast. Rail: pinned orders left, a two-line live message, End shift; below, scrolling: selected slot and its orders (build button on an empty slot), hint, event response, station orders, with each disabled order's reason as text. Details sheet: selected slot, mark legend (`station.detail.legend`), crew, forecast. A cell shows `softBreaks(name)` plus the web's marks (`×` offline, `!` damaged, `○` short of crew); its accessible name is `cell.label`. The primary region sits in a `ScrollView` that only moves when the insets leave too little height.

- [ ] **Step 1:** Failing `PlanView.test.tsx`: `shows 20 cells with their spoken labels and states` (locked ones `disabled`); `pressing a cell selects it and lists its orders`; `pressing an empty cell selects it and calls onBuild(slot)`; `an enabled order applies and is announced`; `a disabled order shows and announces its reason`; `Games calls onExit and keeps the save`; `abandon asks, ignores a yes before ARM_MS, then starts over`; `back clears the confirmation, then the selection, then calls onExit`; `a corrupt save offers discard in two steps`; `a failed write shows a dismissible warning`; `a language change on the plan keeps the selection`; `a language change on the corrupt view re-labels it`.
- [ ] **Step 2:** Failing `planMetrics.test.ts`: for every `consoleRows('station')` row plus 320x640 and the budget-edge windows (640x360 and 360x640 at 100% and 130%), es and en, all `FIXTURES`: `primaryNeed <= regions.primary.height`, cell width and height `>= 48`, each module name fits two lines at the minimum font scale 0.7, `railPinned <= regions.actions.height - 96`, forecast `<= 2` lines in the info band.
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4:** Implement, with sizes exported from `planMetrics.ts` and used by the views. If a proof fails, compact the layout; do not raise the budget.
- [ ] **Step 5:** Tests and typecheck pass. Commit `feat(mobile): station plan screen`.

### Task 5: Build sheet

**Files:**
- Create: `screens/station/BuildSheet.tsx`; Modify: `StationScreen.tsx`
- Test: `__tests__/station/BuildSheet.test.tsx`

**Interfaces:**
- Consumes: `snapshot.actions` filtered to `order.type === 'build'`; `STATION_CONTENT.modules` for cost, power and crew; strings `station.build.*`.
- Produces: `BuildSheet({ slot, onClose }: { slot: number | null; onClose(): void })`; `BUILD_ARM_MS = 400`; testIDs `station-build`, `station-build-<moduleId>`.

- [ ] **Step 1:** Failing tests: `lists every buildable module with cost, power and crew`; `a press within BUILD_ARM_MS of opening builds nothing`; `after it, builds once and closes`; `a module that cannot be paid stays listed, disabled to readers, with its reason, and announces it`; `back and Close leave the slot empty`; `an abandoned or ended campaign closes the sheet`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement over `Sheet` (sibling of the `Screen`, backdrop props spread).
- [ ] **Step 4:** Tests pass. Commit `feat(mobile): station build sheet`.

### Task 6: Shift report

**Files:**
- Create: `screens/station/ShiftView.tsx`, `shiftMetrics.ts`; Modify: `StationScreen.tsx`
- Test: `__tests__/station/ShiftView.test.tsx`, `shiftMetrics.test.ts`

**Interfaces:**
- Produces: `ShiftView()`; `TICK_MS = 350`; `CONTINUE_ARM_MS = 400`; testIDs `station-shift`, `station-tick-<n>`, `station-summary`, `station-continue`.

Primary: six ticks in two columns. Rail: Continue pinned, then the summary in a `ScrollView` (resource changes or `station.report.noChange`, event outcome or `noEvent`, offline line, lost line or `noCrewLost`, next forecast). Reduced motion (`useReducedMotion`) shows everything at once. One announcement of the whole summary when it is complete; nothing per tick.

- [ ] **Step 1:** Failing tests (fake timers): `ticks appear one every TICK_MS and the summary after the sixth`; `Continue during the animation shows the rest, pressed again moves to the next plan`; `a press within CONTINUE_ARM_MS of arriving does nothing`; `reduced motion shows all at once`; `the summary is announced once`; `back acts as Continue`; `a language change redraws without replaying or re-announcing`; `unmounting mid-animation leaves no timer` (`jest.getTimerCount() === 0`).
- [ ] **Step 2:** Failing `shiftMetrics.test.ts`: every `consoleRows('shift')` row plus the budget-edge windows, es and en, reports of `late`, `blackout` and `crewlost`: six ticks fit the primary region, Continue fits the rail.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement. If a proof fails, compact the tick (smaller type, offline count beside the tick number).
- [ ] **Step 5:** Tests pass. Commit `feat(mobile): station shift report`.

### Task 7: End screen and whole campaigns

**Files:**
- Create: `screens/station/StationEndView.tsx`; Modify: `StationScreen.tsx`
- Test: `__tests__/station/StationEndView.test.tsx`, `campaignPath.test.tsx`

**Interfaces:**
- Produces: `StationEndView({ onExit }: { onExit(): void })`; `END_ARM_MS = 500`; testIDs `station-end`, `station-end-score`, `station-new-run`, `station-end-games`.

Screen id `end`: HUD title is the result (focused on arrival), primary: score plate and cause; the four score lines in the Details sheet; rail: New run (`station.end.again`) and Games (`hub.games`).

- [ ] **Step 1:** Failing tests: `shows title, cause and score, and the terms add up to it`; `New run within END_ARM_MS does nothing, after it starts one campaign even when pressed twice`; `Games and back leave, and re-opening shows the same end`; `a hand-built won state shows the win`; `a language change re-labels the end screen`.
- [ ] **Step 2:** Failing `campaignPath.test.tsx`: from an empty storage, only pressing testIDs: End shift and Continue until the end screen (the do-nothing loss), then New run shows shift 1; a second case assigns crew, builds a module and survives a shift.
- [ ] **Step 3:** Run, implement, run. Expected: FAIL, then PASS.
- [ ] **Step 4:** Add `consoleRows('end')` proofs (es, en, won and each loss cause) to `__tests__/station/planMetrics.test.ts`. Commit `feat(mobile): station end screen`.

### Task 8: Open the station from the hub

**Files:**
- Modify: `App.tsx` (station session, `StationSessionProvider`, prop `station?: StationSession`), `src/navigation/AppNavigator.tsx` (route `Station`), `src/screens/HubScreen.tsx`, `hubMetrics.ts`, `__tests__/screens/HubScreen.test.tsx`, `runMetrics.test.ts`, `__tests__/navigation.test.tsx`
- Delete: `src/platform/games.ts`, `__tests__/platform/games.test.ts`
- Test: `__tests__/screens/Layout.test.tsx`

**Interfaces:**
- Consumes: `StationScreen`, `createStationSession`.
- Produces: `RootStackParamList.Station: undefined`; hub `onPlay('simulator')` navigates to `Station`, `'kinfall'` to `Title`.

- [ ] **Step 1:** Failing tests: `Play on the Station card opens the station and back returns to the hub`; `the hub focuses the last game played`; `Kinfall opens, saves and continues as before after visiting the station`; `both slots coexist`.
- [ ] **Step 2:** Delete the override and import `GAMES`, `findGame`, `initialFocus` from `@kinfall/core/games/registry`.
- [ ] **Step 3:** Run the hub proofs: two playable cards must fit `MIN_BUDGET.hub` (235 / 475). If they do not, shorten what a card takes (tagline lines, scale) without raising the budget.
- [ ] **Step 4:** Add to `Layout.test.tsx`: the plan, build sheet, report, end and corrupt screens in the console at 640x360 and 360x640 (100%, 130%) and in the fallback at 200%; the touchable sweep on each; reading order HUD, primary, rail; sheets return focus to their opener; a rotation keeps selection and report progress; a plan on 360x640 with insets 24/48 can scroll to slot 20.
- [ ] **Step 5:** `npm test`, `npm run typecheck` at the root. Commit `feat(mobile): the station is playable from the hub`.

### Task 9: Maestro flow, emulator pass and docs

**Files:**
- Create: `apps/mobile/.maestro/smoke-station.yaml`, `docs/superpowers/notes/2026-12-04-station-android-qa.md`
- Modify: `docs/station.md`, `apps/mobile/README.md` if it lists screens or flows, `docs/owner-steps.md`, `CHANGELOG.md` if present

- [ ] **Step 1:** Write the flow: hub, `game-simulator`, `hub-play`, `station-screen`, select a cell, one order, `station-end-shift`, `station-continue` twice (with `retryTapIfNoChange` where a guard applies), back to the hub, re-open and assert the shift number. Add a Jest test in `campaignPath.test.tsx` that plays the same taps.
- [ ] **Step 2:** Emulator pass if a debug build can be made and an own emulator started: play a campaign to a loss, in es and en, portrait and landscape, at font scale 1.0 and 1.3, light and dark; kill the app during a report and reopen; turn TalkBack on if the image has it. Save screenshots to the scratchpad. Fix what is found, each fix with its test.
- [ ] **Step 3:** Docs: replace the "no Android screens" text and the hand-off section in `docs/station.md` with the Android screens, differences from the web (Games and Abandon live in Settings; back never asks to abandon) and TalkBack notes. The QA note lists what ran and what did not (Maestro is not installed; no physical device unless the owner ran one).
- [ ] **Step 4:** Full verification: root `npm test`, `npm run typecheck`, web build, `npm run size`, full Playwright. Expected: PASS. Commit `docs: Android station screens and QA note`.
