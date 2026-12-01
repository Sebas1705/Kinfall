import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setLanguage } from './run-helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function openStation(page: Page, lang: 'en' | 'es'): Promise<void> {
  await page.goto('/?game=simulator');
  await expect(page.locator('[role="grid"]')).toBeVisible();
  if (lang === 'es') await setLanguage(page, 'es');
}

for (const lang of ['en', 'es'] as const) {
  test(`station keyboard flow: grid, build sheet, End shift, Continue (${lang})`, async ({ page }) => {
    await openStation(page, lang);
    const cells = page.locator('[role="gridcell"]');
    await expect(cells).toHaveCount(20);
    await expect(page.locator('[role="gridcell"][aria-disabled="true"]')).toHaveCount(12);

    // The grid is one tab stop and the arrows move inside it.
    const empty = page.locator('[role="gridcell"][data-state="empty"]').first();
    await empty.focus();
    await page.keyboard.press('ArrowRight');
    await expect(cells.nth(Number(await empty.getAttribute('data-slot')) + 1)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(empty).toBeFocused();

    // Enter opens the build sheet, Escape closes it and returns to the cell.
    await page.keyboard.press('Enter');
    await expect(page.locator('[role="dialog"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(empty).toBeFocused();

    // End shift, then Continue (focused at once) returns to the plan with the orders refilled.
    await page.locator('[data-action="end-shift"]').click();
    const go = page.locator('[data-action="continue"]');
    await expect(go).toBeFocused();
    await expect(page.locator('#hud-games')).toBeHidden();
    await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 5000 });
    await go.click();
    await expect(page.locator('[role="grid"]')).toBeVisible();
    await expect(page.locator('#hud-games')).toBeVisible();
  });

  test(`station and shift screens have no axe violations (${lang})`, async ({ page }) => {
    await openStation(page, lang);
    const plan = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(plan.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    await page.locator('[data-action="end-shift"]').click();
    await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 5000 });
    const report = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(report.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}

test('under reduced motion the shift report is complete at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openStation(page, 'en');
  await page.locator('[data-action="end-shift"]').click();
  await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 1000 });
});
