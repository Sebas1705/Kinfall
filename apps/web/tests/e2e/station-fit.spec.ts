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

// The abandon question opens at the end of the rail: it has to fit the same consoles, and its two buttons be reachable.
for (const fixture of ['fresh', 'late'] as const) {
  for (const lang of ['en', 'es'] as const) {
    for (const size of [100, 130]) {
      test(`${fixture} station ${lang} text ${size}%: the abandon question fits`, async ({ page }, info) => {
        test.skip(info.project.name !== 'chromium', 'sets its own windows');
        await prepare(page, fixture, 'station', lang, size);
        for (const [width, height] of windows('station', size)) {
          const where = `${fixture} abandon ${lang} ${size}% ${width}x${height}`;
          await resize(page, width, height);
          await page.locator('#screen-station [data-action="abandon"]').click();
          await expect(page.locator('[data-action="abandon-no"]'), where).toBeFocused();
          await expect(page.locator('[data-action="abandon-no"]'), where).toBeInViewport({ ratio: 0.99 }); // scroll offsets are whole pixels
          // Focusing the question scrolled the rail's list; the proof reads the plan with the rail at its top.
          await page.evaluate(() => document.querySelectorAll('.screen-rail, #screens').forEach((el) => (el.scrollTop = 0)));
          await expectStationFits(page, 'station', where);
          await page.locator('[data-action="abandon-no"]').click();
        }
      });
    }
  }
}

// Whatever the window, the destructive button never opens where "Abandon campaign" was (a second tap lands there).
const PHONE_AND_DESKTOP = [
  [320, 640], [360, 480], [360, 640], [360, 740], [390, 844], [412, 915], [480, 800], [520, 700], [600, 900],
  [768, 1024], [800, 1280], [640, 300], [640, 360], [914, 412], [1280, 800], [1920, 1080],
] as const;
for (const lang of ['en', 'es'] as const) {
  for (const size of [100, 130]) {
    test(`station ${lang} text ${size}%: the yes of the abandon question opens clear of its trigger`, async ({ page }, info) => {
      test.skip(info.project.name !== 'chromium', 'sets its own windows');
      test.setTimeout(180_000);
      const bad: string[] = [];
      for (const fixture of ['fresh', 'late'] as const) {
        await prepare(page, fixture, 'station', lang, size);
        for (const selected of [false, true]) {
          if (selected) await page.locator('#screen-station [data-slot="2"]').click();
          for (const [width, height] of PHONE_AND_DESKTOP) {
            await resize(page, width, height);
            const trigger = page.locator('#screen-station [data-action="abandon"]');
            await trigger.scrollIntoViewIfNeeded();
            const spot = (await trigger.boundingBox())!;
            await trigger.click();
            const yes = (await page.locator('[data-action="abandon-yes"]').boundingBox())!;
            const clear = yes.y >= spot.y + spot.height || yes.y + yes.height <= spot.y || yes.x >= spot.x + spot.width || yes.x + yes.width <= spot.x;
            const where = `${fixture}${selected ? ' selected' : ''} ${width}x${height}`;
            if (!clear) bad.push(`${where}: yes ${Math.round(yes.y)}+${Math.round(yes.height)} over trigger ${Math.round(spot.y)}+${Math.round(spot.height)}`);
            await expect(page.locator('[data-action="abandon-no"]'), where).toBeFocused();
            await expect(page.locator('[data-action="abandon-no"]'), where).toBeInViewport({ ratio: 0.99 });
            await page.locator('[data-action="abandon-no"]').click();
          }
        }
      }
      expect(bad).toEqual([]);
    });
  }
}

// With a slot selected the rail also holds its line and its orders: the plan still fits.
for (const lang of ['en', 'es'] as const) {
  for (const size of [100, 130]) {
    test(`station ${lang} text ${size}%: fits with an unstaffed module selected`, async ({ page }, info) => {
      test.skip(info.project.name !== 'chromium', 'sets its own windows');
      for (const fixture of ['fresh', 'late'] as const) {
        await prepare(page, fixture, 'station', lang, size);
        // Slot 6 of the late station is a life support with nobody in it; slot 2 of the fresh one too.
        await page.locator(`#screen-station [data-slot="${fixture === 'late' ? 6 : 2}"]`).click();
        for (const [width, height] of windows('station', size)) {
          await resize(page, width, height);
          await expect(app(page)).toHaveAttribute('data-mode', 'console');
          await expectStationFits(page, 'station', `${fixture} selected ${lang} ${size}% ${width}x${height}`);
        }
      }
    });
  }
}

// A portrait phone: the plan takes what it needs and the orders get the rest, so the selected slot's orders are in view.
for (const lang of ['en', 'es'] as const) {
  for (const size of [100, 130]) {
    test(`station ${lang} text ${size}%: on a portrait phone the rail fills the space under the plan`, async ({ page }, info) => {
      test.skip(info.project.name !== 'chromium', 'sets its own window');
      await prepare(page, 'fresh', 'station', lang, size);
      await resize(page, 360, 640);
      await page.locator('#screen-station [data-slot="2"]').click();
      const m = await page.evaluate(() => {
        const box = (q: string) => document.querySelector(`#screen-station ${q}`)!.getBoundingClientRect();
        const primary = document.querySelector('#screen-station .screen-primary')!;
        const last = primary.lastElementChild!.getBoundingClientRect();
        return {
          blank: box('.screen-primary').bottom - last.bottom,
          rail: box('.screen-rail').height,
          floor: Math.max(parseFloat(getComputedStyle(document.documentElement).fontSize) * 6.5, innerHeight * 0.16),
          first: box('.station-slot-orders button').bottom - box('.screen-rail').bottom,
        };
      });
      expect(m.blank, 'blank space under the grid').toBeLessThan(8);
      expect(m.rail).toBeGreaterThanOrEqual(m.floor - 1);
      expect(m.first, 'the first order of the selected slot is in view without scrolling').toBeLessThanOrEqual(0.5);
      if (size === 100) expect(m.rail).toBeGreaterThan(180);
    });
  }
}

// Wide or tall portrait windows, where the plan keeps its full cell face.
test('station: tall and short portrait windows fit', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'sets its own windows');
  await prepare(page, 'late', 'station', 'es', 100);
  for (const [width, height] of [[481, 492], [500, 540], [520, 700], [600, 800], [800, 1280], [412, 915], [480, 600], [480, 599]] as const) {
    await resize(page, width, height);
    await expect(app(page)).toHaveAttribute('data-mode', 'console');
    await expectStationFits(page, 'station', `late station es 100% ${width}x${height}`);
  }
  await setTextSize(page, 80);
  for (const [width, height] of [[412, 600], [480, 600], [480, 915]] as const) {
    await resize(page, width, height);
    await expect(app(page)).toHaveAttribute('data-mode', 'console');
    await expectStationFits(page, 'station', `late station es 80% ${width}x${height}`);
  }
});
