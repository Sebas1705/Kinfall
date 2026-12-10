# Station balance (phase S4a) — design

Date: 2026-12-10. Follows the [station simulator design](2026-11-29-station-simulator-design.md); where the two differ, this one wins.

## Intent

The campaign cannot be won in practice. With 500 seeds the `steady` bot survives all 30 shifts and wins 0%: only 9 runs reach hull tier 2, around shift 30, and none reaches tier 3. In a sample of 60 campaigns the station ended with 623 power, 336 air, 515 supplies and 30 credits on average, having earned 104 credits in total, against 360 needed for both hull expansions. Surplus has no use and the one scarce resource decides everything.

The goal is a campaign that a competent player can win, where what the station produces matters until the last shift.

## Goals

- The `steady` bot wins 30–50% of 500 campaign seeds (the target of the original design).
- The `random` policy wins at most 1% of campaigns.
- Hull expansion costs **credits and supplies**, so food production stays a real decision (supplies or air from the greenhouse).

## Non-goals

- No new orders, modules or events, and no selling of surplus.
- No daily scenario in either app, share code, result card or unlock codex: later parts of S4.
- No change to the daily scenario's goal. Its numbers may move; `steady` must still survive it in at least 90% of seeds.

## Approaches considered

- **A. Numbers only.** Raise credit output, lower hull costs. Nothing changes on screen, but surplus stays useless.
- **B. Hull costs credits and supplies (picked by the owner).** Surplus gets a use; the only visible change is the cost and its text.
- **C. A "sell surplus" order at the Docking Bay.** More choices each shift, but it takes one of the four orders and needs work in both apps.

## Design

- `hullCost` becomes one `{ credits, supplies }` per expansion. Content validation requires positive integers and tier 3 dearer than tier 2 in both.
- The `hull` order is refused, with a reason that names what is missing, unless both can be paid; it spends both. The order's label shows both costs, in English and Spanish, from the shared view-model, so web and Android need no screen change.
- Starting numbers: 60 credits + 150 supplies, then 120 credits + 300 supplies. They are a starting point, not a decision. Measured result: 20 + 100, then 40 + 200.
- Levers allowed to reach the targets, in this order: the two hull costs; credits produced by the Docking Bay and Lab; credit costs of event responses and recruiting. Anything else (new rules, other resources) comes back to the owner.
- The bot is part of the work: today it spends savings badly (halving the hull cost did not help it). It must plan for both costs and for the crew and upgrade requirements. It keeps using only public orders.
- **An unstaffed module produces nothing** (owner, 2026-12-10). This replaces "runs at low output" in section 5 of the original design. The code already does this, with one documented exception: reactor power does not depend on crew.

## Constraints

- Deterministic and integer-only. Goldens move only because numbers and rules changed: regenerate, review and commit them with the change. Kinfall's goldens stay byte-identical.
- The save format does not change; a campaign in progress picks up the new costs.
- The web station chunk is 22,639 B of a 22,650 B budget. If the new strings do not fit, the budget is raised by the measured amount with a note in `check-size.mjs`. The initial-load budget is not raised. Layout budgets are not raised.

## Risks

- The targets are not proven reachable with these levers. If they are not, the work stops with the measured results and options.
- A bot target can be met by numbers that feel dull to a person. The owner plays at least one campaign before release.

## Left to the builder

Final numbers, how the bot plans, refusal wording, and the bot script's extra columns (tier reached) to make the result readable.
