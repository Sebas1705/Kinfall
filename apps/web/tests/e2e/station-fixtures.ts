// Seeds the worst-case station states (packages/core/src/station/fixtures.ts) into the web save slot.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { serializeStation } from '../../../../packages/core/src/station/codec';
import { fixtureState } from '../../../../packages/core/src/station/fixtures';
import type { Fixture } from '../../../../packages/core/src/station/fixtures';
import { STATION_SAVE_KEY } from './station-helpers';

export { FIXTURES, fixtureState } from '../../../../packages/core/src/station/fixtures';
export type { Fixture };

/** Opens the station on the saved fixture (the plan of its shift). */
export async function openStationFixture(page: Page, name: Fixture): Promise<void> {
  await page.goto('/');
  await page.evaluate(([key, text]) => localStorage.setItem(key!, text!), [STATION_SAVE_KEY, serializeStation(fixtureState(name))]);
  await page.goto('/?game=simulator');
  await expect(page.locator('#screen-station [role="grid"]')).toBeVisible();
}
