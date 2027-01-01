import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { MIN_BUDGET, MIN_HEIGHT_PX } from '../../../../packages/core/src/layout/spec';
import { answerYes, setLanguage, setTextSize } from './run-helpers';
import { endShiftAndWait, expectStationFits, STATION_SAVE_KEY, TAGS } from './station-helpers';

const DAILY_KEY = 'kinfall.station.daily.v1';
const station = (page: Page) => page.locator('#screen-station');
const heading = (page: Page) => page.locator('#screen-station h2');
const card = (page: Page) => page.locator('#screen-end .daily-card');
const action = (page: Page, name: string) => page.locator(`[data-action="${name}"]:visible`);
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

/** The station on a fixed day, so the code, the card and the attempt number are known. */
async function open(page: Page, lang: 'en' | 'es' = 'en'): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
  await page.goto('/?game=simulator');
  await expect(station(page).locator('[role="grid"]')).toBeVisible();
  if (lang === 'es') await setLanguage(page, 'es');
}

async function openPanel(page: Page): Promise<void> {
  await action(page, 'daily-open').click();
  await expect(station(page).locator('.daily-code input')).toBeVisible();
}

async function nextShift(page: Page): Promise<void> {
  await endShiftAndWait(page);
  await action(page, 'continue').click();
}

/** Ends shift after shift until the daily is over. */
async function playOut(page: Page): Promise<void> {
  for (let i = 0; i < 12; i++) {
    if (await page.locator('#screen-end').isVisible()) return;
    await nextShift(page);
  }
  await expect(card(page)).toBeVisible();
}

async function enterCode(page: Page, code: string): Promise<void> {
  await station(page).locator('.daily-code input').fill(code);
  await station(page).locator('.daily-code input').press('Enter');
}

test('daily: play today, finish, share the code, and the campaign is as it was', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one project is enough for the flow');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  const campaign = await stored(page, STATION_SAVE_KEY);
  await openPanel(page);
  await expect(heading(page)).toBeFocused();
  await expect(station(page).locator('.station-status')).toHaveText('Today: 2026-12-10');
  await expect(action(page, 'daily-continue')).toHaveCount(0);
  await action(page, 'daily-play').click();
  await expect(heading(page)).toHaveText('Daily · 2026-12-10');
  await expect(action(page, 'abandon')).toHaveCount(0);
  await endShiftAndWait(page);
  await expect(page.locator('#screen-shift h2')).toContainText('Daily · 2026-12-10');
  await action(page, 'continue').click();
  await playOut(page);

  await expect(card(page)).toContainText('Kinfall · Station · 2026-12-10 · attempt 1');
  await expect(card(page)).toContainText('Code: KF-S1-20261210');
  await action(page, 'card-copy').click();
  await expect(page.locator('#screen-end .daily-feedback')).toHaveText('Result copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText().then((t) => t.replace(/\r/g, '')))).toBe(await card(page).textContent());

  await action(page, 'daily-retry').click();
  await expect(heading(page)).toHaveText('Daily · 2026-12-10');
  await playOut(page);
  await expect(card(page)).toContainText('attempt 2');

  await action(page, 'daily-back').click();
  await expect(station(page).locator('.station-status')).toContainText('Shift 1 of');
  await expect(heading(page)).toHaveText('Station');
  await expect(heading(page)).toBeFocused();
  expect(await stored(page, STATION_SAVE_KEY)).toBe(campaign);

  // The finished attempt can be reopened, also after a reload.
  await page.reload();
  await expect(station(page).locator('[role="grid"]')).toBeVisible();
  await openPanel(page);
  await action(page, 'daily-last').click();
  await expect(card(page)).toContainText('attempt 2');
});

test('daily: an unfinished attempt is continued, and replacing it asks first', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one project is enough for the flow');
  await open(page);
  await openPanel(page);
  await action(page, 'daily-play').click();
  await nextShift(page);
  await action(page, 'daily-back').click();
  await openPanel(page);
  await action(page, 'daily-continue').click();
  await expect(station(page).locator('.station-status')).toContainText('Shift 2 of 12');

  await action(page, 'daily-back').click();
  await openPanel(page);
  await action(page, 'daily-play').click();
  await action(page, 'daily-no').click();
  await expect(action(page, 'daily-play')).toBeFocused();
  await enterCode(page, 'KF-S1-20261205');
  await answerYes(action(page, 'daily-yes'));
  await expect(heading(page)).toHaveText('Daily · 2026-12-05');
  await expect(station(page).locator('.station-status')).toContainText('Shift 1 of 12');
});

test('daily: a refused code says why and changes nothing', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one project is enough for the flow');
  await open(page, 'es');
  await openPanel(page);
  for (const [code, message] of [
    ['hola', 'Eso no es un código de estación.'],
    ['KF-S1-20261211', 'Ese día aún no ha llegado.'],
    ['KF-S2-20261210', 'Ese código es de otra versión del juego.'],
  ] as const) {
    await enterCode(page, code);
    await expect(station(page).locator('#daily-error')).toHaveText(message);
    await expect(page.locator('[data-announcer]')).toHaveText(message);
  }
  expect(await stored(page, DAILY_KEY)).toBeNull();
  await enterCode(page, '  kf-s1-20261210 ');
  await expect(heading(page)).toHaveText('Reto diario · 2026-12-10');
});

test('daily: a damaged daily save is reported, and leaving keeps it and the campaign', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one project is enough for the flow');
  await open(page);
  await page.evaluate((k) => localStorage.setItem(k, 'junk'), DAILY_KEY);
  await openPanel(page);
  await action(page, 'daily-play').click();
  await expect(station(page)).toContainText('The saved station could not be read.');
  await action(page, 'daily-back').click();
  await expect(station(page).locator('[role="grid"]')).toBeVisible();
  expect(await stored(page, DAILY_KEY)).toBe('junk');
});

test('daily: the campaign keeps its "not saved" warning after a visit to the panel', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'one project is enough for the flow');
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error('quota');
    };
  });
  await open(page);
  const warning = page.locator('#save-warning .save-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('Could not save your station');
  await openPanel(page);
  await expect(warning).toBeHidden();
  await action(page, 'daily-back').click();
  await expect(warning).toBeVisible();
  await expect(warning).toContainText('Could not save your station');
});

for (const lang of ['en', 'es'] as const) {
  test(`daily panel and end screen ${lang}: no accessibility violations`, async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, lang);
    await openPanel(page);
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
    await action(page, 'daily-play').click();
    await playOut(page);
    expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
  });
}

/** The primary region shows everything and every rail button can be reached. */
async function expectShown(page: Page, screen: 'station' | 'end', where: string): Promise<void> {
  // Let the layout driver and the CSS settle after a resize.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const bad = await page.evaluate((s) => {
    const root = document.querySelector<HTMLElement>(`#screen-${s}`)!;
    const primary = root.querySelector<HTMLElement>('.screen-primary')!;
    const out: string[] = [];
    const doc = document.scrollingElement!;
    if (doc.scrollHeight > innerHeight + 0.5 || doc.scrollWidth > innerWidth + 0.5) out.push('page scrolls');
    if (primary.scrollHeight > primary.clientHeight + 1) out.push(`primary scrolls ${primary.scrollHeight} > ${primary.clientHeight}`);
    if (primary.scrollWidth > primary.clientWidth + 1) out.push('primary scrolls sideways');
    return out;
  }, screen);
  expect(bad, where).toEqual([]);
  for (const b of await page.locator(`#screen-${screen} .screen-rail button:visible`).all()) {
    await b.scrollIntoViewIfNeeded();
    await expect(b, where).toBeInViewport({ ratio: 1 });
  }
}

for (const lang of ['en', 'es'] as const) {
  for (const size of [100, 150]) {
    test(`daily ${lang} text ${size}%: panel, plan, report and end fit their consoles`, async ({ page }, info) => {
      test.skip(info.project.name !== 'chromium', 'sets its own windows');
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1000, height: 900 });
      await open(page, lang);
      await setTextSize(page, size);
      const windows = async (screen: 'station' | 'shift' | 'end', check: (where: string) => Promise<void>) => {
        for (const [width, side] of [[640, 'landscape'], [914, 'landscape'], [360, 'portrait'], [320, 'portrait']] as const) {
          const height = Math.max(MIN_HEIGHT_PX, Math.ceil((MIN_BUDGET[screen][side] * size) / 100));
          await page.setViewportSize({ width, height });
          await page.evaluate(() => document.querySelectorAll('.screen-rail, .screen-primary, #screens').forEach((el) => (el.scrollTop = 0)));
          const where = `${screen} ${lang} ${size}% ${width}x${height}`;
          await expect(page.locator('#app'), where).toHaveAttribute('data-mode', 'console');
          await check(where);
        }
        await page.setViewportSize({ width: 1000, height: 900 });
      };
      await openPanel(page);
      await windows('station', (w) => expectShown(page, 'station', w));
      await action(page, 'daily-play').click();
      await windows('station', (w) => expectStationFits(page, 'station', w));
      await action(page, 'end-shift').click();
      await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 8000 });
      await windows('shift', (w) => expectStationFits(page, 'shift', w));
      await action(page, 'continue').click();
      await playOut(page);
      await windows('end', (w) => expectShown(page, 'end', w));
    });
  }
}
