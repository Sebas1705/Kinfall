// Shared helpers for the station e2e specs. Tests drive the UI like a player; the only test seam is a
// fixed random-bytes source (the campaign seed comes from crypto.getRandomValues), so a layout proof can
// pick a plan with or without an incoming-event forecast.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const STATION_SAVE_KEY = 'kinfall.station.v1';
export const TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Opens the station on a new campaign whose seed is fixed by `fill` (any small integer). */
export async function openStationSeeded(page: Page, fill: number): Promise<void> {
  await page.addInitScript((v) => {
    try {
      localStorage.removeItem('kinfall.station.v1');
    } catch {
      /* storage blocked */
    }
    crypto.getRandomValues = ((array: ArrayBufferView) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + v * 17 + 5) & 255;
      return array;
    }) as typeof crypto.getRandomValues;
  }, fill);
  await page.goto('/?game=simulator');
  await expect(page.locator('#screen-station [role="grid"]')).toBeVisible();
}

/** Opens a new station campaign whose plan has (or has not) an incoming-event forecast. */
export async function openStationWithForecast(page: Page, forecast: boolean): Promise<void> {
  for (let fill = 1; fill <= 40; fill++) {
    await openStationSeeded(page, fill);
    // The rail copy is in the DOM whenever there is a forecast (CSS decides where it shows).
    const has = (await page.locator('#screen-station .station-forecast--rail').count()) > 0;
    if (has === forecast) return;
  }
  throw new Error(`no seed with forecast=${forecast} among the first 40`);
}

export async function endShiftAndWait(page: Page): Promise<void> {
  await page.locator('[data-action="end-shift"]').click();
  await expect(page.locator('.shift-tick')).toHaveCount(6, { timeout: 8000 });
}

/**
 * The problems that make the screen not fit its window (empty when it fits). Fits means: the page does
 * not scroll, nothing in the primary region scrolls (the whole plan or report is visible), the rail's
 * fixed controls (orders left, forecast, End shift / Continue) are inside the window, and no box clips
 * its text. The rail's lists of orders scroll by design (a list of any length), so each of their
 * buttons is checked for reachability instead (scrolled into view, then inside the window).
 */
export async function stationProblems(page: Page, screen: 'station' | 'shift'): Promise<string[]> {
  // Let the layout driver and the CSS settle after a resize.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  return page.evaluate((s) => {
    const bad: string[] = [];
    const doc = document.scrollingElement!;
    if (doc.scrollHeight > innerHeight + 0.5) bad.push(`page scrolls vertically (${doc.scrollHeight} > ${innerHeight})`);
    if (doc.scrollWidth > innerWidth + 0.5) bad.push(`page scrolls horizontally (${doc.scrollWidth} > ${innerWidth})`);
    const root = document.querySelector<HTMLElement>(`#screen-${s}`)!;
    const outside = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      return r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
    };
    const name = (el: Element): string => `${el.tagName.toLowerCase()}.${(el as HTMLElement).className || (el as HTMLElement).id}`;
    const shown = (q: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(q)].filter((e) => e.getClientRects().length > 0);

    const primary = root.querySelector<HTMLElement>('.screen-primary')!;
    if (primary.scrollHeight > primary.clientHeight + 1) bad.push(`primary scrolls (${primary.scrollHeight} > ${primary.clientHeight})`);
    if (primary.scrollWidth > primary.clientWidth + 1) bad.push(`primary scrolls sideways (${primary.scrollWidth} > ${primary.clientWidth})`);
    const fixed =
      s === 'station'
        ? '.station-cell, .screen-heading, .station-status, .station-bars, .screen-rail > .station-orders, .screen-rail > .station-forecast, .screen-rail > .primary'
        : '.shift-tick, .shift-summary, .screen-heading, .screen-rail > .primary';
    for (const el of shown(fixed)) if (outside(el)) bad.push(`outside the window: ${name(el)} ${el.textContent?.slice(0, 20)}`);
    // Boxes that clip (overflow hidden) must not hide text; the scroll regions are handled above.
    for (const el of shown('*')) {
      if (el === primary || el.classList.contains('screen-rail')) continue;
      if (el.clientWidth < 3 || el.clientHeight < 3) continue;
      if (getComputedStyle(el).overflow === 'visible') continue;
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
        bad.push(`clipped: ${name(el)} ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`);
      }
    }
    // A button whose label spills past its frame (a flex column can squash a button below its text).
    for (const b of shown('button')) {
      if (b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) bad.push(`button text overflows: ${b.textContent?.slice(0, 20)}`);
    }
    const rail = root.querySelector<HTMLElement>('.screen-rail');
    if (rail && rail.scrollWidth > rail.clientWidth + 1) bad.push(`rail scrolls sideways (${rail.scrollWidth} > ${rail.clientWidth})`);
    return bad;
  }, screen);
}

/** The forecast (station) and the summary (report) have copies for different layouts; exactly one shows. */
export async function expectOneCopy(page: Page, screen: 'station' | 'shift', where: string): Promise<void> {
  if (screen === 'shift') await expect(page.locator('#screen-shift .shift-summary:visible'), where).toHaveCount(1);
  else if ((await page.locator('#screen-station .station-forecast--rail').count()) > 0) {
    await expect(page.locator('#screen-station .station-forecast:visible'), where).toHaveCount(1);
  }
}

export async function expectStationFits(page: Page, screen: 'station' | 'shift', where: string): Promise<void> {
  await expectOneCopy(page, screen, where);
  expect(await stationProblems(page, screen), where).toEqual([]);
  // Rail lists: every button can be brought into the window by scrolling the rail.
  for (const b of await page.locator(`#screen-${screen} .screen-rail button`).all()) {
    if (!(await b.isVisible())) continue;
    await b.scrollIntoViewIfNeeded();
    const inside = await b.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5;
    });
    expect(inside, `${where}: rail button "${await b.textContent()}" reachable`).toBe(true);
  }
  await page.evaluate(() => document.querySelectorAll('.screen-rail').forEach((r) => (r.scrollTop = 0)));
}

/**
 * The fallback layout (a window under its budget): the page itself does not scroll, the screens region does, and
 * every grid cell, rail button and shift line can be scrolled into the window.
 */
export async function expectStationReachable(page: Page, screen: 'station' | 'shift', where: string): Promise<void> {
  const m = await page.evaluate(() => {
    const doc = document.scrollingElement!;
    return { vertical: doc.scrollHeight - innerHeight, horizontal: doc.scrollWidth - innerWidth };
  });
  expect(m.vertical, `${where}: page scrolls vertically`).toBeLessThanOrEqual(1);
  expect(m.horizontal, `${where}: page scrolls sideways`).toBeLessThanOrEqual(1);
  await expectOneCopy(page, screen, where);
  const selector = screen === 'station' ? '.station-cell, .screen-rail button, .screen-rail [role="button"]' : '.shift-tick, .shift-summary, .screen-rail button';
  for (const el of await page.locator(`#screen-${screen} :is(${selector})`).all()) {
    if (!(await el.isVisible())) continue;
    await el.scrollIntoViewIfNeeded();
    const inside = await el.evaluate((node) => {
      const r = node.getBoundingClientRect();
      return r.top >= -0.5 && r.bottom <= innerHeight + 0.5 && r.left >= -0.5 && r.right <= innerWidth + 0.5;
    });
    expect(inside, `${where}: "${(await el.textContent())?.slice(0, 24)}" reachable`).toBe(true);
  }
}
