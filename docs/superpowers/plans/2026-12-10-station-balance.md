# Station Balance (S4a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the station campaign winnable by a competent player, with hull expansions paid in credits and supplies.

**Architecture:** All changes are in `packages/core/src/station` plus its view-model and strings; web and Android already draw the hull order from the shared view-model, so they need no screen code. The `steady` bot is the balance judge: first it learns to plan for both costs, then the numbers are tuned against it.

**Tech Stack:** TypeScript, Vitest, npm workspaces.

**Spec:** `docs/superpowers/specs/2026-12-10-station-balance-design.md`

## Global Constraints

- `steady` wins 30–50% of 500 campaign seeds (`bot-0` .. `bot-499`); `random` wins at most 1%; `steady` survives the daily scenario in at least 90%.
- Deterministic and integer-only; core has no DOM or Node globals. Kinfall goldens stay byte-identical.
- No new orders, modules, events or resources. The bot uses only public orders (`applyOrder`).
- The save format and codec version do not change.
- UI strings in English and Spanish; repository content in English.
- Layout budgets and the initial-load budget (38,440) are not raised. `STATION_BUDGET` may be raised only by the measured amount, with a comment in `apps/web/scripts/check-size.mjs`.
- Levers, in order: hull costs; Docking Bay and Lab credit output; event response and recruit costs. Anything else goes back to the owner.
- Conventional commits, configured identity, no trailers. No push, PR, tag or release without asking.

## Review Focus

- Enough credits but not enough supplies (and the reverse): the order is refused, nothing is spent, the reason names the missing one; with both missing it names credits.
- Exactly the required amounts: accepted, both reach 0.
- A campaign saved before this change: loads and shows the new costs.
- A cost above the resource cap (999) can never be paid: content validation rejects it.
- The longer Spanish label at 150% text: the station screens still fit (existing e2e and Jest fit tests).

---

### Task 1: Hull costs credits and supplies

**Files:**
- Modify: `packages/core/src/station/types.ts`, `content.ts`, `validate.ts`, `orders.ts`, `bot.ts` (compile only)
- Modify: `packages/core/src/models/station.ts`, `packages/core/src/platform/strings.station.ts`
- Test: `packages/core/tests/station/orders.test.ts`, `content.test.ts`, `packages/core/tests/models/stationController.test.ts`

**Interfaces:**
- Produces: `export interface HullCost { credits: number; supplies: number }`; `StationContent.hullCost: [HullCost, HullCost]`; string key `station.order.hullCost` = `'{credits} cr, {supplies} crates'` / `'{credits} cr, {supplies} cajas'`.

- [ ] **Step 1: Write the failing tests**

In `orders.test.ts`, `describe('hull')` (`rich()` already gives plenty of both; adapt the existing assertions to `.credits`):

```ts
it('spends both credits and supplies', () => {
  const s = ready();
  const r = applyOrder(s, { type: 'hull' }, C);
  expect(r.state.resources.credits).toBe(s.resources.credits - C.hullCost[0].credits);
  expect(r.state.resources.supplies).toBe(s.resources.supplies - C.hullCost[0].supplies);
});
it('refuses when either is short, naming it, and spends nothing', () => {
  for (const [credits, supplies, error] of [
    [C.hullCost[0].credits - 1, 999, 'not enough credits'],
    [999, C.hullCost[0].supplies - 1, 'not enough supplies'],
    [0, 0, 'not enough credits'],
  ] as const) {
    const s = ready();
    s.resources.credits = credits;
    s.resources.supplies = supplies;
    const r = applyOrder(s, { type: 'hull' }, C);
    expect([r.ok, r.error]).toEqual([false, error]);
    expect(r.state.resources).toEqual(s.resources);
  }
});
it('accepts exactly the required amounts', () => {
  const s = ready();
  s.resources.credits = C.hullCost[0].credits;
  s.resources.supplies = C.hullCost[0].supplies;
  const r = applyOrder(s, { type: 'hull' }, C);
  expect([r.ok, r.state.resources.credits, r.state.resources.supplies]).toEqual([true, 0, 0]);
});
```

In `content.test.ts`, replace the "not dearer" case with these, each expecting a message containing `hullCost`: tier 3 not dearer in credits; tier 3 not dearer in supplies; a zero or fractional value; a value of 1000; the old `[120, 240]` shape.

In `stationController.test.ts`:

```ts
it('shows both costs of the hull order in each language', () => {
  const s = createStation('s1', 'campaign', C);
  const label = () => globalActions(s, C).find((a) => a.order.type === 'hull')!.label;
  const { credits, supplies } = C.hullCost[0];
  setLang('en');
  expect(label()).toBe(`Expand the hull (${credits} cr, ${supplies} crates)`);
  setLang('es');
  expect(label()).toBe(`Ampliar el casco (${credits} cr, ${supplies} cajas)`);
});
```

A saved campaign needs no new test: the codec stores no cost (`codec.test.ts` round-trips stay green).

- [ ] **Step 2:** `npx vitest run packages/core/tests` — expect the new tests to FAIL.
- [ ] **Step 3: Implement.** `hullCost: [{ credits: 60, supplies: 150 }, { credits: 120, supplies: 300 }]` (starting numbers). Validation: two objects of positive integers up to `RESOURCE_CAP`, tier 3 greater in both. The `hull` case checks credits, then supplies, then spends both. `globalActions` builds the label from the new key. In `bot.ts`, read `.credits` where it read the number.
- [ ] **Step 4:** `npm test` — all pass except the station goldens, which moved. `npm run golden:station`, review that only station entries changed, `npm test` passes. `git diff --stat -- packages/core/tests/golden` shows only `station.golden.json`.
- [ ] **Step 5:** Commit `feat(core): hull expansions cost credits and supplies`.

### Task 2: The steady bot plans for both costs

**Files:**
- Modify: `packages/core/src/station/bot.ts`, `packages/core/scripts/run-station-bots.ts`
- Test: `packages/core/tests/station/bot.test.ts`

**Interfaces:**
- Consumes: `HullCost` from Task 1. `simulateStation` keeps its signature.

- [ ] **Step 1: Write the failing test.** It measures competence, not tuning: with money no object the bot must expand.

```ts
it('steady reaches tier 3 when it can easily afford it', () => {
  const content = structuredClone(STATION_CONTENT);
  content.hullCost = [{ credits: 10, supplies: 10 }, { credits: 20, supplies: 20 }];
  for (const s of Object.values(content.scenarios)) s.startResources = { power: 50, air: 100, supplies: 300, credits: 600 };
  const tier3 = seeds(50).filter((seed) => simulateStation(seed, 'campaign', content, 'steady').state.tier === 3);
  expect(tier3.length).toBeGreaterThanOrEqual(45);
});
```

- [ ] **Step 2:** Run it — expect FAIL (if it passes already, tighten to 600 → 250 starting credits until it describes a real gap, and note the number).
- [ ] **Step 3: Implement.** While below tier 3 the bot saves for **both** costs: it prefers the missing requirement (level-2 modules, then crew, then credits, then supplies), keeps a supply reserve of one shift's consumption after expanding, switches the greenhouse to `oxygen` only when air is actually short, and does not spend credits on non-essential responses or upgrades that delay the hull.
- [ ] **Step 4:** The script gains columns `tier2` and `tier3` (share of runs ending at that tier). `npm test` and `npm run bots:station` run; goldens regenerated and reviewed as in Task 1.
- [ ] **Step 5:** Commit `feat(core): station bot saves for hull expansions`.

### Task 3: Tune the numbers, docs and full verification

**Files:**
- Modify: `packages/core/src/station/content.ts` (and, only if needed, `RECRUIT_COST` in `orders.ts`)
- Test: `packages/core/tests/station/bot.test.ts`
- Modify: `docs/station.md` (rules and Balance), `docs/superpowers/specs/2026-11-29-station-simulator-design.md` is not rewritten

**Interfaces:**
- Consumes: Tasks 1 and 2.

- [ ] **Step 1: Write the failing test**

```ts
it('balance: the campaign is winnable, not by chance, and the daily stays survivable', () => {
  const rate = (policy: BotPolicy, mode: 'campaign' | 'daily'): number =>
    seeds(500).filter((seed) => simulateStation(seed, mode, STATION_CONTENT, policy).state.result === 'won').length / 5;
  const steady = rate('steady', 'campaign');
  expect(steady).toBeGreaterThanOrEqual(30);
  expect(steady).toBeLessThanOrEqual(50);
  expect(rate('random', 'campaign')).toBeLessThanOrEqual(1);
  expect(rate('steady', 'daily')).toBeGreaterThanOrEqual(90);
}, 120_000);
```

- [ ] **Step 2:** Run it — expect FAIL.
- [ ] **Step 3: Tune** one lever at a time in the order of the Global Constraints, recording each try (values → rates) for the report. Aim near 40%. **If no setting inside the levers meets the targets, stop and take the table to the owner**; do not loosen the test.
- [ ] **Step 4:** Update `docs/station.md`: the hull cost sentence and the Balance section with the measured table.
- [ ] **Step 5: Verify everything.** `npm run golden:station` and review; `npm run typecheck`; `npm test`; `npm run test:mobile`; `npm run build && npm run size` (see the budget constraint); `npm run test:e2e`. Look at the hull order on the web in Spanish at 100% and 150% text.
- [ ] **Step 6:** Commit `feat(core): balance the station campaign`.
