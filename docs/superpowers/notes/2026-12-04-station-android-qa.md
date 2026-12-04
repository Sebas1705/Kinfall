# Station Android screens (S3): QA note

Date: 2026-12-04. Branch `feat/station-android`, the last task of the [S3 plan](../plans/2026-12-04-station-android-screens.md). This note says what was run, what was seen on an emulator, what was fixed, and what was not checked. Nothing was pushed, merged, tagged or released, and no version was bumped. How the screens work: [docs/station.md](../../station.md#screens-android).

## What was run (automated, on the development PC, Windows)

| Check | Command | Result |
|---|---|---|
| Core and web unit tests | `npm test` | 85 files, 1479 tests passed |
| Mobile unit tests | `npm run test:mobile` (Jest) | 58 suites, 2172 tests passed (after the final fix wave below) |
| Typecheck, all workspaces | `npm run typecheck` | clean (after the final fix wave) |
| Web build | `npm run build` | ok |
| Size budget | `npm run size` | within budget: initial load 38,437 of 38,440 bytes gzipped; station chunk 22,544 of 22,650; scene art 24,212 of 60,000 |
| Web e2e, Microsoft Edge | `npm run test:e2e` (all projects) | 750 passed, 542 skipped (project and viewport gating), 0 failed, 11.2 min |

The core and web unit tests (`npm test`: 85 files, 1479 tests) and the typecheck were run again after the final fix wave. The web build, the size budget and the Playwright run are older: they predate the later fix rounds, which changed only `apps/mobile` and docs (nothing under `apps/web` or `packages/core`), so they were not repeated.

The layout budgets were not raised (`MIN_BUDGET` station and shift 276 landscape and 492 portrait, end 210/330, hub 235/475).

New automated coverage in this task:

- `apps/mobile/.maestro/smoke-station.yaml`: hub, the Station card, **Play**, `station-slot-3` (the greenhouse), the first enabled order, **End shift**, **Continue** until the report is gone (`retryTapIfNoChange` on the order, **End shift** and **Continue** against the tap guards), **Games** from the Settings sheet, **Play** again, shift 2. Parsed as YAML (`js-yaml`: one header and 23 steps, again after the order step got its retry); **not run with Maestro**.
- Its Jest twin in `apps/mobile/__tests__/station/campaignPath.test.tsx` plays the same taps on the whole app for three seeds, checks that the order (pressed at once after the plan arrives) and both **Continue** presses are swallowed once by their guards and land on the retry, that **End shift** lands on the first press because the order's retry already waited out its arm, and that the save is on shift 2 in the plan after **Games** and **Play**.

## Emulator pass

One own emulator: AVD API 36 (`-port 5580 -read-only`), 1080x2400 at 420 dpi, a debug build (`assembleDebug`, `x86_64`) against Metro. Screenshots are in the session scratchpad only (not committed); the names below are those files.

Two sessions on the same emulator image. Session 1 found the defects below; session 2 (after the review of this task) ran on a bundle that Metro rebuilt from scratch (`--clear`) from the final tree, to re-check the fixes and to fill gaps.

Seen in session 1:

- A first hand replay of the flow (`01`-`09`) tapped the third order, "Assign Botanist", not the flow's first enabled order; session 2 replaced it.
- **Kill during the report** (`am kill` and force stop while the report played): relaunch, **Play**, the next plan (`10`).
- **Spanish at text 100%, light, portrait and landscape** (`11`-`18`; `15`-`18` are landscape), and a campaign played in Spanish to a loss: "La estación está perdida", the score and the cause, the score terms in **Detalles** (`13`, `14`); **New run** started a new campaign on shift 1.
- **English, dark, 360x640 dp (display forced to 945x1680) at font scale 1.3** (`22`-`27`): plan, selection and report fit as consoles; the system bars take part of the window, so the primary region scrolls and the grid's fourth row is reached by a swipe, as designed (`27`).
- **TalkBack 16** switched on: the focus lands on the plan's heading (`29`). Spoken output is not logged, so nothing TalkBack says was checked.

Seen in session 2:

- **The Maestro flow's steps, by hand** (`adb` taps on the flow's ids, in its order, English, light, 1080x2400 at text 100%; `30`-`34`): the Station card is a checkable radio, checked after the tap; **Play** opens shift 1; `station-slot-3` selects the greenhouse; the first order whose node is enabled, `station-order-0` "Upgrade (25 cr)", is accepted ("Upgrade (25 cr) done. Orders left: 3", the greenhouse goes to level 2); **End shift** opened the report on the first tap; one **Continue** reached shift 2 (the report had completed while the UI was read, so no retry was needed); the Settings sheet shows **Games** and **Abandon campaign**; **Games** returns to the hub with the Station card checked; **Play** reopens shift 2. This is not a Maestro run.
- **The busy fix**: UI dumps of a later report (`35`) have no "busy" anywhere, and the ticks' description is empty. The dumps were taken after the report had completed, which is the state where the defect was seen.
- **English at text 130%, 1080x2400, light** (`36`-`39`): plan, report, and an English campaign played to a loss on shift 3 by ending shifts with no orders: "The station is lost", "Score: 553", "The station ran out of air." (`39`); **New run** started shift 1.
- **Spanish at text 130%, 1080x2400, light** (`40`-`43`): plan, a selected marked cell, report, shift 2.
- **Landscape, Spanish, text 100%**, the selected "Invernadero" (marked short of crew), light (`44`, zoom `44z`) and dark (`45`, `45z`): the mark sits inside the plate's border and reads.
- **360x640 dp at text 130%, Spanish**, selected "Soporte vital" (marked short of crew), dark (`46`, `46z`) and light (`47`, `47z`): the mark lies on the cell's top border and reads over it on its body-colour backing (fix 4); the unselected "Invernadero" beside it too.

Defects found and fixed, each with a test that fails without the fix:

1. **The report's ticks kept saying "busy".** A UI dump after the report completed still had "busy" in the ticks' description: React Native on Android adds it to the description and never removes it. The ticks are no longer marked busy (`b9b0e86`, `ShiftView.test.tsx`). Confirmed by dumps in session 2 (`35`).
2. **The trouble mark covered the cell's name** ("!" over "Soporte vital", `11`). The name now sits below a 5 dp mark band (`3729de7`, `PlanView.test.tsx`, `planMetrics.test.ts`); after: `12`.
3. **A selected cell's mark was hidden under its plate's right border** (landscape, `18`). The mark moved inside the plate's border on the right (`a0bb3aa`, `planMetrics.test.ts` derives the border from the plate art and checks the right side only); after: `21` (portrait, session 1) and `44`, `45` (landscape, session 2). Screenshot `19` was taken before the fixed bundle loaded and still shows the defect.
4. **In the tightest cells the mark lay on the frame's top border**, where its dark glyph crossed the selected plate's gold, purple and black lines (`25`, dark). The mark now has the frame's body colour behind it, which costs no height (`PlanView.test.tsx`: in light and dark, every mark's backing equals its cell's body, selected or not, and its colour has 4.5:1 on it); after: `46`, `47`.

## Final fix wave (Jest only)

After the final review of the branch, four more fixes, each with a test that fails without it, and two doc corrections. **This wave was verified with Jest, Vitest and the typecheck only: no emulator or phone was run**, so none of it was seen on a device, and the emulator passes above predate it.

1. **Orders are guarded when a plan arrives.** Every newly shown plan (an open from the hub, the next shift, a new campaign) starts the session's order guard (`ORDER_GUARD_MS`, 400 ms), so the second tap of a double tap on **Continue**, **New run**, **Play** or a confirmation's yes cannot give an order on the new plan; a redraw (a selection, an order, a language change) does not start it. Tests: `session.test.ts`, and `PlanView.test.tsx` at 200% text after **Continue**. The Maestro flow's order step got `retryTapIfNoChange`.
2. **Details repeats the shift and the hull tier** at its top (the HUD heading, which is the only other place, is cut short at 360x640 and 130% text). Test: `PlanView.test.tsx`, English and Spanish.
3. **A tap outside the build sheet within 400 ms of opening is ignored** (a double tap on an empty cell opened the sheet and closed it again); **Close** and Android back still close it at once, and the other sheets still close on a tap outside at once. Test: `BuildSheet.test.tsx`.
4. **The report's Continue arms again when the ticks finish by themselves**, as it already did after a press showed the rest, so a press meant to skip the ticks that arrives just after they finished does not leave the report. Test: `ShiftView.test.tsx`.
5. README and `apps/mobile/README.md` now say the Android hub offers the station.

## What was not checked

None of the following is claimed as verified.

- **The final fix wave on a device**: Jest only, see above.
- **Maestro**: not installed; no flow ran under Maestro.
- **No physical phone.** Everything above is one emulator image.
- **TalkBack speech**: the delayed "done" line after a build, a disabled module's reason and the double tap on it, a double tap on a cell against the sheet's scrim, the summary read once with the app's Reduce motion on, and the live region when the layout flips between console and fallback. TalkBack was on, but what it said could not be read back.
- **320x640 dp at text 130%**, and the hub at text 200% in Spanish in a short window (whether **Play** falls below the fold).
- **English in landscape**; landscape at text 130%; dark mode at 1080x2400 in portrait.
- **English in light at 360x640 dp** (that window was seen in English only in dark), and **the shift report in light at 360x640 dp** in either language (only the plan was seen there in light).
- A mark on the top border was seen only for the hollow circle; the `!` and `×` marks on the border were covered by the test, not seen.
- The hub's new look was only seen at 1080x2400, text 100%, where its content ends about 40% above the bottom of the screen (the end screen too). This is an observation, not changed.

## Known limitations

- In the tightest console cells (48 dp, 360x640 at text 130%) the mark still sits on the cell's top border, now on a backing of the cell's body colour. A taller band breaks the 360x640 130% fit proofs, and the budgets were not raised.
- A change of font scale, display size or dark mode while the app is open recreates the activity and returns to the hub. The save is kept and **Play** resumes it. This is app-wide, not station-specific, and was not changed.
- Kinfall's battle choices still pass `busy` to their accessibility state (`BattleView.tsx`), so they are exposed to the same stuck "busy" on Android. Out of scope here; not changed.

## Owner checklist

See "Real-phone checks for the Android station" in [owner-steps](../../owner-steps.md#real-phone-checks-for-the-android-station).
