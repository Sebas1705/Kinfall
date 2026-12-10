# Owner-only steps and what is not verified

State after the React Native plan ([tasks 1-10](superpowers/plans/2026-11-16-react-native-app.md)) and the first Android tester distribution (branch `distribution`, 2026-11-19). Everything below needs a device, an account, a tool that is not installed on the development machine, or a decision that is the owner's.

## Done on 2026-11-19 (branch `distribution`)

- **Name decided:** the game is **Kinfall**, application id and bundle id `es.sebas1705.kinfall` ([ADR 0002](adr/0002-kinfall-name-and-tester-distribution.md)). The npm packages were renamed afterwards (branch `kinfall-rename`: root `kinfall`, scope `@kinfall/*`); the storage keys (`webgames.run.v1`, `webgames.lang`, `webgames.textSize`) keep the old name so saves survive, and the folder stays until the owner renames it.
- **Android release build:** `expo prebuild` plus `./gradlew assembleRelease` run locally on Windows (NDK 27.1.12297006 installed in the user SDK; Gradle 9.4.1 from the wrapper). The APK bundles the JavaScript (no Metro) and was checked on the emulator. `expo-system-ui` is added, so dark mode follows the system in native builds.
- **Signing:** one upload keystore outside the repository (`D:\AndroidKeys\kinfall-release.jks`), with its base64 and passwords in Doppler project `kinfall` (config `prd`).
- **Firebase:** project `kinfall-sebas1705` (Kinfall), Android app `es.sebas1705.kinfall` with the key's SHA-1 and SHA-256, App Distribution group `testers` (no testers yet), CI service account `kinfall-ci` with only the App Distribution Admin role (key in Doppler).
- **Pipeline:** `scripts/distribute-android.sh` (with `--dry-run`) and the workflow `.github/workflows/distribute-android.yml` (manual at first; since branch `kinfall-rename` it also uploads on pushed `vX.Y.Z` tags); the first release (0.1.0, versionCode 108) was uploaded to group `testers`. On the emulator the same build started without Metro, played in English and Spanish, resumed a battle after a force stop, followed dark mode and passed the self test on Hermes. Details: [docs/distribution.md](distribution.md).

## Real-phone checks for the web station

The web station (branch `feat/station-web`, [how it works](station.md)) was tested with Playwright on Microsoft Edge only, with phone-sized viewports; no phone, Firefox, WebKit or screen reader was used ([QA note](superpowers/notes/2026-12-03-station-web-qa.md)). Do these on a real phone before shipping it. To reach the build from a phone on the same network: `npm run build`, then `npx vite preview --host` inside `apps/web`, and open `/?game=simulator` on the printed network address (not tried yet).

1. **Fit, in both orientations, in Spanish and English, text 100% and 130%:** the plan and the shift report need no page scroll, with the browser's own bars showing too (they make the window smaller than the screen; note the sizes where it turns into the scrolling fallback).
2. **Text at 150%:** the fallback scrolls, **End shift** and **Continue** stay whole and reachable, and every slot can be reached.
3. **Touch:** every slot and button is easy to hit; an empty slot opens the build sheet; a double tap on an order gives it once.
4. **Compact cell and small text:** the compact bars, cells and report ticks are set at 0.68rem (about 10.9 px at 100% text), a deliberate trade to fit a phone. Check on a real phone, in both orientations, that they are readable at arm's length at 100% and 130%. Also judge whether the marks (`x` offline, `!` damaged, hollow circle short of crew; legend in **Details**) are understandable, and how long Spanish names break ("Invernadero").
5. **Screen reader** (TalkBack on Android, VoiceOver on an iPhone): the name of a slot with a module carries its level, health (or offline) and crew; a refused order is read with its reason and an accepted one with the orders left (check that the move of focus does not cut it off); the report is read once, after the ticks.
6. **Portrait phone:** select a slot and check that its orders show under the grid without hunting for them, with the browser bars showing too (under 600 px of window height the rail goes back to its small capped box).
7. **Abandon campaign** (end of the rail): keeping is the default; yes starts a new campaign. A quick double tap on **Abandon campaign** must leave the campaign as it was.
8. **Save:** reload during the plan (same state) and during the report (next shift); close the browser and reopen; **Games** and back; then open Kinfall and check its save is untouched.
9. **Reduced motion** (system setting): the report appears at once.
10. **Other browsers:** repeat a shift in Firefox and Safari.

The Android station has its own checks below.

## Real-phone checks for the Android station

The Android station screens (branch `feat/station-android`, [how they work](station.md#screens-android)) were tested with Jest and by hand on one emulator (API 36, 1080x2400, also forced to 360x640 dp); no physical phone was used and Maestro is not installed ([QA note](superpowers/notes/2026-12-04-station-android-qa.md)). The last fixes (orders guarded when a plan arrives, the shift and tier in **Details**, the build sheet ignoring a tap outside right after it opens, **Continue** re-armed when the report's ticks finish) were tested with Jest only, not on the emulator. Build a debug or release APK from the branch and do these on a real Android phone:

1. **Maestro:** run `maestro test apps/mobile/.maestro/smoke-station.yaml` as in [Mobile tests](../apps/mobile/README.md#mobile-tests). Its steps were replayed by hand with `adb` taps on the same ids and in the same order (the first enabled order on shift 1 was "Upgrade (25 cr)"), not by Maestro, and before the order step got `retryTapIfNoChange`.
2. **Double taps:** a double tap on **Continue** (after the report is complete), on **New run** and on the hub's **Play** gives no order on the plan that appears; a double tap on an empty cell leaves the build sheet open; a tap on **Continue** just as the ticks finish keeps the report on screen.
3. **TalkBack**, which was only switched on (the focus landed on the plan's heading) and never walked:
   - after a build from the build sheet, the "done" line is spoken once the sheet has closed;
   - a disabled order or module is read with its reason, and a double tap on it announces the reason;
   - a double tap on a grid cell opens its sheet and is not swallowed by the sheet's scrim;
   - with the app's own **Reduce motion** on, the shift summary is read once, at once;
   - rotating between the console and the scrolling fallback does not repeat or cut the rail's live region;
   - the report's ticks are no longer read as "busy" after the summary (fixed on the emulator from a UI dump, not heard).
4. **Small and narrow screens:** 320x640 dp at text 130% (margins around the grid were not looked at), and the hub at text 200% in Spanish in a short window (check that **Play** stays reachable).
5. **Marks in tight cells:** at 360x640 dp with text 130% the marks lie on the cell's top border, on a backing of the cell's body colour, the selected cell's plate included. The hollow circle was seen readable there in light and dark on the emulator; check `!` and `×` on the border too, and judge on a real screen. A taller band does not fit the layout budgets.
6. **Configuration changes:** on the emulator a change of font scale, display size or dark mode while the app was open recreated the activity and put the app back on the hub (the station save was kept; **Play** resumed it). Check whether that also happens on the phone, and whether it is acceptable (it is app-wide, not station-specific).
7. **Language and orientation:** play a few shifts in Spanish and English, in both orientations, at text 100% and 130%, light and dark.
8. **Save:** kill the app during a report and reopen (it lands on the next plan); **Games** and back; Kinfall's own save stays untouched.

## Real-phone checks for 0.4.0 (game hub)

The 0.4.0 build opens on a game hub (Kinfall plus two "coming soon" cards) before the title. It is automated as far as Jest and Playwright go; nothing below was run on an emulator or a device, see the [QA note](superpowers/notes/2026-11-23-game-hub-qa.md). Do these on a real Android phone with the 0.4.0 build before tagging (tagging 0.4.0 waits on these checks):

1. **Back behaviour:** Back on the hub exits the app; Back on the title returns to the hub; in a run Back still asks to abandon. After Abandon the title still returns to the hub with Back.
2. **TalkBack on the cards:** the three cards are read as radio buttons (checked or not) in a group named "Games"; the "coming soon" cards are read as dimmed/disabled but a double tap still selects them and announces the "coming soon" message; Play on a soon card announces it too.
3. **Text at 130%:** hub in portrait and landscape, nothing scrolls and every card, tagline and Play stay visible.
4. **Fallback at 200%:** the hub scrolls inside its primary region, Play stays reachable, and in a short portrait window the whole hub is the scrolling fallback by design (see step 7).
5. **Both orientations:** rotate on the hub; the focused card is kept.
6. **Last game:** play Kinfall, close the app completely, reopen: the hub starts with Kinfall focused.
7. **Split screen / short portrait:** put the app in split screen (or any portrait window shorter than about 475 dp at text 100%, for example 360x420), on the hub: it must be the scrolling fallback (the cards scroll inside the primary region, Play stays pinned and reachable, the three cards are never cut off). A window of about 480 dp or more at 100% is the console and must show all three cards with no scrolling; check the same at text 130% on a 640 dp tall phone (console) and at 150% (fallback).

## Real-phone checks for 0.3.0 (console layout)

The console layout (no page scroll on web and mobile, sheets, immersive mode on Android) is automated as far as Jest, Playwright and a release build go. None of the following was run on an emulator or a device; the full list and the known limitations are in the [QA note](superpowers/notes/2026-11-22-console-layout-qa.md). Do these on a real Android phone with the 0.3.0 build before tagging:

1. **Layout** in portrait and landscape at text size 100% and 130%, then 200% (the fallback may scroll inside the primary region): title, map, battle, an event, the end screen. Nothing may need a page scroll at 100% and 130%.
2. **Sheets:** open Run and Settings; the page behind must not react; Back closes the sheet before leaving anything. Closing the Settings sheet (Back, Close or a tap outside) cancels a pending abandon confirmation, by design: Abandon lives in the Settings sheet (Settings, Abandon, Yes), so check that a half-done abandon is not left armed after the sheet closes.
3. **Immersive mode:** the system bars hide, a swipe from the edge reveals them and they hide again; try the Settings switch off and on. Android 13, 14 and 15 if you have them.
4. **Notch / cutout** phone in landscape: HUD and rail clear of the cutout, battle choices still reachable.
5. **TalkBack** through each screen (title, map, battle, events, end): focus order and sheet contents only while a sheet is open.
6. **Small stage:** 360x640 with the system font at 130%: the creatures are about 12 dp tall (correct but small); judge whether that is acceptable.
7. **Web:** open the site on a desktop browser and check the vertical scrollbar no longer shifts the layout (the html `scrollbar-gutter` was removed), and the Fullscreen button in a real browser (Chrome, Firefox, Safari).
8. **Screen density below 2** (for example an emulator at 320 dpi or lower, or a Display size change): the battle stage floor is only proven for density 2 or more, so about 5 dp of the stage could clip at density 1.5.
9. **Live region while a sheet is open** (a separate check, the platforms differ on purpose): on mobile the battle log line is still announced while a sheet is open (it sits outside the root hidden from accessibility; TalkBack with the modal sheet is unverified), on the web it is paused because the screens are inert. Check both with a screen reader.
10. **Emulator matrix** of [apps/mobile/ACCESSIBILITY.md](../apps/mobile/ACCESSIBILITY.md): 360x640, 411x914, 914x411, 800x1280, 1280x800 and 600x800 at 100% and 200% text. Its old rows are marked superseded until this is done.

Rebuild the APK from the committed (and rebased) HEAD before testing or distributing: the dry-run build kinfall-0.3.0-186 came from the uncommitted tree (the committed HEAD gives a different versionCode).

Tagging and distributing `v0.3.0` (versionName already `0.3.0` in `apps/mobile/app.json`) is your call: nothing was tagged, pushed or uploaded.

## Owner steps for tester distribution

1. **Add testers** (no one is in group `testers` yet, so nobody has been invited): Firebase console > project Kinfall > App Distribution > Testers & Groups > `testers` > Add testers, or `firebase appdistribution:testers:add --project kinfall-sebas1705 --group-alias testers you@example.com other@example.com`. Then open the 0.1.0 release (App Distribution > Releases) and distribute it to `testers` again, or upload a new build: only testers in the group when a release is distributed get its email.
2. **Back up the keystore off this PC:** copy `D:\AndroidKeys\kinfall-release.jks` and its password (Doppler `kinfall/prd`, `SIGNING_STORE_PASSWORD`) to a password manager or another safe place. Losing it means every tester must uninstall and reinstall Kinfall.
3. **Test on a real phone:** accept the invitation on an Android phone, install Kinfall, play into a battle, kill and reopen the app (Continue run), switch ES/EN and the system dark mode.
4. **Hermes self test on the phone:** with the release build installed, open `kinfall://selftest` (for example from `adb shell am start -a android.intent.action.VIEW -d "kinfall://selftest"` over USB, or a link in a note app). It runs at once; expect **PASS**, `Battle 3/3`, `Run 6/6` and `HermesInternal: present`, and write down the Hermes version and the device model. A FAIL is a core bug: do not update the goldens.
5. **Create the GitHub remote and turn on automatic distribution:** create `Sebas1705/kinfall`, add the repository secret `DOPPLER_TOKEN` (a read-only Doppler service token for `kinfall/prd`), push `main`, then push the tags. From then on, pushing a tag `vX.Y.Z` that matches `apps/mobile/app.json` uploads that build to `testers`. `v0.1.0` was already uploaded by hand and pushing it starts no upload. Exact commands, with no token printed: [Owner steps to activate it](distribution.md#owner-steps-to-activate-it).
6. **Rename the local folder** from `Repos/Sebas1705/webgames` to `Repos/Sebas1705/kinfall` (the npm packages are already `kinfall` / `@kinfall/*`). Stop Metro, editors and Gradle daemons first (`apps/mobile/android/gradlew --stop` if `android/` exists), rename the folder, then run `npm ci` in it: the workspace links in `node_modules/@kinfall` point to the old absolute path. Delete `apps/mobile/android` (it is generated) and, if you want the space back, `~/.cxx`. The storage keys keep the `webgames.*` names on purpose, so saves are not affected.
7. **Before any store listing** (Play internal testing, TestFlight): a Play Console app for `es.sebas1705.kinfall`, Play App Signing with this key as the upload key, an AAB build (`bundleRelease`), a privacy policy and store texts. The name and package id are decided; do this as a separate plan.

## Not verified yet

| Item | Why it is open | What to do |
|---|---|---|
| Determinism on a real phone's Hermes | The self test passed on the Android emulator only (Expo Go and the release build) | Step 4 above, or [Verify on a real phone](../apps/mobile/README.md#verify-on-a-real-phone) with Expo Go |
| Install from App Distribution on a phone | No tester has been added, so no invitation was sent and the install flow (App Tester, unknown sources prompt) was not seen | Steps 1 and 3 above |
| TalkBack and VoiceOver on real devices | TalkBack 16 on the emulator focused the heading, but injected swipes never moved focus; no iOS device or Mac for VoiceOver | Walk each screen with TalkBack on an Android phone and VoiceOver on an iPhone. The checklist in [apps/mobile/ACCESSIBILITY.md](../apps/mobile/ACCESSIBILITY.md) marks what remains |
| Maestro flows | Maestro is not installed on the development machine; the three flows in `apps/mobile/.maestro` (`appId: es.sebas1705.kinfall`) were only checked against the docs and parsed as YAML. The steps of `smoke-station.yaml` were replayed by hand with `adb` on an emulator | Install [Maestro](https://docs.maestro.dev) and run them as in [Mobile tests](../apps/mobile/README.md#mobile-tests). Watch `scrollUntilVisible` on small screens, `enabled: true` against RN 0.88 accessibility state, and debug-build start time |
| First CI run | The repository has no GitHub remote, so `.github/workflows/ci.yml` has never run (Firefox and WebKit determinism included), nor has `distribute-android.yml` | Create the remote, push, and read the first run. Actions are pinned by major tag (`actions/checkout@v4`, `setup-node@v4`, `setup-java@v4`, `upload-artifact@v4`, `gradle/actions/setup-gradle@v4`, `dopplerhq/cli-action@v3`); consider pinning them by commit SHA |
| Android debug build in CI | The release build runs locally; the `android-debug` job (Linux, `x86_64` only) has not run | First CI run |
| Station daily challenge on a device | Android screens were only run in Jest; the share sheet was never opened | On a phone: play a daily, share the card, type a code with the keyboard open ([QA note](superpowers/notes/2026-12-10-station-daily-qa.md)) |
| iOS | No Mac; `ios.bundleIdentifier` is set but no iOS build was made | Separate plan |

## Decisions for the owner

- **`kinfall-rename`:** the distribution work is on local `main`; branch `kinfall-rename` (cut from it) adds the package rename and the tag-triggered distribution. Nothing is pushed. Merging the branch, pushing and creating the remote are the owner's calls.
- **Starter not recorded in saves.** A run save does not store the chosen starter, so after a resume the end screen's **New run** uses the first starter. Fixing it needs a save-format change in core (check the goldens afterwards), so it was left out. Decide if it is worth a save version bump.
- **Balance (phase 3).** The game is effectively unwinnable (bots win 0 of 900 runs). That is a separate effort with its own plan: see the [phase 3 handoff](superpowers/notes/2026-11-16-phase-3-handoff.md). Core changes there move the golden files for both apps.

## Out of scope on purpose

No store listing, Play or App Store account, EAS build, push notification, backend or analytics was set up, and none is needed to run, test or distribute the app to testers. Never commit keystores, service account keys or tokens.
