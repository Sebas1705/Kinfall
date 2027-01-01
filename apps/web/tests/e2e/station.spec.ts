import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { answerYes, setLanguage, tabTo } from './run-helpers';
import { openStationWithForecast, STATION_SAVE_KEY } from './station-helpers';

const grid = (page: Page) => page.locator('#screen-station [role="grid"]');
const cells = (page: Page) => page.locator('#screen-station [role="gridcell"]');
const heading = (page: Page) => page.locator('#screen-station h2');
const ordersLeft = (page: Page) => page.locator('#screen-station .station-orders');
const endShift = (page: Page) => page.locator('[data-action="end-shift"]');
const cont = (page: Page) => page.locator('[data-action="continue"]');
const saved = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STATION_SAVE_KEY);

async function openStation(page: Page, lang: 'en' | 'es' = 'en'): Promise<void> {
  await page.goto('/?game=simulator');
  await expect(grid(page)).toBeVisible();
  if (lang === 'es') await setLanguage(page, 'es');
}

/** Tab to the grid (one tab stop), then the arrows to the first empty slot, as a keyboard player would. */
export async function arrowToEmptySlot(page: Page): Promise<void> {
  await tabTo(page, page.locator('#screen-station [role="gridcell"][tabindex="0"]'));
  const target = Number(await page.locator('#screen-station [role="gridcell"][data-state="empty"]').first().getAttribute('data-slot'));
  for (let i = 0; i < 20; i++) {
    const at = Number(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.slot));
    if (at === target) return;
    const row = (n: number) => Math.floor(n / 5);
    await page.keyboard.press(row(at) < row(target) ? 'ArrowDown' : row(at) > row(target) ? 'ArrowUp' : at < target ? 'ArrowRight' : 'ArrowLeft');
  }
  throw new Error('could not arrow to the empty slot');
}

/** Builds a Docking bay in the first empty slot with the keyboard only. */
async function buildDockingByKeyboard(page: Page): Promise<void> {
  await arrowToEmptySlot(page);
  await page.keyboard.press('Enter');
  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toBeVisible();
  const docking = dialog.locator('button[data-module="docking"]');
  await tabTo(page, docking);
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
}

test('station keyboard flow: plan, build, End shift, report, Continue, reload resumes at shift 2', async ({ page }) => {
  await openStation(page);
  await expect(cells(page)).toHaveCount(20);
  // Tier 1: 8 slots are open (the plan's first row of modules and the empty ones), 12 are locked.
  await expect(page.locator('#screen-station [role="gridcell"][aria-disabled="true"]')).toHaveCount(12);
  await expect(page.locator('#screen-station .station-status')).toContainText('Shift 1 of');
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');
  await expect(heading(page)).toBeFocused();

  // Build a Docking bay with the keyboard only: one order is spent.
  await buildDockingByKeyboard(page);
  await expect(ordersLeft(page)).toHaveText('Orders left: 3');
  await expect(page.locator('#screen-station [role="gridcell"]', { hasText: 'Docking bay' })).toHaveCount(1);
  // The accepted order is announced.
  await expect(page.locator('[data-announcer]')).toHaveText('Build Docking bay (45 cr) done. Orders left: 3');

  // End shift: six ticks, then the report with Continue.
  await tabTo(page, endShift(page));
  await page.keyboard.press('Enter');
  await expect(cont(page)).toBeFocused();
  await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 8000 });
  await expect(page.locator('#screen-shift .shift-summary:visible')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(grid(page)).toBeVisible();
  await expect(page.locator('#screen-station .station-status')).toContainText('Shift 2 of');
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');

  // Reload resumes at shift 2 with the order budget reset and the built module still there.
  await page.reload();
  await expect(grid(page)).toBeVisible();
  await expect(page.locator('#screen-station .station-status')).toContainText('Shift 2 of');
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');
  await expect(page.locator('#screen-station [role="gridcell"]', { hasText: 'Docking bay' })).toHaveCount(1);
});

test('station: a rejected order is announced and spends nothing', async ({ page }) => {
  await openStation(page);
  const recruit = page.locator('#screen-station .station-order', { hasText: 'Recruit' }).first();
  await expect(recruit).toHaveAttribute('aria-disabled', 'true');
  await tabTo(page, recruit);
  await expect(recruit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-announcer]')).toHaveText('Recruiting needs a working docking bay.');
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');
});

test('station: the language switch re-renders every visible string', async ({ page }) => {
  await openStation(page);
  await buildDockingByKeyboard(page);
  await setLanguage(page, 'es');
  await expect(heading(page)).toHaveText('Estación');
  await expect(ordersLeft(page)).toHaveText('Órdenes restantes: 3');
  await expect(endShift(page)).toHaveText('Terminar turno');
  await expect(page.locator('#screen-station .station-status')).toContainText('Turno 1 de');
  await expect(page.locator('#screen-station [role="gridcell"]', { hasText: 'Muelle' })).toHaveCount(1);
  // Nothing English is left in the screen (the module, slot state and order words are all translated).
  const text = (await page.locator('#screen-station').innerText()).replace(/­/g, '');
  for (const word of ['Orders left', 'End shift', 'locked', 'empty', 'Docking bay', 'Station orders', 'Recruit ']) {
    expect(text, `English "${word}" left in the Spanish screen`).not.toContain(word);
  }
  await setLanguage(page, 'en');
  await expect(heading(page)).toHaveText('Station');
  await expect(ordersLeft(page)).toHaveText('Orders left: 3');
});

test('station: a do-nothing campaign reaches the end screen and a new run starts again', async ({ page }) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStation(page);
  const end = page.locator('#screen-end');
  for (let i = 0; i < 60 && !(await end.isVisible()); i++) {
    await endShift(page).click();
    await expect(cont(page)).toBeVisible();
    await expect(page.locator('.shift-tick')).toHaveCount(6);
    await cont(page).click();
    await expect.poll(async () => (await grid(page).isVisible()) || (await end.isVisible())).toBe(true);
  }
  await expect(end).toBeVisible();
  await expect(page.locator('#screen-end [data-screen-heading]')).toBeFocused();
  await expect(page.locator('#screen-end [data-screen-heading]')).toHaveText('The station is lost');
  await expect(page.locator('#screen-end .end-note')).not.toBeEmpty();
  await expect(page.locator('#hud-games')).toBeVisible();
  await page.locator('#screen-end [data-choice="new-run"]').click();
  await expect(grid(page)).toBeVisible();
  await expect(page.locator('#screen-station .station-status')).toContainText('Shift 1 of');
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');
});

test('station: a reload in the middle of the report lands on the next plan without replaying the shift', async ({ page }) => {
  await openStation(page);
  await endShift(page).click();
  await expect(page.locator('.shift-tick').first()).toBeVisible();
  await page.reload();
  await expect(grid(page)).toBeVisible();
  await expect(page.locator('#screen-station .station-status')).toContainText('Shift 2 of');
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');
});

test('station: a corrupt save offers to discard it, keeping it is the default', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((key) => localStorage.setItem(key, '{not a station'), STATION_SAVE_KEY);
  await page.goto('/?game=simulator');
  await expect(page.locator('#screen-station')).toContainText('The saved station could not be read.');
  await expect(heading(page)).toBeFocused();
  await page.locator('[data-action="discard"]').click();
  await expect(page.locator('[data-action="discard-no"]')).toBeFocused();
  await page.locator('[data-action="discard-no"]').click();
  expect(await saved(page)).toBe('{not a station');
  await page.locator('[data-action="discard"]').click();
  await answerYes(page.locator('[data-action="discard-yes"]'));
  await expect(grid(page)).toBeVisible();
  expect(await saved(page)).not.toBe('{not a station');
});

test('station: Games returns to the hub and the save stays; Play resumes it', async ({ page }) => {
  await openStation(page);
  await buildDockingByKeyboard(page);
  const before = await saved(page);
  expect(before).not.toBeNull();
  await page.locator('#hud-games').click();
  await expect(page.locator('#screen-hub')).toBeVisible();
  expect(await saved(page)).toBe(before);
  await page.locator('.hub-card[data-game="simulator"]').click();
  await page.locator('#hub-play').click();
  await expect(grid(page)).toBeVisible();
  await expect(ordersLeft(page)).toHaveText('Orders left: 3');
  await expect(page.locator('#screen-station [role="gridcell"]', { hasText: 'Docking bay' })).toHaveCount(1);
});

test('station: abandoning the campaign asks first, keeping is the default', async ({ page }) => {
  await openStation(page);
  await buildDockingByKeyboard(page);
  const before = await saved(page);
  const abandon = page.locator('#screen-station [data-action="abandon"]');
  await tabTo(page, abandon);
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-action="abandon-no"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(abandon).toBeFocused();
  expect(await saved(page)).toBe(before);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(ARMED); // a yes right after the question opens is ignored
  await page.locator('[data-action="abandon-yes"]').click();
  await expect(heading(page)).toBeFocused();
  await expect(ordersLeft(page)).toHaveText('Orders left: 4');
  await expect(page.locator('#screen-station [role="gridcell"]', { hasText: 'Docking bay' })).toHaveCount(0);
  expect(await saved(page)).not.toBe(before);
});

/** Past the delay during which the abandon question ignores its yes. */
const ARMED = 700;

// A double tap or double click on "Abandon campaign" must never confirm it. The campaign has an order given, so a
// replaced save differs from the kept one.
for (const [width, height] of [[360, 640], [1280, 800]] as const) {
  test(`station: a double activation of Abandon campaign keeps the save at ${width}x${height}`, async ({ page, hasTouch }) => {
    await page.setViewportSize({ width, height });
    await openStation(page);
    await buildDockingByKeyboard(page);
    const before = await saved(page);
    const abandon = page.locator('#screen-station [data-action="abandon"]');
    const yes = page.locator('[data-action="abandon-yes"]');
    const tap = (x: number, y: number) => (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    for (const across of [0.08, 0.4, 0.75]) {
      for (const gap of ['double', 'slow'] as const) {
        const where = `${gap} at ${across}`;
        await abandon.scrollIntoViewIfNeeded();
        const box = (await abandon.boundingBox())!;
        const x = box.x + box.width * across;
        const y = box.y + box.height / 2;
        if (gap === 'double' && !hasTouch) await page.mouse.dblclick(x, y);
        else {
          await tap(x, y);
          if (gap === 'slow') await page.waitForTimeout(ARMED);
          await tap(x, y);
        }
        expect(await saved(page), where).toBe(before);
        const no = page.locator('[data-action="abandon-no"]');
        if (await no.isVisible()) await no.press('Enter');
        await expect(abandon, where).toBeVisible();
        await expect(yes, where).toHaveCount(0);
      }
    }
    // A deliberate yes, given after reading the question, still abandons.
    await abandon.click();
    await answerYes(yes);
    await expect(ordersLeft(page)).toHaveText('Orders left: 4');
    expect(await saved(page)).not.toBe(before);
  });
}

// The rail may be scrolled to its end when the question opens: what moves under the second tap (the Daily challenge
// button, below Abandon campaign) must not be activated either.
for (const gap of ['double', 'slow'] as const) {
  test(`station: a ${gap} second activation of Abandon campaign does not reach the button that moves under it`, async ({ page, hasTouch }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openStation(page);
    const abandon = page.locator('#screen-station [data-action="abandon"]');
    await abandon.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    const box = (await abandon.boundingBox())!;
    const x = box.x + box.width * 0.08;
    const y = box.y + box.height / 2;
    const tap = () => (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    if (gap === 'double' && !hasTouch) await page.mouse.dblclick(x, y);
    else {
      await tap();
      if (gap === 'slow') await page.waitForTimeout(ARMED);
      await tap();
    }
    await expect(page.locator('#screen-station .daily-panel')).toHaveCount(0);
    await expect(page.locator('[data-action="abandon-no"]')).toBeVisible();
  });
}

test('station: a new player is told to assign crew, ignore is not an order and Escape returns to the slot', async ({ page }) => {
  // A seeded plan with an announced event (a random campaign may open with none).
  await openStationWithForecast(page, true);
  const hint = page.locator('#screen-station .station-hint');
  await expect(hint).toHaveText('Assign crew to modules so they produce.');
  await expect(page.locator('#screen-station .station-response h3')).toContainText(/\(severity \d\): respond/);
  await expect(page.locator('#screen-station .station-response .station-note')).toContainText('If you do nothing: ');
  await expect(page.locator(`#screen-station [data-key*='"ignore"']`)).toHaveCount(0);
  const lifeSupport = cells(page).nth(2);
  await expect(lifeSupport).toHaveAttribute('aria-label', /no crew: not producing/);
  await lifeSupport.click();
  const assign = page.locator('#screen-station .station-order', { hasText: 'Assign' }).first();
  await assign.focus();
  await page.keyboard.press('Escape');
  await expect(lifeSupport).toBeFocused();
  await lifeSupport.click();
  await assign.click();
  await expect(lifeSupport).not.toHaveAttribute('aria-label', /not producing/);
  await expect(hint).toHaveCount(0);
});

test('station: Play shows it is loading while the chunk is on its way', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  await page.route(/stationPage/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await page.locator('.hub-card[data-game="simulator"]').click();
  const play = page.locator('#hub-play');
  await play.click();
  await expect(play).toHaveCSS('cursor', 'wait');
  await expect(play).toHaveCSS('opacity', '0.7');
  release();
  await expect(grid(page)).toBeVisible();
});

test('station: Kinfall still starts from the hub and keeps its own save slot', async ({ page }) => {
  await page.goto('/');
  await page.locator('.hub-card[data-game="kinfall"]').click();
  await page.locator('#hub-play').click();
  await expect(page.locator('#screen-title [data-screen-heading]')).toBeVisible();
  expect(await saved(page)).toBeNull();
});

test('under reduced motion the shift report is complete at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStation(page);
  await endShift(page).click();
  await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 1000 });
});

test('the arrows move inside the grid, one tab stop, Escape clears the selection', async ({ page }) => {
  await openStation(page);
  const gridCells = cells(page);
  const empty = page.locator('#screen-station [role="gridcell"][data-state="empty"]').first();
  await empty.focus();
  await page.keyboard.press('ArrowRight');
  await expect(gridCells.nth(Number(await empty.getAttribute('data-slot')) + 1)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(empty).toBeFocused();
  expect(await page.locator('#screen-station [role="gridcell"][tabindex="0"]').count()).toBe(1);
  await page.keyboard.press('Enter');
  await expect(page.locator('[role="dialog"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  await expect(empty).toBeFocused();
});
