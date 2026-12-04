# Station Android screens (S3): QA note

Date: 2026-12-04. Branch `feat/station-android`, the last task of the [S3 plan](../plans/2026-12-04-station-android-screens.md). This note says what was run, what was seen on an emulator, what was fixed, and what was not checked. Nothing was pushed, merged, tagged or released, and no version was bumped. How the screens work: [docs/station.md](../../station.md#screens-android).

## What was run (automated, on the development PC, Windows)

| Check | Command | Result |
|---|---|---|
| Core and web unit tests | `npm test` | 85 files, 1479 tests passed |
| Mobile unit tests | `npm run test:mobile` (Jest) | 58 suites, 2165 tests passed |
| Typecheck, all workspaces | `npm run typecheck` | clean |
| Web build | `npm run build` | ok |
| Size budget | `npm run size` | within budget: initial load 38,437 of 38,440 bytes gzipped; station chunk 22,544 of 22,650; scene art 24,212 of 60,000 |
| Web e2e, Microsoft Edge | `npm run test:e2e` (all projects) | 750 passed, 542 skipped (project and viewport gating), 0 failed, 11.2 min |

The layout budgets were not raised (`MIN_BUDGET` station and shift 276 landscape and 492 portrait, end 210/330, hub 235/475).

New automated coverage in this task:

- `apps/mobile/.maestro/smoke-station.yaml`: hub, the Station card, **Play**, slot 3 (the greenhouse), the first enabled order, **End shift**, **Continue** until the report is gone (`retryTapIfNoChange` against the tap guards), **Games** from the Settings sheet, **Play** again, shift 2. Parsed as YAML (`js-yaml`: one header and 23 steps); **not run with Maestro**.
- Its Jest twin in `apps/mobile/__tests__/station/campaignPath.test.tsx` plays the same taps on the whole app for three seeds, checks that **End shift** and both **Continue** presses are swallowed once by their guards and land on the retry, and that the save is on shift 2 in the plan after **Games** and **Play**.

## Emulator pass

One own emulator: AVD API 36 (`-port 5580 -read-only`), 1080x2400 at 420 dpi, a debug build (`assembleDebug`, `x86_64`) against Metro. Screenshots are in the session scratchpad only (not committed); the names below are those files.

Seen:

- **Maestro steps by hand** (`adb` taps on the same ids): the hub offers the Station card as a checkable radio (checked after the tap), **Play** opens the plan on shift 1, slot 3 selects the greenhouse, the first enabled order ("Assign Botanist") is accepted with "Orders left: 3", **End shift**, the report, **Continue**, shift 2, the Settings sheet shows **Games** and **Abandon campaign** without scrolling, **Games** returns to the hub with the Station card checked, **Play** reopens shift 2 (`01`-`09`).
- **Kill during the report** (`am kill` and force stop while the report played): relaunch, **Play**, the next plan (`10`).
- **Spanish, portrait and landscape, light** (`11`-`19`), and a campaign played in Spanish to a loss: "La estación está perdida", the score and the cause, the score terms in **Detalles** (`13`, `14`); **New run** started a new campaign on shift 1.
- **English, dark, 360x640 dp (display forced to 945x1680) at font scale 1.3** (`22`-`27`): plan, selection and report fit as consoles; the system bars take part of the window, so the primary region scrolls and the grid's fourth row is reached by a swipe, as designed (`27`).
- **TalkBack 16** switched on: the focus lands on the plan's heading (`29`). Spoken output is not logged, so nothing TalkBack says was checked.

Defects found and fixed, each with a test that fails without the fix:

1. **The report's ticks kept saying "busy".** A UI dump after the report completed still had "busy" in the ticks' description: React Native on Android adds it to the description and never removes it. The ticks are no longer marked busy (`b9b0e86`, `ShiftView.test.tsx`).
2. **The trouble mark covered the cell's name** ("!" over "Soporte vital", `11`). The name now sits below a 5 dp mark band (`3729de7`, `PlanView.test.tsx`, `planMetrics.test.ts`); after: `12`.
3. **A selected cell's mark was hidden under its plate border** (`18`). The mark moved inside the plate's border (`a0bb3aa`, `planMetrics.test.ts` derives the border from the plate art); after: `19`, `21`.

## What was not checked

None of the following is claimed as verified.

- **Maestro**: not installed; no flow ran under Maestro.
- **No physical phone.** Everything above is one emulator image.
- **TalkBack speech**: the delayed "done" line after a build, a disabled module's reason and the double tap on it, a double tap on a cell against the sheet's scrim, the summary read once with the app's Reduce motion on, and the live region when the layout flips between console and fallback. TalkBack was on, but what it said could not be read back.
- **320x640 dp at text 130%**, and the hub at text 200% in Spanish in a short window (whether **Play** falls below the fold).
- **English in landscape**, and dark mode in landscape; light mode at 360x640.
- The hub's new look was only seen at 1080x2400, text 100%, where its content ends about 40% above the bottom of the screen (the end screen too). This is an observation, not changed.

## Known limitations

- In the tightest console cells (48 dp, 360x640 at text 130%) the mark still touches the cell's top frame (`25`). A taller band breaks the 360x640 130% fit proofs, and the budgets were not raised.
- A change of font scale, display size or dark mode while the app is open recreates the activity and returns to the hub. The save is kept and **Play** resumes it. This is app-wide, not station-specific, and was not changed.
- Kinfall's battle choices still pass `busy` to their accessibility state (`BattleView.tsx`), so they are exposed to the same stuck "busy" on Android. Out of scope here; not changed.

## Owner checklist

See "Real-phone checks for the Android station" in [owner-steps](../../owner-steps.md#real-phone-checks-for-the-android-station).
