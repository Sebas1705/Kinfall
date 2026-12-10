# AGENTS.md

## What this is
Kinfall: a deterministic TypeScript game engine plus a creature roguelike, with a browser app and an Expo / React Native app on one shared core. Android id `es.sebas1705.kinfall`. npm workspaces monorepo.

## Layout
- `packages/core` (`@kinfall/core`): `src/{sim,content,art,platform,models,games,layout}`, tests, golden files, owner scripts. Consumed as TS source, no build step (`@kinfall/core/sim/run/run`).
- `apps/web` (`@kinfall/web`): Vite + Pixi + DOM; unit tests, Playwright specs in `tests/e2e`.
- `apps/mobile` (`@kinfall/mobile`): Expo SDK 58; Jest in `__tests__`, Maestro flows in `.maestro`.
- `scripts/` (distribution, icons), `docs/` (ADRs, distribution, owner steps, specs, plans). Read `README.md` and `apps/mobile/README.md` first.

## Commands (repo root; CI uses Node 24)
```sh
npm ci                                   # install, as CI does
npm run dev                              # web dev server
npm run typecheck                        # root config and every workspace
npm test                                 # Vitest: core and web
npm run test:mobile                      # Jest (CI: npm run test:mobile -- --ci)
npm run typecheck -w @kinfall/mobile
npm run build && npm run size            # web build, then size budget
npm run test:e2e                         # Playwright, port 5199; locally uses Microsoft Edge
npm run golden:update && npm run golden:runs && git diff --exit-code -- packages/core/tests/golden
```
No lint script exists in any `package.json`; `typecheck` is the static check.
CI Android debug build (JDK 21): in `apps/mobile`, `npx expo prebuild --platform android --no-install`, then `cd android && ./gradlew assembleDebug -PreactNativeArchitectures=x86_64`. Prebuild rewrites the `android` script in `apps/mobile/package.json`: revert it.

## Conventions
- Everything in the repo is in English; UI strings exist in English and Spanish.
- Core `src` is platform-neutral (runs on Node, browsers, Hermes): no DOM or Node globals, no `console`, no `structuredClone` (use `src/sim/clone.ts`). Add an interface in core and implement it in the app.
- Simulation is deterministic and integer-only, with randomness from its seeded generator. A moved golden means changed behaviour: regenerate, review, commit with the change and say why. Never update goldens to hide a cross-engine failure.
- Scene art has its own golden (`npm run golden:art`); it uses a cosmetic RNG, never the simulation's.
- Keep storage keys `webgames.run.v1`, `webgames.lang`, `webgames.textSize` (renaming orphans saves).
- Keep Expo, React Native and React versions pinned. Native changes go in `apps/mobile/plugins/`; never commit `android/` or `ios/`.
- UI is accessible (WCAG 2.2 AA specs, 44px web / 48dp mobile targets, reduced motion) and the run screens avoid page scroll.
- Git: conventional-commit subjects (`feat:`, `fix:`, `ci:`, `docs:`, `chore:`), owner's configured identity, no `Co-Authored-By` or other trailers. Accepted ADRs are not rewritten: add a new one.

## Do not
- Do not commit, push, open or merge PRs, or switch branches unless asked. Check `git status` first: other sessions may share this working tree.
- Do not release: no `vX.Y.Z` tags (a pushed tag uploads a build to testers), no `distribute-android.yml` runs, no `scripts/distribute-android.sh` (even `--dry-run` loads signing secrets from Doppler).
- Do not touch secrets: Doppler `kinfall/prd`, the keystore, service account keys, `DOPPLER_TOKEN`. Never print or commit them.
- Never attach an APK to a GitHub Release or share it outside Firebase App Distribution (group `testers`).
- Owner only: adding testers, keystore backup/rotation, real-device checks, release decisions, store listing (`docs/owner-steps.md`).
- Do not claim device, TalkBack/VoiceOver or Maestro checks that were not run.

## Stale docs
`README.md` and `docs/` say there is no GitHub remote; `origin` is `github.com/Sebas1705/Kinfall`, so treat CI and the tag trigger as live.

_Written from the files; no install, build or test was run._
