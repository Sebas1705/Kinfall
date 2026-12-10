# Station daily challenge, share code and result card (phase S4b) — design

Date: 2026-12-10. Follows the [station simulator design](2026-11-29-station-simulator-design.md) and the [balance design](2026-12-10-station-balance-design.md); where they differ, this one wins.

## Intent

Give friends one thing to compare without a server: the same 12-shift station for everyone on a given day, a short code to pass it on, and a text card with the result. It is for bragging, not ranking.

## Goals

- A daily challenge playable on web and Android, in English and Spanish.
- Each date has its own event order and its own dice, identical on every device.
- A code that opens a given day's challenge, and a text card to share or copy.
- Playing the daily never touches the campaign save.

## Non-goals

- No server, leaderboard or anti-cheat.
- No score or choice log in the code; no replay screen.
- No daily unlocks, codex, streaks or notifications.
- No deep links, and no new dependencies.

## Anti-goals

- A daily that plays the same every day.
- Losing or overwriting a campaign by opening the daily.
- Growing the web initial load.

## Approaches considered

What changes between days:

- **A. Event order and dice (picked by the owner).** The date shuffles the 12 daily events. A small core change; daily goldens move.
- **B. Dice only**, as in the original design. No core change, but the order is soon memorised.

What the code carries:

- **A. The day only (picked by the owner).** Short and typeable; the score is already on the card.
- **B. The day and a score to beat.** More rivalry, more screen work, and a figure anyone can edit.

## Design

### The day

- The day is the **UTC date**, so it changes at the same moment for everyone. The apps read the clock and pass the date in; the simulation never reads a clock.
- The daily seed is derived from the date alone. The same 12 events as today (all hull tier 1, none gated) are shuffled from that seed. Starting modules, crew, resources and the 12 shifts are unchanged; unlocks are ignored.
- A date counts as played under the date it was started, even if midnight UTC passes mid-run.

### The code

- `KF-S1-YYYYMMDD`. `S1` is the version of the station rules and numbers; it goes up whenever a change would make the same day play differently.
- Input ignores case and surrounding spaces. Refused with its own message: not a code; an impossible date; a date after today (UTC); a different rules version.
- Any past date from 2026-12-01 onwards is accepted and plays that day's challenge.

### Entry and screens

- A **Daily challenge** button inside the station, available during the campaign and on the campaign's end screen. The hub does not change.
- It opens a panel with today's date, **Play today**, **Continue** (only when an attempt is unfinished, labelled with its date), a field to paste a code, and **Back** to the campaign.
- The daily uses the same plan, shift and end screens as the campaign. They show that this is the daily and its date. **Abandon campaign** is not offered there; the plan screen has **Back to campaign**, which keeps the attempt (my call).
- The daily end screen offers **Share**, **Copy**, **Try again** (same date, a new attempt) and **Back to campaign**, not **New run** (my call).
- A finished attempt stays in its slot, and the panel offers **Last result** to reopen its card until another attempt replaces it (my call).
- Starting a different attempt while one is unfinished asks first.
- Win and lose are as the core already decides them: surviving all 12 shifts wins.

### Saves and attempts

- The daily has its own save slot, with the same rules as the campaign's (written after each accepted order and on End shift; a damaged save is reported before it is discarded).
- Attempts are unlimited. The number counts the attempts **started** for that date on this device and is kept locally.

### Result card

Shown on the daily's end screen, with **Share** and **Copy**:

```
Kinfall · Station · 2026-12-10 · attempt 2
Survived · 1602 points
12 shifts · 3 crew · hull 1
Code: KF-S1-20261210
```

- In the app's language. The score is the existing station score.
- Web: the system share sheet where the browser has one; Copy always. If neither works, the text stays on screen to select by hand. Android: the system share sheet (which includes copy); no clipboard dependency.

## Constraints

- Deterministic and integer-only in the core. Station goldens move only for the daily entries; Kinfall goldens stay byte-identical.
- The bot still survives the daily in at least 90% of days (measured over 500 dates). If a shuffled order breaks that, it comes back to the owner.
- The campaign's save format does not change.
- Initial-load budget not raised; the station chunk budget may be raised by the measured amount. Layout budgets not raised: new screens fit the console layout contract at the sizes the repo already proves, including 150% text.
- Accessibility as the rest of the station: keyboard and screen-reader names, results of Copy and of a refused code announced.

## What is left to the builder

How the seed is derived from the date, the layout of the panel and card, message wording, storage keys, and the order of work (core and web first, then Android).

## Cannot be checked here

A physical phone, TalkBack speech and Maestro (not installed). They go in a QA note.
