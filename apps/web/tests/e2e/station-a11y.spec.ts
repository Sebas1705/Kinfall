import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setLanguage, setTextSize } from './run-helpers';
import { TAGS } from './station-helpers';

async function expectNoViolations(page: Page, where: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), where).toEqual([]);
}

const schemes = ['light', 'dark'] as const;
const languages = ['en', 'es'] as const;

for (const scheme of schemes) {
  for (const lang of languages) {
    test(`axe: station, build sheet, shift and end have no violations (${lang}, ${scheme})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/?game=simulator');
      await expect(page.locator('#screen-station [role="grid"]')).toBeVisible();
      await setLanguage(page, lang);
      await setTextSize(page, 130);
      await expectNoViolations(page, `station ${lang} ${scheme}`);

      // The build sheet.
      await page.locator('#screen-station [role="gridcell"][data-state="empty"]').first().click();
      await expect(page.locator('[role="dialog"]')).toBeVisible();
      await expectNoViolations(page, `build sheet ${lang} ${scheme}`);
      await page.keyboard.press('Escape');
      await expect(page.locator('[role="dialog"]')).toHaveCount(0);

      // The shift report.
      await page.locator('[data-action="end-shift"]').click();
      await expect(page.locator('.shift-tick')).toHaveCount(6);
      await expectNoViolations(page, `shift ${lang} ${scheme}`);

      // The end screen (a do-nothing campaign loses).
      const end = page.locator('#screen-end');
      for (let i = 0; i < 60 && !(await end.isVisible()); i++) {
        await page.locator('[data-action="continue"]').click();
        if (await end.isVisible()) break;
        await page.locator('[data-action="end-shift"]').click();
        await expect(page.locator('.shift-tick')).toHaveCount(6);
      }
      await expect(end).toBeVisible();
      await expectNoViolations(page, `end ${lang} ${scheme}`);
    });
  }
}

test('focus lands on the screen heading (plan, end) and on Continue (report); the report is announced once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?game=simulator');
  await expect(page.locator('#screen-station h2')).toBeFocused();
  await page.locator('[data-action="end-shift"]').click();
  // The report puts the focus on its one control; its heading names the shift.
  await expect(page.locator('[data-action="continue"]')).toBeFocused();
  await expect(page.locator('#screen-shift h2')).toHaveText('Shift 1 report');
  const live = page.locator('#screen-shift [role="status"]');
  await expect(live).toHaveCount(1);
  await expect(live).toContainText('Power');
  // The list itself is not a live region (no per-line chatter while the ticks appear).
  await expect(page.locator('#screen-shift .shift-ticks')).not.toHaveAttribute('aria-live', /.+/);
  await page.locator('[data-action="continue"]').click();
  await expect(page.locator('#screen-station [role="grid"]')).toBeVisible();
});

test('a rejected order is announced in the live region', async ({ page }) => {
  await page.goto('/?game=simulator');
  const recruit = page.locator('#screen-station .station-order', { hasText: 'Recruit' }).first();
  // aria-disabled stays focusable and activatable (a disabled-looking order explains itself when used).
  await recruit.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-announcer]')).toHaveText('Recruiting needs a working docking bay.');
  await expect(recruit).toHaveAttribute('aria-describedby', /.+/);
});

test('the grid is labelled, cells carry their state in words and the rail buttons have names', async ({ page }) => {
  await page.goto('/?game=simulator');
  await expect(page.locator('#screen-station [role="grid"]')).toHaveAttribute('aria-label', /.+/);
  for (const cell of await page.locator('#screen-station [role="gridcell"]').all()) {
    expect(((await cell.getAttribute('aria-label')) ?? '').length).toBeGreaterThan(2);
  }
  for (const b of await page.locator('#screen-station .screen-rail button').all()) {
    if (await b.isVisible()) expect(((await b.textContent()) ?? '').trim().length).toBeGreaterThan(0);
  }
});
