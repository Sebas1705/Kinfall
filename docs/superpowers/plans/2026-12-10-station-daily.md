# Station Daily Challenge (S4b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A daily station challenge on web and Android, with a share code and a text result card.

**Architecture:** The core owns the date-to-seed rule, the code, the card text, the daily slot and the attempt count; both apps reuse the campaign's controller and screens for the daily, adding one panel and a different set of end actions.

**Tech Stack:** TypeScript, Vitest, Vite + DOM, Playwright, Expo / React Native, Jest.

**Spec:** `docs/superpowers/specs/2026-12-10-station-daily-design.md`

## Global Constraints

- Code `KF-S1-YYYYMMDD`; accepted dates run from 2026-12-01 to today (UTC).
- The simulation never reads a clock; apps pass the time in. Deterministic, integer only; no DOM or Node globals in core.
- Only daily station goldens move; Kinfall goldens stay byte-identical. The campaign save format and key do not change.
- The `steady` bot wins at least 90% of 500 daily dates.
- Daily slot `kinfall.station.daily.v1`; attempts under `kinfall.station.daily.attempts.v1`.
- English and Spanish for every string. No new dependencies.
- Initial-load budget (38,440) not raised; `STATION_BUDGET` only by the measured amount with a note; layout budgets not raised.
- Conventional commits, no trailers. No push, PR, tag or release without asking.

## Review Focus

- The UTC day changes while the panel or a run is open: **Play today** uses the date at the press; a running attempt keeps its own date.
- A damaged or blocked daily slot or attempt counter: the campaign is untouched, the daily stays playable, a warning says it is not saved, and the attempt number is at least 1.
- A pasted code with lowercase, spaces or surrounding text from the card (`Code: KF-S1-20261210`): case and outer spaces accepted, anything else refused as "not a code".
- Double press on **Play today**, **Try again** or **Share**: one attempt counted, one share sheet.
- Leaving the daily mid-report and opening the campaign: no daily state, warning or announcement leaks into it, and the reverse.

---

### Task 1: The date decides the day's events

**Files:** Modify `packages/core/src/station/state.ts` (`buildDeck`); Test `packages/core/tests/station/state.test.ts`, `bot.test.ts`; regenerate `tests/golden/station.golden.json`.

**Interfaces:** Produces: `buildDeck` returns the daily scenario's fixed list shuffled by `` `${seed}|deck` ``.

- [ ] Failing tests: `the daily deck is the same 12 events shuffled by the seed` (same seed equal; sorted equal to the scenario deck; 20 seeds give at least 15 different orders); `steady survives the daily on at least 90% of 500 dates` (seeds `dailySeed`-shaped `daily-2026-12-01` onward).
- [ ] Run `npx vitest run packages/core/tests/station`: the first fails.
- [ ] Implement with the campaign branch's Fisher-Yates (one shared helper). The campaign deck must not change.
- [ ] `npm run golden:station`; only daily entries differ. `npm test` passes. If survival is below 90%, stop and ask the owner.
- [ ] Commit `feat(core): the daily station's event order comes from the date`.

### Task 2: Day, code, slot and attempts

**Files:** Create `packages/core/src/station/daily.ts`, `packages/core/src/platform/stationDaily.ts`; Modify `platform/stationStorage.ts` (optional key); Test `tests/station/daily.test.ts`, `tests/platform/stationDaily.test.ts`.

**Interfaces:** Produces:

```ts
// station/daily.ts
export const STATION_RULES = 1;
export const FIRST_DAILY = '2026-12-01';
export function utcDate(epochMs: number): string;            // 'YYYY-MM-DD'
export function dailySeed(date: string): string;             // 'daily-YYYY-MM-DD'
export function seedDate(seed: string): string | null;
export function shareCode(date: string): string;             // 'KF-S1-YYYYMMDD'
export type CodeError = 'format' | 'date' | 'early' | 'future' | 'version';
export function parseShareCode(text: string, today: string): { ok: true; date: string } | { ok: false; error: CodeError };

// platform/stationDaily.ts
export const STATION_DAILY_KEY = 'kinfall.station.daily.v1';
export const STATION_ATTEMPTS_KEY = 'kinfall.station.daily.attempts.v1';
export interface DailyBook {
  saved(): { date: string; ended: boolean } | null;  // null when the slot is empty, unreadable or not a daily
  attempts(date: string): number;
  recordStart(date: string): number;                 // never throws; returns the new number
}
export function createDailyBook(storage: StorageLike | null, content: StationContent): DailyBook;
// createStationStorage(storage, content, key = STATION_STORAGE_KEY)
```

- [ ] Failing tests: UTC boundaries (23:59:59.999 and 00:00); round trip; each `CodeError` with an example (`20260230` is `date`, `20261130` is `early`, `S2` is `version`); lowercase and outer spaces accepted; counter per date; garbage in the counter key counts from 1; blocked storage does not throw.
- [ ] Implement; run; commit `feat(core): daily station date, share code and attempts`.

### Task 3: Controller and view-models

**Files:** Modify `packages/core/src/models/stationController.ts`, `models/station.ts`, `platform/strings.station.ts`; Create `models/stationDaily.ts`; Test `tests/models/stationController.test.ts`, `stationDaily.test.ts`.

**Interfaces:**
- Consumes: Task 2.
- Produces: `StationControllerDeps` gains `daily?: { date: string; book: DailyBook }`. With it: the storage key is the daily one; `start()` resumes the slot only if it holds `date`, otherwise starts an attempt for it; `newCampaign()` is "try again"; every new attempt calls `recordStart` once. `StationModel` and `StationEndModel` gain `daily?: { date: string; heading: string }`; `StationEndModel.card?: string`.
- `buildDailyPanel(book: DailyBook, today: string): { title: string; today: string; resume: { date: string; label: string } | null; last: { date: string; label: string } | null; needsConfirm: boolean }`
- `codeErrorText(error: CodeError): string`; `resultCard(end, date, attempt): string`.

- [ ] Failing tests: the controller cases above; the campaign slot is byte-identical after a whole daily; the card equals the spec's five lines in `en` and `es`; panel states: nothing saved, unfinished today, unfinished older day, finished.
- [ ] Implement; the campaign path of the controller must behave as before (existing tests untouched). `npm test`; commit `feat(core): daily station controller, panel and result card`.

### Task 4: Web

**Files:** Create `apps/web/src/view/station/dailyPanel.ts`; Modify `stationPage.ts`, `stationScreen.ts`, `station.css`, `view/screens/end.ts` (only if the end rail needs extra buttons), `apps/web/scripts/check-size.mjs`; Test `apps/web/tests/view/`, `apps/web/tests/e2e/station-daily.spec.ts`.

**Interfaces:** Consumes Task 3. Panel renders inside the `station` screen (no new `ScreenId`). `data-action`: `daily-open`, `daily-play`, `daily-continue`, `daily-last`, `daily-code`, `daily-back`, `card-share`, `card-copy`, `daily-retry`.

- [ ] Failing e2e (clock fixed with `page.clock`): open, play, finish a stored near-end save, see the card; a pasted code opens that date; a future code is refused and announced; the campaign is intact afterwards; `es` and `en`; axe on the panel and end; fit at the console sizes of `station-fit.spec.ts` including 150% text.
- [ ] Implement. Share uses `navigator.share` when present; Copy uses `navigator.clipboard.writeText`, announces the result, and the card text stays selectable. Initial load must not grow.
- [ ] `npm run build && npm run size && npm run test:e2e`; commit `feat(web): station daily challenge`.

### Task 5: Android

**Files:** Create `apps/mobile/src/screens/station/DailyPanel.tsx`; Modify `station/session.ts`, `station/slot.ts`, `screens/station/StationScreen.tsx`, `PlanView.tsx`, `StationEndView.tsx`; Test `apps/mobile/__tests__/station/`.

**Interfaces:** Consumes Task 3. `StationSession` gains `openDaily(date: string): Promise<void>` and `openCampaign(): Promise<void>`, both waiting for the previous slot's writes.

- [ ] Failing Jest tests: panel states; code errors announced; switching modes leaks no snapshot or warning; Android back goes panel → campaign → hub; Share calls `Share.share` with the card once; panel and end fit proofs at the repo's sizes and font scales.
- [ ] Implement; `npm run test:mobile && npm run typecheck`; commit `feat(mobile): station daily challenge`.

### Task 6: Docs and full verification

**Files:** `docs/station.md`, create `docs/superpowers/notes/2026-12-10-station-daily-qa.md`, `docs/owner-steps.md`.

- [ ] Document the daily, the code and the slots; remove them from "Not offered yet". The QA note lists what was not run (phone, TalkBack speech, Maestro).
- [ ] `npm run typecheck`, `npm test`, `npm run test:mobile`, `npm run build`, `npm run size`, `npm run test:e2e`; look at the panel and card in the browser in Spanish at 100% and 150%.
- [ ] Commit `docs: station daily challenge`.
