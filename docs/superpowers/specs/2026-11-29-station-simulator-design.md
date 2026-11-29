# Station simulator (second game) — design

Status: draft for the owner's approval. The owner chose the direction on 2026-11-29: "manage a station"
(not control a ship), short sessions, one more card in the game hub.

Legend: **[Owner]** = said by the owner. **[My call]** = proposed by the designer, the owner may change it.

## 1. Intent and why

The original spec wants three original games on a shared base: simulator, creature roguelike (Kinfall,
done) and survival. The simulator is the second one. It also proves that the hub, the console layout
and the deterministic core are really reusable by a game that is nothing like a battle. **[Owner: genre
and "manage a station"]**

The player runs a small space station: builds and upgrades modules, keeps the crew alive and the books
balanced, and handles whatever each "shift" throws at them. A session is about five minutes on a phone
held sideways. The player comes back because the station keeps growing, each shift has a new event, and
there is one daily scenario identical for everyone (no server). **[My call, proposed to the owner and
accepted]**

Not the same game as the owner's separate Starfoundry project (a first-person modular ship game):
this one is a top-down management game with turns, no avatar and no 3D.

## 2. Goals, non-goals, anti-goals

Goals
- A complete management loop: plan, resolve, read the report, adapt. One shift takes about 30–60 s, a
  session 4–8 shifts, a full campaign 30 shifts.
- Decisions with visible consequences: every loss (a blackout, a crew member lost) can be traced to the
  player's earlier choices or to an event the player could see coming.
- Same console contract as the other screens: no page scroll at 640x360 and 360x640, text at 1.0 and
  1.3, the scrolling fallback beyond that, shared HUD and Settings sheet, es/en, TalkBack/keyboard.
- Deterministic: same seed + same player choices = same station on any device. This gives the daily
  scenario, share codes and bot-based balance, exactly as in Kinfall.
- Local saves, no accounts, no server, no network, no monetisation.

Non-goals (v1)
- No real-time simulation, no idle/offline progress (the wall clock must not touch the simulation).
- No pathing, no visible walking crew, no free-form building: a fixed grid of slots.
- No combat, no trading with other players, no multiplayer, no global leaderboards.
- No extraction of generic "engine" packages yet (see section 8, one extraction is allowed).

Anti-goals (a failure even if it works)
- A spreadsheet in a trench coat: the station must be readable at a glance (icons, bars), not tables.
- Grind or checking-in pressure: nothing is lost by not playing; nothing accrues while away.
- Unreadable randomness: events are announced one shift ahead (a forecast), like Kinfall's boss telegraphs.
- Reskinning another station sim (names, art, UI layout and exact rules must be original).

## 3. Constraints

- One APK, one web build, one Firebase project; the game is one more `GameDef` in the registry.
- Platform-neutral logic in `packages/core` (no DOM or React Native imports).
- Determinism rules from the Kinfall design hold: seeded PRNG, integers only inside the simulation, no
  `Math.random`, no clock. Golden runs (seed + choices -> state hash) are tests; Kinfall goldens stay
  byte-identical.
- Initial web bundle: the station code is lazy-loaded when the player picks the card, so the hub and
  Kinfall do not grow (the size budget has only ~230 B of headroom). **[My call]**
- Existing storage keys and saves do not change; the station uses its own keys (`kinfall.station.*`).

## 4. Approaches considered

Time model
- **A. Turn-based shifts (picked).** A shift is a planning phase, then a resolution of a fixed number of
  ticks, then a report. Pros: deterministic by construction, one-thumb friendly, easy to test and to
  balance with bots, fits the five-minute session. Cons: less "alive" than real time.
- B. Real time with pause. Pros: looks alive. Cons: needs a fixed-step loop on UI threads, hard on phones
  to keep deterministic, hostile to short sessions and to screen readers.
- C. Idle / offline accrual. Pros: strong return loop. Cons: needs the wall clock (breaks determinism and
  the daily scenario), directly against the anti-grind goal.

Station shape
- **A. Fixed grid of slots (picked):** 5 columns by 4 rows (20 slots), some start locked behind hull
  upgrades. Pros: a clear touch target per slot, trivially fits the console "primary" region, no pathing.
- B. Free placement with corridors: more freedom, needs adjacency and path rules, much more UI.

Return loop
- **A. Campaign station that persists + a daily scenario (picked).** The campaign is one station you keep
  growing across sessions; the daily scenario is a fixed seed with a fixed starting station and event
  deck, scored once per attempt (unlimited attempts, attempt number shown on the card).
- B. Daily only: no sense of ownership. C. Campaign only: no shared moment with friends.

## 5. Game design (the how the owner agreed to, plus my calls)

### The loop
1. **Plan** (player turn): spend **Orders** (4 per shift) on actions: build a module in an empty slot,
   upgrade a module, repair one, assign crew to a module, or set one module's mode (e.g. Greenhouse:
   food or oxygen). The **forecast** shows the next shift's event so the player can prepare.
2. **Resolve** (automatic, 6 ticks): each tick, modules produce and consume, crew eat and breathe,
   damage and repairs apply. The screen shows the ticks as a short animation driven by the event log; the
   simulation never waits for the UI.
3. **Report**: what changed (resources, damage, crew), the event outcome, the next forecast. Then plan.

### Resources (four, all integers)
- **Power** (spent and produced each tick; a deficit shuts down the least important modules first),
  **Air** (from Life Support/Greenhouse; crew consume it), **Supplies** (food and parts, one pool),
  **Credits** (earned by Trade/Lab output, spent on building). Hull integrity is a per-module number, not
  a resource.

### Modules (about 10 at v1, data, not code)
Reactor, Solar Array, Life Support, Greenhouse, Cargo Bay, Workshop (repairs), Habitat (crew capacity
and morale), Lab (credits/upgrades), Docking Bay (trade and visitors), Shield (event damage reduction).
Each has levels 1–3, a power cost, a crew requirement and a failure state. A **priority list** decides
what loses power first.

### Crew
Up to 6 named crew, each with one role skill (engineer, botanist, medic, pilot) and a morale number.
Crew are assigned to modules; an unassigned module runs at low output. Losing crew is permanent for the
campaign, as with Kinfall echoes. No pathing, no animations of walking.

### Events
A seeded **event deck** per campaign (and a fixed one for the daily scenario): meteor shower, solar flare,
supply drop, visitors who trade, an illness, a reactor fault, a distress call (risk and reward). Each
event has two or three player responses the shift before/after. The **forecast** always names the next
event's category and rough severity, never its result.

### Winning, losing and score
- **Campaign:** survive 30 shifts and reach Station Tier 3 to "win"; the station is lost if all crew are
  lost or air hits zero for two consecutive shifts. After a loss the player can restart with unlocks.
- **Daily scenario:** 12 shifts, one score: shifts survived, crew alive, tier reached, credits banked,
  as one transparent formula shown on a result card (text). Not verifiable without a server: bragging,
  not ranking (replays = seed + choice log can be re-simulated locally).

### Meta progression (local, variety not power)
Milestones unlock new module types and event cards in a codex. No unlock makes runs trivial.

### Screens (console layout, `ScreenId` additions) **[My call]**
- `station`: primary = the 5x4 slot grid with resource bars in the HUD; actions = Orders left, End shift;
  info = the selected slot (module, level, crew) and the forecast.
- `shift` (resolution/report): primary = the six-tick animation and the report; actions = Continue.
- `build`: a picker of modules for an empty slot (a sheet over `station`, not a separate route).
- Existing `end` pattern for the campaign end. Each gets its own `MIN_BUDGET` measured with the same
  proofs used for the hub.

## 6. Technical design

- `packages/core/src/station/`: `state.ts` (serialisable state), `content/` (modules, events, scenarios,
  data + validators), `sim/` (tick, shift resolution, orders, forecast), `bot.ts` (plays a campaign for
  balance and goldens), `models/` (view-models for the screens, like `battleController`), `strings.station.ts`.
- Reused, not copied: `rng.ts`, state codec and clone, storage helpers, `i18n`, `layout/spec.ts`, the
  hub registry. Where the Kinfall code is shaped for battles, that part is **not** forced to fit: the
  station gets its own state type.
- One allowed extraction: if the PRNG, codec or storage need small generalisations (a game-id prefix on
  keys, a second state type), do the minimal change inside the existing file and keep Kinfall goldens
  byte-identical. Any larger extraction waits until the third game.
- Web: lazy `import()` of the station bundle behind the hub card; reuse the existing console renderers
  (frames, bars, HUD, Settings sheet). Android: new screens in `apps/mobile/src/screens/`, same view-models,
  reuse `PixelFrame` and the `Screen` shell.
- Art: code-generated pixel icons for modules, crew portraits and resources, in the existing dusk palette
  and `art/` helpers, with a fixed golden for the icon set (as for the Kinfall art).
- Audio: none in v1 (Kinfall has none either).

## 7. Quality bar

Same as Kinfall: unit tests for every rule, content validators, golden runs, bot-based balance (a competent
bot reaches Tier 3 on 30–50% of campaign seeds, a random bot almost never), fit proofs for every console
row, web e2e on chromium + phone-landscape + phone-portrait, Jest on Android, es/en parity, axe on the web,
TalkBack notes. What cannot be run (device, emulator, Firefox/WebKit) is stated in a QA note.

## 8. Suggested phases (each gets its own plan) **[My call]**

1. **S1 core simulation:** state, modules, resources, shift resolution, events, bot, goldens. No UI.
2. **S2 web screens:** hub card becomes playable, station/shift/build screens, es/en, e2e, lazy bundle.
3. **S3 Android screens:** the same view-models, Jest fit proofs, navigation, Maestro flow.
4. **S4 content and balance:** the module/event set at the v1 size, daily scenario, share code, result card.
5. **S5 release:** version 0.5.0, docs, QA note, owner device checks; tagging stays the owner's call.

## 9. Left to the builder

The exact numbers (outputs, costs, thresholds), the module and event rosters inside the caps above, the
final name of the game (the hub card uses a provisional "Station"), icon art, exact `MIN_BUDGET` values
(measured), and the share-code format (reuse Kinfall's style).

## 10. Calls I made that the owner can change

1. Turn-based shifts with six ticks, four Orders per shift, a 5x4 slot grid, four resources.
2. Campaign (30 shifts) plus daily scenario (12 shifts); no offline progress at all.
3. No audio and no avatar in v1; icons generated in code.
4. Lazy-loaded station bundle so Kinfall's web size is not touched.
5. Provisional name "Station" for the hub card.

## 11. Decisions added after the builder check — all **[My call]**

1. **Station Tier** = a purchasable hull upgrade. Tier 1 starts with 8 unlocked slots, Tier 2 unlocks 14, Tier 3
   unlocks all 20. A hull upgrade is one Order plus Credits and needs a minimum module level and crew count; it is
   the campaign's progression axis, the win condition (Tier 3 and 30 shifts) and a term of the daily score. The id
   in the registry stays `simulator` (display name only is provisional).
2. **Events:** responses are chosen in the plan phase of the shift **after** the forecast shows the event's
   category and severity (to prepare) and **at the moment it lands** (to react): each event lists two or three
   responses, a response costs one Order, and doing nothing is always an option with a stated default outcome.
   The event applies at tick 3 of the six. The event deck and the outcome rolls use **separate** PRNG streams
   derived from the seed, so different player choices never shift the deck order; goldens pin both.
3. **Crew replenishment:** crew come from Habitat capacity upgrades plus a **recruit** option at the Docking
   Bay (Credits), and some events (rescued survivors) add crew. Max 6 at Tier 1, 8 at Tier 3. The economy is
   closed: every crew gain has a cost or a risk.
4. **Unlocks and determinism:** unlocks only widen the *pool* of modules and events available to a new
   campaign and are stored with the campaign (the set is part of the save, the state codec and the share
   code). The **daily scenario ignores unlocks** (fixed modules, fixed deck) so it is identical for everyone.
5. **Plan scope:** the first plan covers phase S1 only (core simulation, bot, goldens, no UI). S2–S5 are planned
   when S1 is merged, so the measured numbers feed back into them.
6. **Replays:** v1 records the choice log inside the save and result card data and can re-simulate it in
   tests and in a hidden self-test; a user-facing replay screen is out of v1 (a later feature).
7. **Autosave** only at the plan phase (resolution is atomic, so a mid-shift kill replays the shift from the
   saved plan state, deterministically). The lazy station chunk gets its own size budget in the web check
   (set when S2 measures it); the existing bundle must stay flat.
