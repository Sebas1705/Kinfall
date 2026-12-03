// The console contract of the two station screens, proved on worst-case states (station-fixtures.ts): the app itself
// picks the console at 640x360 and 360x640 at 100% and 130% text (asserted literally, never derived from the
// budgets, so a budget set too high fails here), and at its own threshold for 100%, 130% and 150% text the whole
// plan and the whole report fit.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { MIN_BUDGET, MIN_HEIGHT_PX } from '../../../../packages/core/src/layout/spec';
import { setLanguage, setTextSize } from './run-helpers';
import { FIXTURES, openStationFixture } from './station-fixtures';
import type { Fixture } from './station-fixtures';
import { endShiftAndWait, expectStationFits } from './station-helpers';

type Screen = 'station' | 'shift';
const app = (page: Page) => page.locator('#app');

async function prepare(page: Page, fixture: Fixture, screen: Screen, lang: 'en' | 'es', size: number): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1000, height: 900 });
  await openStationFixture(page, fixture);
  await setLanguage(page, lang);
  await setTextSize(page, size);
  if (screen === 'shift') await endShiftAndWait(page);
}

async function resize(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => document.querySelectorAll('.screen-rail, .screen-primary, .shift-ticks, #screens').forEach((el) => (el.scrollTop = 0)));
  await expect(app(page)).toHaveAttribute('data-orientation', width > height ? 'landscape' : 'portrait');
}

/** The windows to prove: the phones literally (100% and 130%), and the shortest console window of each width. */
function windows(screen: Screen, size: number): [number, number][] {
  const at = (budget: number): number => Math.max(MIN_HEIGHT_PX, Math.ceil((budget * size) / 100));
  const out: [number, number][] = [
    [640, at(MIN_BUDGET[screen].landscape)],
    [914, at(MIN_BUDGET[screen].landscape)],
    [360, at(MIN_BUDGET[screen].portrait)],
    [320, at(MIN_BUDGET[screen].portrait)],
  ];
  if (size <= 130) out.unshift([640, 360], [360, 640]);
  return out;
}

for (const fixture of FIXTURES) {
  for (const screen of ['station', 'shift'] as const) {
    for (const lang of ['en', 'es'] as const) {
      for (const size of [100, 130, 150]) {
        test(`${fixture} ${screen} ${lang} text ${size}%: a console that fits`, async ({ page }, info) => {
          test.skip(info.project.name !== 'chromium', 'sets its own windows');
          await prepare(page, fixture, screen, lang, size);
          const problems: string[] = [];
          for (const [width, height] of windows(screen, size)) {
            const where = `${fixture} ${screen} ${lang} ${size}% ${width}x${height}`;
            await resize(page, width, height);
            await expect(app(page), where).toHaveAttribute('data-mode', 'console');
            try {
              await expectStationFits(page, screen, where);
            } catch (e) {
              problems.push(`${where}: ${(e as Error).message.replace(/\u001b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').slice(0, 400)}`);
            }
          }
          expect(problems).toEqual([]);
        });
      }
    }
  }
}

// The ratio is one number per orientation, so 150% text at budget x 1.5 may be at most 414 (landscape) and 738
// (portrait) tall: asserted literally as well, so loosening a budget cannot buy the 150% proof.
for (const screen of ['station', 'shift'] as const) {
  test(`${screen}: text 150% is a console at 640x414 and 360x738`, async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'sets its own windows');
    await prepare(page, 'late', screen, 'es', 150);
    for (const [width, height] of [[640, 414], [360, 738]] as const) {
      await resize(page, width, height);
      await expect(app(page), `${width}x${height}`).toHaveAttribute('data-mode', 'console');
      await expectStationFits(page, screen, `late ${screen} es 150% ${width}x${height}`);
    }
  });
}

// What leaves the cell face stays available: in the cell's accessible name and the details sheet. A damaged or
// offline module is still told apart on the face without colour.
test('compact cells keep level, health and crew in the name and the details, and mark damaged and offline modules', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'sets its own window');
  await prepare(page, 'late', 'station', 'es', 100);
  await resize(page, 640, 360);
  await expect(app(page)).toHaveAttribute('data-mode', 'console');
  const cell = (slot: number) => page.locator(`#screen-station [data-slot="${slot}"]`);
  await expect(cell(0).locator('.cell-meta').first()).toBeHidden();
  await expect(cell(0)).toHaveAttribute('aria-label', /Reactor nivel 3, 100%, 1\/1 tripulantes/);
  // Slot 11 is damaged (45%), slot 16 offline, slot 0 healthy.
  await expect(cell(0).locator('.cell-mark')).toHaveCount(0);
  await expect(cell(11).locator('.cell-mark')).toBeVisible();
  await expect(cell(11).locator('.cell-mark')).toContainText('!');
  await expect(cell(16).locator('.cell-mark')).toBeVisible();
  await expect(cell(16).locator('.cell-mark')).toContainText('×');
  await expect(cell(16)).toHaveCSS('border-top-style', 'dashed');
  await expect(cell(16)).toHaveAttribute('aria-label', /nivel 3, averiado/);
  await cell(11).click();
  const label = (await cell(11).getAttribute('aria-label'))!;
  const button = (await page.locator('#screen-station .sheet-store').getAttribute('data-sheet-button'))!;
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.locator('[role="dialog"]')).toContainText(label);
});

// Compaction is only for small console regions: a roomy window keeps level, health and crew on the cell face, and
// the full face fits too, also just above the size where it comes back (30rem square).
test('a roomy console keeps the full cell face, and it fits', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'sets its own windows');
  await prepare(page, 'late', 'station', 'es', 100);
  for (const [width, height] of [[780, 580], [520, 760], [600, 800], [1280, 800]] as const) {
    await resize(page, width, height);
    await expect(app(page)).toHaveAttribute('data-mode', 'console');
    await expect(page.locator('#screen-station [data-slot="0"] .cell-meta').first(), `${width}x${height}`).toBeVisible();
    await expectStationFits(page, 'station', `late station es 100% ${width}x${height}`);
  }
});

// Continue keeps its word whole in the two-column portrait band.
test('shift: Continue spans the portrait rail, on one line at 150% text', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'sets its own window');
  await prepare(page, 'late', 'shift', 'es', 150);
  await resize(page, 320, 738);
  await expect(app(page)).toHaveAttribute('data-mode', 'console');
  const widths = await page.evaluate(() => {
    const rail = document.querySelector('#screen-shift .screen-rail')!.getBoundingClientRect().width;
    const go = document.querySelector('#screen-shift [data-action="continue"]')!.getBoundingClientRect();
    return { rail, button: go.width, height: go.height };
  });
  expect(widths.button).toBeGreaterThan(widths.rail - 2);
  expect(widths.height).toBeLessThan(80);
});

// Console ticks keep the resource values and the offline line apart.
for (const [width, height] of [[640, 360], [360, 640]] as const) {
  test(`shift ticks with offline modules keep their lines apart (${width}x${height})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'sets its own window');
    await prepare(page, 'blackout', 'shift', 'es', 100);
    await resize(page, width, height);
    await expect(app(page)).toHaveAttribute('data-mode', 'console');
    const joined = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('#screen-shift .shift-tick')].flatMap((tick) => {
        const lines = [...tick.querySelectorAll<HTMLElement>('.shift-tick-line')];
        if (lines.length < 2) return [`one line only: ${tick.textContent}`];
        const first = lines[0]!.getBoundingClientRect();
        const second = lines[1]!.getBoundingClientRect();
        return second.top >= first.bottom - 1 || first.top >= second.bottom - 1 ? [] : [`lines share a row: ${tick.innerText}`];
      }),
    );
    expect(joined).toEqual([]);
  });
}

// The offline modules are named once, in the summary; each tick carries only how many are offline.
test('a blackout report names the offline modules once and counts them per tick', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one browser is enough');
  await prepare(page, 'blackout', 'shift', 'en', 100);
  for (const tick of await page.locator('#screen-shift .shift-tick').all()) await expect(tick).not.toContainText('Life support');
  await expect(page.locator('#screen-shift .shift-tick').first()).toContainText('Offline: 20');
  const summary = page.locator('#screen-shift .shift-summary:visible');
  await expect(summary).toContainText('Offline modules:');
  await expect(summary).toContainText('Life support');
});

// The shift rail never squeezes Continue below its label, however long the summary beside it is.
for (const fixture of ['t1full', 'crewlost'] as const) {
  test(`shift ${fixture}: Continue keeps its size in the landscape rail at 150% text`, async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'sets its own window');
    await prepare(page, fixture, 'shift', 'es', 150);
    await resize(page, 640, 503);
    await expect(app(page)).toHaveAttribute('data-mode', 'console');
    const go = page.locator('#screen-shift [data-action="continue"]');
    await expect(go).toBeInViewport({ ratio: 1 });
    const m = await go.evaluate((b) => ({ scroll: b.scrollHeight, client: b.clientHeight }));
    expect(m.scroll).toBeLessThanOrEqual(m.client + 1);
  });
}
