// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '@kinfall/core/platform/i18n';
import { ANNOUNCE_MS } from '../../src/view/station/shiftScreen';
import { createStationStorage } from '@kinfall/core/platform/stationStorage';
import type { StorageLike } from '@kinfall/core/platform/runStorage';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { createStation } from '@kinfall/core/station/state';
import { memory, mount } from './stationHarness';

import { stopShift as stopShiftFor } from '../../src/view/station/shiftScreen';
const ticks = (host: HTMLElement) => host.querySelectorAll('.shift-tick');
const press = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button[data-action="continue"]')!;

function setup(reduced = false, storage?: StorageLike) {
  vi.useFakeTimers();
  window.matchMedia = ((q: string) => ({
    matches: reduced && q.includes('reduce'),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  const m = mount(storage);
  (document.getElementById('reduce-motion') as HTMLInputElement).checked = reduced;
  m.controller.start();
  return m;
}

beforeEach(() => setLang('en'));
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  setLang('en');
});

describe('shift screen', () => {
  it('shows no tick before the first timer and all 6 after the animation', () => {
    const { controller, shift } = setup();
    controller.endPlan();
    expect(ticks(shift)).toHaveLength(0);
    vi.advanceTimersByTime(350);
    expect(ticks(shift)).toHaveLength(1);
    vi.advanceTimersByTime(350 * 5);
    expect(ticks(shift)).toHaveLength(6);
    expect(shift.querySelector('.shift-summary')).not.toBeNull();
  });

  it('is silent while animating and gives one polite summary at the end', () => {
    const { controller, shift } = setup();
    controller.endPlan();
    const status = shift.querySelector<HTMLElement>('[role="status"]')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('');
    expect(shift.querySelector('.shift-ticks')!.getAttribute('aria-busy')).toBe('true');
    vi.advanceTimersByTime(350 * 6);
    // The text goes into the live region once it is in the page, a moment after the report.
    expect(status.textContent).toBe('');
    vi.advanceTimersByTime(ANNOUNCE_MS);
    expect(status.textContent!.length).toBeGreaterThan(0);
    expect(shift.querySelector('.shift-ticks')!.hasAttribute('aria-busy')).toBe(false);
  });

  it('under reduced motion renders everything at once', () => {
    const { controller, shift } = setup(true);
    controller.endPlan();
    expect(ticks(shift)).toHaveLength(6);
    vi.advanceTimersByTime(ANNOUNCE_MS);
    expect(shift.querySelector('[role="status"]')!.textContent!.length).toBeGreaterThan(0);
  });

  it('announces the summary with a full stop between its parts and one trailing', () => {
    const { controller, shift } = setup(true);
    controller.endPlan();
    vi.advanceTimersByTime(ANNOUNCE_MS);
    const said = shift.querySelector('[role="status"]')!.textContent!;
    const shown = [...shift.querySelectorAll('.shift-summary-slot .shift-summary p')].map((p) => p.textContent!.replace(/[.\s]+$/, ''));
    expect(said).toBe(`${shown.join('. ')}.`);
    expect(said).not.toMatch(/\.\.|\s\s/);
  });

  it('keeps a second copy of the summary in the rail for the landscape console, identical to the primary one', () => {
    const { controller, shift } = setup(true);
    controller.endPlan();
    const main = shift.querySelector('.screen-primary .shift-summary-slot .shift-summary')!;
    const aside = shift.querySelector('.screen-rail .shift-aside .shift-summary')!;
    expect(aside.textContent).toBe(main.textContent);
  });

  it('names the offline modules once, in both summary copies and in the announcement', () => {
    const state = createStation('dark', 'campaign', STATION_CONTENT);
    state.slots[0]!.health = 0;
    state.slots[1]!.health = 0;
    state.resources.power = 0;
    const storage = memory();
    createStationStorage(storage, STATION_CONTENT).save(state);
    const { controller, shift } = setup(true, storage);
    controller.endPlan();
    vi.advanceTimersByTime(ANNOUNCE_MS);
    for (const q of ['.shift-summary-slot', '.shift-aside']) expect(shift.querySelector(`${q} .shift-summary`)!.textContent).toContain('Offline modules:');
    expect(shift.querySelector('[role="status"]')!.textContent).toContain('Offline modules:');
    for (const tick of ticks(shift)) expect(tick.textContent).not.toContain('Life support');
  });

  it('leaving the report cancels the tick and announcement timers', () => {
    const { controller, shift } = setup();
    controller.endPlan();
    vi.advanceTimersByTime(350 * 2);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    controller.continue();
    // The harness shows the station without stopping the shift itself; the page does, and so does Continue's skip.
    stopShiftFor(shift);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Continue mid-animation skips to the end without continuing; the next press continues once', () => {
    const { controller, shift } = setup();
    const spy = vi.spyOn(controller, 'continue');
    controller.endPlan();
    vi.advanceTimersByTime(350 * 2);
    press(shift).click();
    expect(ticks(shift)).toHaveLength(6);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(ticks(shift)).toHaveLength(6);
    press(shift).click();
    press(shift).click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('shows the report title and no raw crew ids', () => {
    const { controller, shift } = setup();
    controller.endPlan();
    vi.advanceTimersByTime(350 * 6);
    expect(shift.textContent).not.toMatch(/\bc\d+\b/);
    expect(shift.textContent).toContain(t('station.report.title', { n: 1 }));
  });

  for (const lang of ['en', 'es'] as const) {
    it(`has no raw keys in ${lang}`, () => {
      setLang(lang);
      const { controller, shift } = setup();
      controller.endPlan();
      vi.advanceTimersByTime(350 * 6);
      expect(shift.textContent).not.toMatch(/station\.[a-z]+\./);
      expect(press(shift).textContent).toBe(t('station.continue'));
    });
  }
});
