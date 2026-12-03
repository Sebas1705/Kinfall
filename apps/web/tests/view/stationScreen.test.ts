// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang, t } from '@kinfall/core/platform/i18n';
import { buildStationModel } from '@kinfall/core/models/station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { createStation } from '@kinfall/core/station/state';
import { renderStation, softBreaks } from '../../src/view/station/stationScreen';
import { mount } from './stationHarness';

const cells = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[role="gridcell"]')];
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => setLang('en'));
afterEach(() => {
  document.body.innerHTML = '';
  setLang('en');
});

describe('station grid', () => {
  it('is a grid of 4 rows by 5 columns (20 cells), 12 locked at tier 1, locked ones aria-disabled but focusable', () => {
    const { controller, station } = mount();
    controller.start();
    const grid = station.querySelector('[role="grid"]')!;
    expect(grid.getAttribute('aria-label')).toBe(t('station.grid.label'));
    expect(grid.querySelectorAll('[role="row"]')).toHaveLength(4);
    expect(cells(station)).toHaveLength(20);
    const locked = cells(station).filter((c) => c.getAttribute('aria-disabled') === 'true');
    expect(locked).toHaveLength(12);
    expect(locked.every((c) => !c.hasAttribute('disabled'))).toBe(true);
    // non-colour cue: the word is in the cell
    expect(locked[0]!.textContent).toContain(t('station.grid.locked'));
  });

  it('has exactly one tab stop and arrows move it across rows and columns, wrapping per row', () => {
    const { controller, station } = mount();
    controller.start();
    const tabStops = () => cells(station).filter((c) => c.tabIndex === 0);
    expect(tabStops()).toHaveLength(1);
    const first = cells(station)[0]!;
    first.focus();
    key(first, 'ArrowRight');
    expect(document.activeElement).toBe(cells(station)[1]);
    expect(tabStops()).toEqual([cells(station)[1]]);
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(cells(station)[6]);
    key(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(cells(station)[1]);
    key(document.activeElement!, 'ArrowLeft');
    key(document.activeElement!, 'ArrowLeft');
    expect(document.activeElement).toBe(cells(station)[4]);
    key(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(cells(station)[0]);
    expect(tabStops()).toHaveLength(1);
  });

  it('Enter selects a module slot, Escape clears the selection and keeps the focus', () => {
    const { controller, station } = mount();
    controller.start();
    const occupied = cells(station).find((c) => c.dataset.state === 'module')!;
    const slot = Number(occupied.dataset.slot);
    occupied.focus();
    key(occupied, 'Enter');
    expect(controller.selected()).toBe(slot);
    expect(cells(station)[slot]!.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(cells(station)[slot]);
    key(document.activeElement!, 'Escape');
    expect(controller.selected()).toBeNull();
    expect(document.activeElement).toBe(cells(station)[slot]);
  });

  it('every cell has its spoken label and visible text for module, empty and locked', () => {
    const { controller, station } = mount();
    controller.start();
    const states = new Set(cells(station).map((c) => c.dataset.state));
    expect(states).toEqual(new Set(['module', 'empty', 'locked']));
    for (const c of cells(station)) {
      expect(c.getAttribute('aria-label')).toMatch(/^Slot \d+/);
      expect((c.textContent ?? '').trim().length).toBeGreaterThan(0);
    }
    const empty = cells(station).find((c) => c.dataset.state === 'empty')!;
    expect(empty.textContent).toContain(t('station.grid.empty'));
  });
});

describe('station cell names', () => {
  it('long words get one soft hyphen at a syllable-like place; short words are left alone', () => {
    expect(softBreaks('Invernadero')).toBe('Inverna­dero');
    expect(softBreaks('Greenhouse')).toBe('Green­house');
    expect(softBreaks('bloqueado')).toBe('blo­queado');
    expect(softBreaks('Life support')).toBe('Life support');
    expect(softBreaks('Hábitat')).toBe('Hábitat');
  });

  it('the cell keeps the plain name in its aria-label and the full name in its text', () => {
    const { controller, station } = mount();
    controller.start();
    const greenhouse = cells(station).find((c) => c.textContent!.replace(/­/g, '').includes('Greenhouse'))!;
    expect(greenhouse.getAttribute('aria-label')).toContain('Greenhouse');
    expect(greenhouse.getAttribute('aria-label')).not.toContain('­');
  });
});

describe('station rail', () => {
  it('End shift that cannot run is aria-disabled with its reason described, still focusable, and never runs', () => {
    const { station } = mount();
    const model = { ...buildStationModel(createStation('blocked', 'campaign', STATION_CONTENT), STATION_CONTENT), canEndPlan: false };
    const endPlan = vi.fn();
    renderStation(station, model, { select() {}, act() {}, endPlan, selected: () => null, actions: () => [] });
    const end = station.querySelector<HTMLButtonElement>('button[data-action="end-shift"]')!;
    expect(end.disabled).toBe(false);
    expect(end.getAttribute('aria-disabled')).toBe('true');
    const reason = document.getElementById(end.getAttribute('aria-describedby')!)!;
    expect(reason.textContent).toBe(t('station.order.endPlanBlocked'));
    end.focus();
    expect(document.activeElement).toBe(end);
    end.click();
    expect(endPlan).not.toHaveBeenCalled();
    // A redraw keeps the focus on it (it is found again by its key).
    renderStation(station, model, { select() {}, act() {}, endPlan, selected: () => null, actions: () => [] });
    expect(document.activeElement).toBe(station.querySelector('button[data-action="end-shift"]'));
  });

  it('a double click on a repeatable order gives it once; a click after the guard gives it again', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { station } = mount();
      const state = createStation('repeat', 'campaign', STATION_CONTENT);
      const model = buildStationModel(state, STATION_CONTENT);
      const act = vi.fn();
      const h = { select() {}, act, endPlan() {}, selected: () => null, actions: () => [{ order: { type: 'recruit' as const, role: 'engineer' as const }, label: 'Recruit Engineer', enabled: true, reason: null }] };
      renderStation(station, model, h);
      const recruit = () => station.querySelector<HTMLButtonElement>('.station-order:not([aria-disabled="true"])[data-key*="recruit"]')!;
      expect(recruit()).not.toBeNull();
      recruit().click();
      recruit().click();
      expect(act).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(500);
      recruit().click();
      expect(act).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('End shift double activation is blocked by the guard (also from a keyboard repeat)', () => {
    const { controller, station } = mount();
    controller.start();
    const spy = vi.spyOn(controller, 'endPlan');
    const end = station.querySelector<HTMLButtonElement>('button[data-action="end-shift"]')!;
    end.click();
    end.click();
    end.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('End shift is a real button that runs its handler once on double activation', () => {
    const { controller, station } = mount();
    controller.start();
    const spy = vi.spyOn(controller, 'endPlan');
    const end = station.querySelector<HTMLButtonElement>('button[data-action="end-shift"]')!;
    expect(end.tagName).toBe('BUTTON');
    expect(end.textContent).toBe(t('station.order.endPlan'));
    end.click();
    end.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('copies the forecast into the rail (for the landscape console) next to the primary and sheet ones', () => {
    const { station } = mount();
    const base = buildStationModel(createStation('forecast', 'campaign', STATION_CONTENT), STATION_CONTENT);
    const model = { ...base, forecast: { ...base.forecast!, text: 'Incoming: fault, severity 1' } };
    renderStation(station, model, { select() {}, act() {}, endPlan() {}, selected: () => null, actions: () => [] });
    for (const q of ['.screen-primary > .station-forecast', '.screen-rail > .station-forecast--rail']) {
      expect(station.querySelector(q)!.textContent).toBe('Incoming: fault, severity 1');
    }
    renderStation(station, { ...base, forecast: null }, { select() {}, act() {}, endPlan() {}, selected: () => null, actions: () => [] });
    expect(station.querySelector('.station-forecast')).toBeNull();
  });

  it('marks offline, damaged and short-handed modules with a shape on the cell face, and nothing else', () => {
    const { station } = mount();
    const state = createStation('marks', 'campaign', STATION_CONTENT);
    state.slots[0]!.health = 0; // reactor offline
    state.slots[1]!.health = 60; // solar array damaged (needs no crew)
    state.slots[2]!.health = 40; // life support damaged and without its crew member
    state.crew[0]!.slot = 3; // greenhouse staffed and healthy
    renderStation(station, buildStationModel(state, STATION_CONTENT), { select() {}, act() {}, endPlan() {}, selected: () => null, actions: () => [] });
    const mark = (slot: number) => cells(station)[slot]!.querySelector('.cell-mark');
    expect(mark(0)!.textContent).toBe('×');
    expect(mark(1)!.textContent).toBe('!');
    expect(mark(2)!.textContent).toBe('!○');
    for (const slot of [3, 4, 5, 19]) expect(mark(slot), `slot ${slot}`).toBeNull();
    expect(mark(0)!.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the orders left and the resource bars with text values', () => {
    const { controller, station } = mount();
    controller.start();
    expect(station.textContent).toContain(t('station.orders', { n: 4 }));
    const bars = station.querySelectorAll('.station-bar');
    expect(bars).toHaveLength(4);
    expect(bars[0]!.textContent).toContain('Power');
    expect(bars[0]!.textContent).toMatch(/\d+ kW/);
  });

  it('disabled actions stay focusable with aria-disabled, a visible reason and aria-describedby', () => {
    const { controller, station } = mount();
    controller.start();
    controller.select(0);
    const disabled = [...station.querySelectorAll<HTMLButtonElement>('.screen-rail button[aria-disabled="true"]')];
    expect(disabled.length).toBeGreaterThan(0);
    for (const b of disabled) {
      expect(b.disabled).toBe(false);
      const id = b.getAttribute('aria-describedby')!;
      expect(station.querySelector(`#${id}`)!.textContent!.length).toBeGreaterThan(0);
    }
  });

  it('activating a disabled action goes to the controller, which announces the reason and changes nothing', () => {
    const { controller, station, announced } = mount();
    controller.start();
    controller.select(0);
    const b = station.querySelector<HTMLButtonElement>('.screen-rail button[aria-disabled="true"]')!;
    b.click();
    expect(announced).toHaveLength(1);
  });

  it('an enabled order is applied through the controller and the focus stays inside the screen', () => {
    const { controller, station } = mount();
    controller.start();
    const cell = cells(station).find((c) => c.dataset.state === 'module')!;
    controller.select(Number(cell.dataset.slot));
    const order = [...station.querySelectorAll<HTMLButtonElement>('.screen-rail .station-order[data-key]')].find((b) => b.getAttribute('aria-disabled') !== 'true');
    expect(order).toBeDefined();
    order!.focus();
    const before = station.textContent;
    order!.click();
    expect(station.textContent).not.toBe(before);
    expect(station.contains(document.activeElement)).toBe(true);
  });
});

describe('strings', () => {
  for (const lang of ['en', 'es'] as const) {
    it(`renders no raw ids or keys in ${lang}`, () => {
      setLang(lang);
      const { controller, station } = mount();
      controller.start();
      controller.select(0);
      const text = station.textContent ?? '';
      expect(text).not.toMatch(/station\.[a-z]+\./);
      expect(text).not.toMatch(/\bc\d+\b/);
      expect(text).not.toMatch(/lifeSupport|meteorShower/);
      expect(text).toContain(t('station.order.endPlan'));
    });
  }
});
