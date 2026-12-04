// A destructive confirmation takes the place of the button that opened it, so a double tap or double
// click on that button must never answer it: not at once, and not as a slower second tap either.
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { SAVE_KEY, answerYes, readSave, setLanguage, setTextSize, startRunWithKeyboard } from './run-helpers';

const SEED = 'e2e-run';
const SIZES = [
  { width: 1280, height: 800 },
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 320, height: 640 },
] as const;
const VARIANTS = [
  { lang: 'en', text: 100 },
  { lang: 'es', text: 130 },
] as const;
/** 80 ms is a double click; 700 ms is two separate taps by someone who has not read the question. */
const GAPS = [80, 700] as const;
/** Where on the trigger the player taps, as a fraction of its width. */
const ACROSS = [0.08, 0.5, 0.92] as const;

interface Site {
  name: string;
  yes: string;
  no: string;
  /** Leaves the page with the trigger on screen and something to lose in the save slot. */
  open(page: Page): Promise<Locator>;
}

const SITES: Site[] = [
  {
    name: 'abandon in the map sheet',
    yes: 'abandon-yes',
    no: 'abandon-no',
    async open(page) {
      await page.locator('#hud-run').click();
      return page.getByRole('dialog').locator('[data-action="abandon"]');
    },
  },
  {
    name: 'abandon in the battle footer',
    yes: 'abandon-yes',
    no: 'abandon-no',
    async open(page) {
      await page.locator('#screen-map button.map-node:not([disabled])').first().click();
      await expect(page.locator('#screen-battle')).toBeVisible();
      await expect(page.locator('#choices button:not([disabled])').first()).toBeVisible();
      const button = page.locator('#battle-footer [data-action="abandon"]');
      await expect(button).toBeVisible();
      return button;
    },
  },
  {
    name: 'discard a damaged save on the title',
    yes: 'discard-yes',
    no: 'discard-cancel',
    async open(page) {
      await page.evaluate((key) => localStorage.setItem(key, '{damaged'), SAVE_KEY);
      await page.reload();
      const button = page.locator('[data-action="discard"]');
      if (!(await button.isVisible())) await page.locator('#hud-run').click();
      await expect(button).toBeVisible();
      return button;
    },
  },
];

async function setUp(page: Page, site: Site, variant: (typeof VARIANTS)[number]): Promise<Locator> {
  await startRunWithKeyboard(page, SEED);
  if (variant.lang !== 'en') await setLanguage(page, variant.lang);
  if (variant.text !== 100) await setTextSize(page, variant.text);
  return site.open(page);
}

for (const size of SIZES) {
  for (const variant of VARIANTS) {
    for (const site of SITES) {
      test(`${site.name}: a double activation keeps the save (${size.width}x${size.height}, ${variant.lang} ${variant.text}%)`, async ({ page }, info) => {
        test.skip(info.project.name !== 'chromium', 'the windows are set explicitly');
        test.setTimeout(180_000);
        await page.setViewportSize(size);
        const trigger = await setUp(page, site, variant);
        const save = await readSave(page);
        expect(save).not.toBeNull();
        const yes = page.locator(`[data-action="${site.yes}"]`);
        const no = page.locator(`[data-action="${site.no}"]`);
        for (const gap of GAPS) {
          for (const across of ACROSS) {
            await trigger.scrollIntoViewIfNeeded();
            const box = (await trigger.boundingBox())!;
            const x = box.x + box.width * across;
            const y = box.y + box.height / 2;
            const at = `gap ${gap} ms at ${across}`;
            if (gap < 200) await page.mouse.dblclick(x, y, { delay: 10 });
            else {
              await page.mouse.click(x, y);
              await page.waitForTimeout(gap);
              await page.mouse.click(x, y);
            }
            expect(await readSave(page), at).toBe(save);
            // The second tap may have landed on the safe button, which closes the question again.
            if (await yes.isVisible()) await no.click();
            await expect(trigger, at).toBeVisible();
          }
        }
      });
    }
  }
}

test.describe('a deliberate answer still works', () => {
  for (const site of SITES) {
    test(`${site.name}: yes after reading the question goes through, and keep has the focus`, async ({ page }) => {
      const trigger = await setUp(page, site, VARIANTS[0]);
      const save = await readSave(page);
      await trigger.click();
      await expect(page.locator(`[data-action="${site.no}"]`)).toBeFocused();
      await answerYes(page.locator(`[data-action="${site.yes}"]`));
      await expect.poll(() => readSave(page)).not.toBe(save);
      expect(await readSave(page)).toBeNull();
    });
  }
});
