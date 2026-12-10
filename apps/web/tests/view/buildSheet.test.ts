// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '@kinfall/core/platform/i18n';
import { mount } from './stationHarness';
import { openBuildSheet } from '../../src/view/station/buildSheet';

const cells = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[role="gridcell"]')];
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => setLang('en'));
afterEach(() => {
  document.body.innerHTML = '';
  setLang('en');
});

describe('build sheet', () => {
  it('Enter on an empty slot opens it with focus inside, Escape returns focus to that cell', () => {
    const { controller, station } = mount();
    controller.start();
    const empty = cells(station).find((c) => c.dataset.state === 'empty')!;
    const slot = Number(empty.dataset.slot);
    empty.focus();
    key(empty, 'Enter');
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(dialog.textContent).toContain(t('station.build.title', { n: slot + 1 }));
    key(document.activeElement!, 'Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(cells(station)[slot]);
  });

  it('picking a module applies the build order and closes the sheet', () => {
    const { controller, station } = mount();
    controller.start();
    const act = vi.spyOn(controller, 'act');
    const empty = cells(station).find((c) => c.dataset.state === 'empty')!;
    const slot = Number(empty.dataset.slot);
    key(empty, 'Enter');
    const pick = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button[data-module]')].find((b) => b.getAttribute('aria-disabled') !== 'true')!;
    pick.click();
    expect(act).toHaveBeenCalledTimes(1);
    expect(act.mock.calls[0]![0].order).toMatchObject({ type: 'build', slot });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(cells(station)[slot]!.dataset.state).toBe('module');
    expect(station.contains(document.activeElement)).toBe(true);
  });

  it('an unaffordable build is aria-disabled with its reason readable by aria-describedby', () => {
    const { controller, station } = mount();
    controller.start();
    // Spend most of the credits first, so the dearer modules cannot be afforded.
    const emptySlot = cells(station).find((c) => c.dataset.state === 'empty')!;
    key(emptySlot, 'Enter');
    const pick = document.querySelector<HTMLButtonElement>('[role="dialog"] button[data-module="reactor"]')!;
    pick.click();
    const empty = cells(station).find((c) => c.dataset.state === 'empty')!;
    key(empty, 'Enter');
    const items = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button[data-module]')];
    const disabled = items.filter((b) => b.getAttribute('aria-disabled') === 'true');
    expect(disabled.length).toBeGreaterThan(0);
    for (const b of disabled) {
      expect(b.disabled).toBe(false);
      expect(document.getElementById(b.getAttribute('aria-describedby')!)!.textContent!.length).toBeGreaterThan(0);
    }
    const spy = vi.spyOn(controller, 'act');
    disabled[0]!.click();
    // the sheet stays open and nothing is built
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(spy.mock.calls.every(([a]) => !a.enabled)).toBe(true);
  });

  it('lists module cost, power and crew need as text', () => {
    const { controller, station } = mount();
    controller.start();
    key(cells(station).find((c) => c.dataset.state === 'empty')!, 'Enter');
    const text = document.querySelector('[role="dialog"]')!.textContent!;
    expect(text).toMatch(/Cost \d+ cr/);
    expect(text).toMatch(/(Uses|Makes) \d+ kW/);
    expect(text).toMatch(/Needs (no crew|\d+ crew)/);
    expect(text).not.toMatch(/lifeSupport/);
  });

  it('with nothing to offer it says so', () => {
    document.body.innerHTML = '<div class="app"><button id="o">o</button></div>';
    const handle = openBuildSheet(3, [], () => {}, document.getElementById('o')!);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(t('station.build.none'));
    handle.close();
  });
});
