// The edges of the station and shift budgets (packages/core/src/layout/spec.ts), for a plan with and without a
// forecast: the shortest console window fits, a window one step under it falls back and stays reachable by
// scrolling. The worst-case states and the phone contract are proved in station-fit.spec.ts.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { MIN_BUDGET, MIN_HEIGHT_PX } from '../../../../packages/core/src/layout/spec';
import { setLanguage, setTextSize } from './run-helpers';
import { endShiftAndWait, expectStationFits, expectStationReachable, openStationWithForecast } from './station-helpers';

type Screen = 'station' | 'shift';
const app = (page: Page) => page.locator('#app');

async function prepare(page: Page, screen: Screen, lang: 'en' | 'es', size: number, forecast: boolean): Promise<void> {
  await page.setViewportSize({ width: 1000, height: 900 });
  await openStationWithForecast(page, forecast);
  await setLanguage(page, lang);
  await setTextSize(page, size);
  if (screen === 'shift') await endShiftAndWait(page);
}

async function resize(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  // Earlier reachability checks leave the scrollable regions scrolled.
  await page.evaluate(() => document.querySelectorAll('.screen-rail, .screen-primary, #screens').forEach((el) => (el.scrollTop = 0)));
  await expect(app(page)).toHaveAttribute('data-orientation', width > height ? 'landscape' : 'portrait');
}

const windows = [
  { name: '640 wide landscape', width: 640, landscape: true },
  { name: '914 wide landscape', width: 914, landscape: true },
  { name: '360 wide portrait', width: 360, landscape: false },
  { name: '320 wide portrait', width: 320, landscape: false },
] as const;

for (const screen of ['station', 'shift'] as const) {
  for (const lang of ['en', 'es'] as const) {
    for (const size of [100, 130, 150]) {
      test(`${screen} ${lang} text ${size}%: a window at the budget is a console and fits, one under it falls back and is reachable`, async ({ page }, info) => {
        test.skip(info.project.name !== 'chromium', 'sets its own windows');
        test.setTimeout(120_000);
        const scale = size / 100;
        for (const forecast of [true, false]) {
          await prepare(page, screen, lang, size, forecast);
          for (const win of windows) {
            const budget = MIN_BUDGET[screen][win.landscape ? 'landscape' : 'portrait'];
            const at = Math.max(MIN_HEIGHT_PX, Math.ceil(budget * scale));
            const where = `${screen} ${lang} ${size}% forecast=${forecast} ${win.name} at ${win.width}x${at}`;
            await resize(page, win.width, at);
            await expect(app(page), where).toHaveAttribute('data-mode', 'console');
            await expectStationFits(page, screen, where);
            const under = at === MIN_HEIGHT_PX ? at - 1 : at - Math.ceil(scale);
            await resize(page, win.width, under);
            await expect(app(page), `${where} (under)`).toHaveAttribute('data-mode', 'fallback');
            await expectStationReachable(page, screen, `${where} (under, ${under})`);
          }
        }
      });
    }
  }
}

// In the fallback (a window under the budget, or a phone at 150% text) the station's rail stays pinned but compact, so the plan is not squeezed
// into a sliver: at 100% part of the grid shows without scrolling, and End shift stays in view everywhere (at 150% no
// whole cell fits above the rail, so only End shift is asserted there).
const visibleCells = (page: Page) =>
  page.evaluate(() => {
    const rail = document.querySelector('#screen-station .screen-rail')!.getBoundingClientRect();
    return [...document.querySelectorAll('#screen-station .station-cell')].filter((c) => c.getBoundingClientRect().bottom <= rail.top + 0.5).length;
  });
for (const win of [
  { name: '360x480', width: 360, height: 480, size: 100, atLeast: 5 },
  { name: '640x300', width: 640, height: 300, size: 100, atLeast: 5 },
  { name: '360x640', width: 360, height: 640, size: 150, atLeast: null },
  { name: '640x360', width: 640, height: 360, size: 150, atLeast: null },
] as const) {
  for (const lang of ['en', 'es'] as const) {
    test(`station fallback ${win.name} ${lang} text ${win.size}%: End shift stays whole in the pinned rail`, async ({ page }, info) => {
      test.skip(info.project.name !== 'chromium', 'sets its own window');
      await prepare(page, 'station', lang, win.size, true);
      await resize(page, win.width, win.height);
      await expect(app(page)).toHaveAttribute('data-mode', 'fallback');
      if (win.atLeast !== null) expect(await visibleCells(page)).toBeGreaterThanOrEqual(win.atLeast);
      await expect(page.locator('#screen-station [data-action="end-shift"]')).toBeInViewport({ ratio: 1 });
    });
  }
}

// Every local project at its own window: all of them are consoles at 100% text.
for (const screen of ['station', 'shift'] as const) {
  test(`${screen} is a console that fits at the project window`, async ({ page }) => {
    await openStationWithForecast(page, true);
    if (screen === 'shift') await endShiftAndWait(page);
    await expect(app(page)).toHaveAttribute('data-mode', 'console');
    await expectStationFits(page, screen, 'project window');
  });
}

test('station: targets are at least 44 px', async ({ page }) => {
  await openStationWithForecast(page, true);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#screen-station button, #screen-station [role="gridcell"]')]
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => ({ id: el.getAttribute('data-slot') ?? el.textContent, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width < 43.5 || r.height < 43.5)
      .map(({ id, r }) => `${id} ${r.width.toFixed(1)}x${r.height.toFixed(1)}`),
  );
  expect(small).toEqual([]);
});
