# Station simulator, phase S1: core simulation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the deterministic, UI-free core of the station management game in `packages/core/src/station/`: state, content, orders, shift resolution, events, scoring, a bot, replays and golden runs.

**Architecture:** A pure TypeScript module beside `sim/` with its own state type (`StationState`), plain-data content validated like Kinfall's, and pure functions that return new states (`clone` from `sim/clone.ts`, `createRng`/`hashString` from `sim/rng.ts`, `canonicalize`/`fnv1a64` from `sim/codec.ts`, guards from `sim/guards.ts`). All randomness is derived statelessly from `(seed, label, shift)`, so player choices never shift later rolls. No UI, no registry change, no version bump in this phase.

**Tech Stack:** TypeScript, Vitest, existing `packages/core` scripts (`run-ts.mjs`).

**Spec:** `docs/superpowers/specs/2026-11-29-station-simulator-design.md` (sections 5, 6 and 11 are binding; section 11 overrides earlier wording).

## Global Constraints

- Platform-neutral: no DOM, React Native, `console`, timers or `structuredClone` in `packages/core/src` (`tests/platform-neutral.test.ts` scans all of `src`).
- Deterministic: integers only, seeded PRNG only (`createRng`), no `Math.random`, no clock, no `Date`, no locale-dependent calls, only the Math members allowed by `tests/sim/determinism-guard.test.ts` (`floor min max abs trunc sign imul clz32`); no `toFixed`/`localeCompare`.
- Kinfall goldens (`tests/golden/battle|run|art.golden.json`) stay byte-identical; do not edit existing `sim/`, `content/`, `art/` files except the one-line `SCANNED_DIRS` addition in Task 1.
- Fixed numbers: 4 Orders per shift; 6 ticks per shift; event applies at tick 3; grid 5 columns x 4 rows = 20 slots (index `row*5+col`); Tier 1/2/3 unlock 8/14/20 slots (the first N indexes); max crew 6/7/8 for Tier 1/2/3; campaign 30 shifts, daily scenario 12 shifts; four resources `power`, `air`, `supplies`, `credits` (integers, never negative); modules have levels 1–3; ids in the registry stay `simulator`.
- Win (campaign): survive shift 30 with Tier 3. Loss: no crew alive, or `air` is 0 at the end of two consecutive shifts.
- Randomness is stateless: deck order uses `createRng(`${seed}|deck`)`; the outcome roll for shift `n` uses `createRng(`${seed}|outcome|${n}`)`; nothing stores RNG state.
- The daily scenario ignores unlocks; a campaign stores its unlock set in the state.
- Orders: every order costs 1 Order except `hull` (1 Order + Credits) and `recruit` (1 Order + Credits); invalid orders are rejected without changing state.
- Content strings are not part of S1 (module/event ids only; UI strings come in S2).
- Code and docs in English; commits as the configured git user, no trailers, never `--no-verify`; no push.

## Review Focus

- Out-of-range or locked slot, occupied slot on build, empty slot on upgrade, unknown module id, crew id that does not exist: the order is rejected, state unchanged, no throw (Task 3).
- Spending more than owned (Credits, Orders): rejected; resources clamp at 0 and never go negative during ticks (Tasks 3, 4).
- Zero crew, zero modules, all modules unpowered: resolution still terminates and the loss rules fire (Task 4/5).
- Garbage or tampered save text (wrong version, unknown keys, bad checksum, float or negative resources, 21 slots): `deserializeStation` returns `{ ok: false }` and never throws (Task 2).
- Different player choices with the same seed do not change the event deck order or the outcome rolls of later shifts (Task 5).
- The daily scenario is identical for two campaigns with different unlock sets (Task 6).
- A bot that does nothing but end shifts terminates (loses) rather than loops (Task 7).

---

### Task 1: Types, content data and validators

**Files:**
- Create: `packages/core/src/station/types.ts`, `packages/core/src/station/content.ts`, `packages/core/src/station/validate.ts`
- Modify: `packages/core/tests/sim/determinism-guard.test.ts` (add `'packages/core/src/station'` to `SCANNED_DIRS`)
- Test: `packages/core/tests/station/content.test.ts`

**Interfaces:**
- Produces (in `types.ts`):
  - `type ResourceId = 'power' | 'air' | 'supplies' | 'credits'`; `type Resources = Record<ResourceId, number>`
  - `type ModuleId` = string union of the 10 ids: `reactor`, `solar`, `lifeSupport`, `greenhouse`, `cargo`, `workshop`, `habitat`, `lab`, `docking`, `shield`
  - `type CrewRole = 'engineer' | 'botanist' | 'medic' | 'pilot'`
  - `interface ModuleDef { id: ModuleId; powerUse: number[]; output: Partial<Resources>[]; crewNeeded: number; modes?: string[]; priority: number; buildCost: number; upgradeCost: number[]; minTier: 1 | 2 | 3 }` (arrays are indexed by level-1, length 3; `output` is per tick at full crew; `priority` lower = loses power last; `powerUse` negative means it produces power)
  - `interface EventDef { id: string; category: 'hazard' | 'trade' | 'crew' | 'fault' | 'distress'; severity: 1 | 2 | 3; responses: { id: string; costCredits: number }[]; minTier: 1 | 2 | 3 }` (2–3 responses; the outcome function lives in Task 5, keyed by event and response id)
  - `interface ScenarioDef { id: string; shifts: number; startResources: Resources; startModules: { slot: number; moduleId: ModuleId; level: number }[]; startCrew: { role: CrewRole }[]; deck: string[] | null }` (`deck: null` = seeded shuffle)
  - `interface StationContent { modules: Record<ModuleId, ModuleDef>; events: Record<string, EventDef>; scenarios: { campaign: ScenarioDef; daily: ScenarioDef }; tierSlots: [8, 14, 20]; tierCrew: [6, 7, 8]; hullCost: [number, number] }` and `export const STATION_CONTENT: StationContent`
- Produces (in `validate.ts`): `validateStationContent(c: StationContent): string[]` (empty = valid, same convention as `content/validate.ts`).

- [ ] **Step 1: Write the failing tests** in `tests/station/content.test.ts`: `validateStationContent(STATION_CONTENT)` equals `[]`; `Object.keys(modules).length === 10`; every module has 3-length `powerUse`, `output`, `upgradeCost`; `tierSlots` equals `[8, 14, 20]`, `tierCrew` equals `[6, 7, 8]`; `scenarios.daily.shifts === 12`, `scenarios.campaign.shifts === 30`; every event has 2–3 responses and at least 8 events exist covering all five categories; a mutated copy with an unknown module id in `startModules`, a start slot `>= 8`, a duplicate slot, or a negative resource each yields a non-empty error list naming the problem; the daily scenario's `deck` is a non-null list of 12 event ids that all exist and are legal at Tier 1.
- [ ] **Step 2: Run** `npx vitest run tests/station/content.test.ts` from `packages/core`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the types, the data (numbers are yours: choose values so a Tier 1 start with 3 crew and 5 modules survives a quiet shift with some surplus), and the validator in the three files. Reuse the `Obj/list/num` helper style of `content/validate.ts` but do not import its private helpers. Add the `SCANNED_DIRS` entry.
- [ ] **Step 4: Run** `npx vitest run tests/station tests/sim/determinism-guard.test.ts tests/platform-neutral.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station content and validators`.

---

### Task 2: State, creation and codec

**Files:**
- Create: `packages/core/src/station/state.ts`, `packages/core/src/station/codec.ts`
- Test: `packages/core/tests/station/state.test.ts`, `packages/core/tests/station/codec.test.ts`

**Interfaces:**
- Consumes: Task 1 types and `STATION_CONTENT`; `createRng`, `hashString` (`../sim/rng`), `canonicalize`, `fnv1a64` (`../sim/codec`), `clone` (`../sim/clone`), `isRecord`, `isInt`, `unknownKey`, `hasOwn` (`../sim/guards`).
- Produces (in `state.ts`):
  - `interface ModuleInst { moduleId: ModuleId; level: 1 | 2 | 3; health: number; mode: string | null }` (`health` 0–100, 0 = offline)
  - `interface CrewMember { id: string; role: CrewRole; morale: number; slot: number | null }` (`morale` 0–100; ids `c1`, `c2`, …)
  - `interface StationState { version: 1; seed: string; mode: 'campaign' | 'daily'; unlocks: string[]; shift: number; phase: 'plan' | 'report' | 'ended'; resources: Resources; tier: 1 | 2 | 3; slots: (ModuleInst | null)[]; crew: CrewMember[]; orders: number; deck: string[]; pendingResponse: string | null; chosenResponse: string | null; noAirShifts: number; report: ShiftReport | null; result: 'won' | 'lost' | null; nextCrewId: number }` (`deck` is the full ordered event ids for the scenario length; `ShiftReport` is declared in this file, see Task 4: `{ shift: number; ticks: TickEntry[]; eventId: string | null; responseId: string | null; lostCrew: string[]; delta: Resources }`, `TickEntry = { tick: number; resources: Resources; offline: ModuleId[] }`)
  - `createStation(seed: string, mode: 'campaign' | 'daily', content: StationContent, unlocks?: string[]): StationState` — shift 1, phase `plan`, orders 4, tier 1, slots from the scenario (20 entries, `null` where empty), crew `c1..` from `startCrew` with morale 70, deck from the scenario (`null` -> seeded shuffle of the events legal at the tier-1 pool plus unlocked ones, length = scenario shifts; daily ignores `unlocks` and stores `[]`).
  - `slotUnlocked(state: StationState, slot: number, content: StationContent): boolean`.
- Produces (in `codec.ts`): `hashStation(s: StationState): string`; `serializeStation(s): string` (canonical JSON `{version:1, checksum, state}`); `type DeserializeStationResult = { ok: true; state: StationState } | { ok: false; error: string }`; `deserializeStation(text: string, content: StationContent): DeserializeStationResult`; `validateStation(s: unknown, content: StationContent): string | null`.

- [ ] **Step 1: Write the failing tests.** `state.test.ts`: `createStation('s1','campaign',C)` has 20 slots, orders 4, shift 1, phase `plan`, tier 1, deck length 30; the same seed twice gives deep-equal states; two different seeds give different decks; daily deck equals the scenario's fixed deck and has length 12 regardless of `unlocks`; campaign with `unlocks: ['x']` and with `[]` both validate. `codec.test.ts`: round trip `deserializeStation(serializeStation(s), C)` is `ok` and deep-equals `s`; `hashStation` is 16 hex chars and changes when `resources.power` changes by 1; each of these returns `{ ok: false }` without throwing: non-JSON text, `version: 2`, an unknown top-level key, a wrong checksum, `resources.credits = -1`, `resources.air = 1.5`, 21 slots, an unknown `moduleId`, a crew `slot` pointing at an empty slot, `orders = 5`, a `deck` with an unknown event id, `phase: 'ended'` with `result: null`.
- [ ] **Step 2: Run** `npx vitest run tests/station/state.test.ts tests/station/codec.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files. `validateStation` returns the first problem message or null; `deserializeStation` also verifies the checksum equals `hashStation(state)`. The seeded deck shuffle uses Fisher–Yates over the sorted legal event ids with `createRng(`${seed}|deck`).nextInt`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station state and save codec`.

---

### Task 3: Orders (plan phase)

**Files:**
- Create: `packages/core/src/station/orders.ts`
- Test: `packages/core/tests/station/orders.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `type Order = { type: 'build'; slot: number; moduleId: ModuleId } | { type: 'upgrade'; slot: number } | { type: 'repair'; slot: number } | { type: 'assign'; crewId: string; slot: number | null } | { type: 'mode'; slot: number; mode: string } | { type: 'hull' } | { type: 'recruit'; role: CrewRole } | { type: 'respond'; responseId: string }`
  - `interface OrderResult { state: StationState; ok: boolean; error?: string }`
  - `applyOrder(state: StationState, order: Order, content: StationContent): OrderResult` — pure; on failure returns the same state object content (a clone is fine) with `ok: false` and a short `error`.
  - `crewCapacity(state, content): number` and `moduleCrew(state, slot): number` (crew assigned to a slot).

Rules to pin in tests: only in phase `plan` and with `orders > 0`; `build` needs an unlocked, empty slot, the module's `minTier <= tier`, and the module id unlocked (all ten are available in the daily scenario and in a campaign with an empty unlock set only modules whose `minTier` is 1; a module listed as locked is any `minTier > tier`), cost `buildCost` Credits, new module at level 1, health 100; `upgrade` costs `upgradeCost[level-1]` Credits, max level 3; `repair` costs 2 Supplies and restores health to 100 (rejected if already 100); `assign` moves a crew member to an occupied-by-module slot or `null`, a slot holds at most `crewNeeded + 1` crew; `mode` only for a module whose def lists that mode; `hull` raises the tier (max 3) and costs `hullCost[tier-1]` Credits and requires at least 2 modules at level 2+ for Tier 2 and 3 for Tier 3 and at least `3 + tier` crew alive; `recruit` needs a built `docking` module with health > 0 and room under `crewCapacity`, costs 30 Credits, adds the role at morale 60; `respond` needs `pendingResponse` to name the event whose response list contains `responseId`, costs that response's `costCredits`, and sets `report`-visible choice (stored on the state field `chosenResponse`, add it to `StationState` as `string | null`, reset each shift). Every accepted order decrements `orders` by 1.

- [ ] **Step 1: Write the failing tests** named after each rule above, with exact numbers from `STATION_CONTENT` read in the test (do not hard-code content numbers except those pinned in Global Constraints): accepted build lowers Credits by `buildCost` and Orders from 4 to 3; the review-focus rejections (slot -1, slot 20, slot 12 at Tier 1, occupied slot, empty-slot upgrade, unknown crew id, 5th order, insufficient Credits, phase `report`) each leave `hashStation` unchanged and return `ok: false`.
- [ ] **Step 2: Run** `npx vitest run tests/station/orders.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `applyOrder` as a table of small validators plus effects over a `clone`d state. 
- [ ] **Step 4: Run** `npx vitest run tests/station`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station orders`.

---

### Task 4: Shift resolution (six ticks)

**Files:**
- Create: `packages/core/src/station/resolve.ts`
- Test: `packages/core/tests/station/resolve.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3 (`ShiftReport`/`TickEntry` from `state.ts`).
- Produces: `resolveShift(state: StationState, content: StationContent, hooks?: { eventAtTick3?: (s: StationState) => StationState }): StationState` — requires phase `plan`; runs 6 ticks; returns a new state in phase `report` with `report` filled; does not apply win/loss (Task 6). `hooks.eventAtTick3` is how Task 5 plugs the event in; with no hook, no event happens.

Per-tick rules (all integer): (1) compute power: producers (`powerUse` negative) add, consumers subtract; if total demand exceeds production plus stored `power`, modules are switched off in order of descending `priority` number (least important first) until demand fits; offline modules produce nothing that tick and are listed in `TickEntry.offline`; (2) each online module adds its `output[level-1]` scaled by crew: `floor(output * min(assigned, crewNeeded) / crewNeeded)` (a module with `crewNeeded` 0 is always full); modules with `health` 0 are offline; (3) crew consume 1 `air` and a shared 1 `supplies` per 2 crew (rounded up) per tick; unmet air lowers crew morale by 5 per tick, unmet supplies by 3; (4) resources clamp to `[0, cap]` with cap 999; (5) at tick 3 the `eventAtTick3` hook runs. After tick 6: each online module loses 0–0 health (no wear in S1 except event damage), crew with morale 0 are lost (listed in `lostCrew`, removed, their module assignment cleared), `noAirShifts` increments if `air === 0` else resets to 0, `orders` set to 0 until `advance` resets it, `delta` = resources after minus before.

- [ ] **Step 1: Write the failing tests:** (a) quiet shift on the campaign start: `report.ticks.length === 6`, resources non-negative, `phase === 'report'`; (b) two identical calls give identical `hashStation`; (c) a station with a reactor removed and 0 starting `power` goes to power 0 and lists offline modules in `ticks[0].offline`, with the highest `priority` number switched off first (assert order using two modules of known priorities); (d) crew with no air for enough ticks drop to morale 0 and appear in `lostCrew` and are removed; (e) zero crew and zero modules still resolves (6 ticks, no throw); (f) an unassigned module with `crewNeeded` 2 produces `floor(output*0/2) = 0`, with one of two crew it produces half rounded down; (g) the `eventAtTick3` hook is called exactly once, with the tick-3 state, and its changes appear from tick 3 on; (h) resolving in phase `report` or `ended` throws no error and returns the state unchanged.
- [ ] **Step 2: Run** `npx vitest run tests/station/resolve.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `resolveShift`; keep the per-tick logic in small named helpers (`powerPhase`, `productionPhase`, `crewPhase`) in the same file.
- [ ] **Step 4: Run** `npx vitest run tests/station`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station shift resolution`.

---

### Task 5: Events, forecast and responses

**Files:**
- Create: `packages/core/src/station/events.ts`
- Test: `packages/core/tests/station/events.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - `interface Forecast { eventId: string; category: EventDef['category']; severity: 1 | 2 | 3 }`
  - `forecast(state: StationState, content: StationContent): Forecast | null` — the event of the **current** shift (`deck[shift-1]`) announced during planning; `null` after the deck ends. (Rule: the event of shift `n` is visible during the plan phase of shift `n`, i.e. one resolution before it lands at tick 3 of that same shift. Responses are chosen in that plan phase via `respond` orders; the forecast shows category and severity only, never the outcome.)
  - `eventAtTick3(content: StationContent): (s: StationState) => StationState` — the hook for `resolveShift`: applies the event of the shift with outcome rolls from `createRng(`${seed}|outcome|${shift}`)`, taking `chosenResponse` into account (no response = the event's default outcome).
  - `outcomeFor(eventId: string, responseId: string | null, roll: number, state: StationState): EventEffect` and `type EventEffect` = a list of `{ resource?: ResourceId; amount?: number; moduleSlot?: number; healthDelta?: number; crewDelta?: number; moraleDelta?: number }`, applied by `eventAtTick3`.
  - `beginShift(state)`: sets `pendingResponse` to the shift's event id (called by Task 6's `advance`).

Pin: at least these events exist in `STATION_CONTENT` with these outcome behaviors: `meteorShower` (hazard; damages 1–3 random occupied slots, severity-scaled; a `shield` module of level L reduces the damage by `L*10` health; response `brace` costs 0 Credits and halves damage, `ignore` is the default); `solarFlare` (hazard; power surge: modules with `health` below 50 go offline for the shift); `supplyDrop` (trade; +Supplies); `visitors` (trade; response `trade` converts Supplies to Credits at 1:2 up to 10); `illness` (crew; a roll below 40 costs one crew member unless a `medic` is alive); `reactorFault` (fault; reactor health -40 unless `repair` was done this shift); `distressCall` (distress; response `answer` costs 10 Credits, on roll >= 50 adds a crew member and +20 Credits, otherwise -20 `air`); plus one more event of the author's choice.

- [ ] **Step 1: Write the failing tests:** `forecast` returns the deck's event for shift 1 and `null` at shift 31; `forecast` output has only `eventId`, `category`, `severity`; applying the hook with `meteorShower` and the `brace` response yields strictly less total health loss than with no response for the same seed; **determinism isolation:** two stations with the same seed where the player in one spends all Orders on builds and in the other does nothing have identical `deck` and identical roll values for every shift (assert through `outcomeFor` inputs, e.g. a helper `rollFor(seed, shift): number` exported from `events.ts` equals `createRng(...).nextInt(100)`); `illness` with a living medic never removes crew; `distressCall` with insufficient Credits cannot be answered (`respond` rejected in Task 3 terms).
- [ ] **Step 2: Run** `npx vitest run tests/station/events.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `events.ts`; export `rollFor(seed: string, shift: number): number` (0–99). Effects are data-driven from a map keyed by event id inside the file.
- [ ] **Step 4: Run** `npx vitest run tests/station`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station events and forecast`.

---

### Task 6: Phase flow, win and loss, score

**Files:**
- Create: `packages/core/src/station/game.ts`, `packages/core/src/station/score.ts`
- Test: `packages/core/tests/station/game.test.ts`, `packages/core/tests/station/score.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces (`game.ts`):
  - `endPlan(state, content): StationState` = `resolveShift(state, content, { eventAtTick3: eventAtTick3(content) })`, then applies win/loss checks (below) and sets `phase: 'ended'` + `result` when decided, else leaves `report`.
  - `advance(state, content): StationState` — from `report`: shift + 1, phase `plan`, `orders: 4`, `chosenResponse: null`, `report` kept until next resolve, then `beginShift`; from `ended` or `plan` returns the state unchanged.
  - `isEnded(state): boolean`.
- Produces (`score.ts`): `stationScore(state, content): number` = `shifts survived * 100 + crew alive * 50 + tier * 200 + floor(credits / 10)` where shifts survived is `shift` when ended in loss at that shift's resolution minus 1, else `shift`.

Win/loss: after resolving shift `n`: loss if `crew.length === 0` or `noAirShifts >= 2`; else win if `mode === 'campaign'` and `n === 30` and `tier === 3`; for `daily`, finishing shift 12 alive is `won` regardless of tier (score carries the tier); campaign at shift 30 with tier < 3 is `lost` (the station did not grow enough).

- [ ] **Step 1: Write the failing tests:** a scripted campaign that only calls `endPlan`/`advance` 30 times ends with `result: 'lost'` within 30 shifts and never throws (do-nothing terminates); `advance` from `plan` is a no-op; orders reset to 4 at each new plan; a hand-built state with `noAirShifts` 1 and air 0 after resolution becomes `lost`; a hand-built tier-3 state at shift 30 with crew and air becomes `won`; daily ends `won` after shift 12 when crew alive; `stationScore` matches the formula for a hand-built state; score is monotonic: more crew alive never lowers it.
- [ ] **Step 2: Run** `npx vitest run tests/station/game.test.ts tests/station/score.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** `npx vitest run tests/station`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(core): station game flow and score`.

---

### Task 7: Bot, replay, goldens and balance probe

**Files:**
- Create: `packages/core/src/station/bot.ts`, `packages/core/scripts/update-station-golden.ts`, `packages/core/scripts/run-station-bots.ts`, `packages/core/tests/golden/station.golden.json` (generated)
- Modify: `packages/core/package.json` (scripts `golden:station`, `bots:station`)
- Test: `packages/core/tests/station/bot.test.ts`, `packages/core/tests/station/golden.test.ts`

**Interfaces:**
- Consumes: Tasks 1–6.
- Produces (`bot.ts`):
  - `type StationAction = { type: 'order'; order: Order } | { type: 'endPlan' } | { type: 'continue' }`
  - `type BotPolicy = 'idle' | 'random' | 'steady'`
  - `simulateStation(seed: string, mode: 'campaign' | 'daily', content: StationContent, policy: BotPolicy, unlocks?: string[]): { state: StationState; actions: StationAction[] }` — plays until ended; `idle` only ends shifts; `random` picks valid orders with `createRng(`${seed}|bot`)`; `steady` is a simple heuristic (keep power and air positive, build/upgrade for credits, answer cheap responses, buy hull when allowed).
  - `replayStation(seed: string, mode: 'campaign' | 'daily', actions: StationAction[], content: StationContent, unlocks?: string[]): { state: StationState; rejected: number }` — a rejected order counts and is skipped.
  - `stationTags(state: StationState, actions: StationAction[]): string[]` (`result:won|lost`, `tier:N`, `mode:campaign|daily`).

- [ ] **Step 1: Write the failing tests:** `simulateStation` for each policy on 20 seeds always returns an `ended` state in at most 40 shifts; `replayStation(seed, mode, actions, …)` of a simulated run yields `rejected === 0` and the same `hashStation`; `steady` reaches a strictly higher mean `stationScore` than `random`, and `random` higher than or equal to `idle`, over 50 seeds (mean assertion, not per-seed); `idle` never wins the campaign; the same seed with `unlocks: []` and `unlocks: ['x']` gives a different campaign start only through the stored `unlocks` field and an identical daily run.
- [ ] **Step 2: Write `golden.test.ts`:** reads `tests/golden/station.golden.json` (entries `{ seed, mode, policy, actions, finalHash, result, score, tags }`, at least 6 entries, distinct hashes, at least one `won` and one `lost`, at least one daily) and replays each to the recorded hash, result, score and tags with `rejected === 0` (same shape as `tests/sim/run/golden.test.ts`).
- [ ] **Step 3: Run** `npx vitest run tests/station/bot.test.ts tests/station/golden.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** `bot.ts`; write `scripts/update-station-golden.ts` modelled on `scripts/update-run-golden.ts` (seeds `golden-0 … golden-199`, both modes, policies `steady` and `random`, choose entries to cover won/lost/daily/tiers, fail loudly if a required category is missing), run `npm run golden:station` once and review the file; write `scripts/run-station-bots.ts` printing, per policy and mode over 500 seeds, the win rate, mean score and mean shifts (informational; balance targets are phase S4).
- [ ] **Step 5: Run the full gate** from the repo root: `npx vitest run`, `npm run typecheck`, `npm run build`, `npm run size`. Expected: PASS, Kinfall golden files unchanged (`git diff --stat tests/golden` shows only `station.golden.json` added), web size unchanged.
- [ ] **Step 6: Commit** `feat(core): station bot, replays and golden runs`.
