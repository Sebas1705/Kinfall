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
    renderStation(station, model, { select() {}, act() {}, endPlan, abandon() {}, selected: () => null, actions: () => [] });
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
    renderStation(station, model, { select() {}, act() {}, endPlan, abandon() {}, selected: () => null, actions: () => [] });
    expect(document.activeElement).toBe(station.querySelector('button[data-action="end-shift"]'));
  });

  it('a double click on a repeatable order gives it once; a click after the guard gives it again', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      const { station } = mount();
      const state = createStation('repeat', 'campaign', STATION_CONTENT);
      const model = buildStationModel(state, STATION_CONTENT);
      const act = vi.fn();
      const h = { select() {}, act, endPlan() {}, abandon() {}, selected: () => null, actions: () => [{ order: { type: 'recruit' as const, role: 'engineer' as const }, label: 'Recruit Engineer', enabled: true, reason: null }] };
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
    renderStation(station, model, { select() {}, act() {}, endPlan() {}, abandon() {}, selected: () => null, actions: () => [] });
    for (const q of ['.screen-primary > .station-forecast', '.screen-rail > .station-forecast--rail']) {
      expect(station.querySelector(q)!.textContent).toBe('Incoming: fault, severity 1');
    }
    renderStation(station, { ...base, forecast: null }, { select() {}, act() {}, endPlan() {}, abandon() {}, selected: () => null, actions: () => [] });
    expect(station.querySelector('.station-forecast')).toBeNull();
  });

  it('marks offline, damaged and short-handed modules with a shape on the cell face, and nothing else', () => {
    const { station } = mount();
    const state = createStation('marks', 'campaign', STATION_CONTENT);
    state.slots[0]!.health = 0; // reactor offline
    state.slots[1]!.health = 60; // solar array damaged (needs no crew)
    state.slots[2]!.health = 40; // life support damaged and without its crew member
    state.crew[0]!.slot = 3; // greenhouse staffed and healthy
    renderStation(station, buildStationModel(state, STATION_CONTENT), { select() {}, act() {}, endPlan() {}, abandon() {}, selected: () => null, actions: () => [] });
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

const press = (el: Element) => (el as HTMLElement).click();
const railOrder = (host: HTMLElement, type: string) => host.querySelector<HTMLButtonElement>(`.screen-rail .station-order[data-key*='"${type}"']:not([aria-disabled="true"])`)!;

describe('event response group', () => {
  for (const lang of ['en', 'es'] as const) {
    it(`is headed by the event and its severity, states the default and never offers ignore (${lang})`, () => {
      setLang(lang);
      const { controller, station } = mount();
      controller.start();
      const state = createStation('seed-1', 'campaign', STATION_CONTENT);
      const r = buildStationModel(state, STATION_CONTENT).response!;
      const heading = t('station.response.heading', { event: r.event.name, n: r.event.severity });
      expect(heading).toContain(r.event.name);
      const group = station.querySelector<HTMLElement>('.station-response')!;
      expect(group.getAttribute('aria-label')).toBe(heading);
      expect(group.querySelector('h3')!.textContent).toBe(heading);
      expect(group.textContent).toContain(t('station.response.default', { name: r.defaultOutcome! }));
      const ids = [...group.querySelectorAll<HTMLElement>('button[data-key]')].map((b) => JSON.parse(b.dataset.key!).responseId);
      expect(ids.length).toBeGreaterThan(0);
      expect(ids).not.toContain('ignore');
    });
  }

  it('keeps the heading and names the choice once a response is given', () => {
    const { controller, station } = mount();
    controller.start();
    press(station.querySelector('.station-response button[data-key]:not([aria-disabled="true"])')!);
    const group = station.querySelector<HTMLElement>('.station-response')!;
    expect(group.querySelector('h3')!.textContent).toMatch(/\(severity \d\)/);
    expect(group.textContent).toContain('Response chosen:');
    expect(group.textContent).not.toContain('If you do nothing');
  });
});

describe('rail order', () => {
  it('lists the selected slot orders before the response and the station-wide ones', () => {
    const { controller, station } = mount();
    controller.start();
    controller.select(2);
    const at = (q: string) => [...station.querySelectorAll('.screen-rail *')].indexOf(station.querySelector(`.screen-rail ${q}`)!);
    expect(at('.station-slot-orders')).toBeGreaterThan(0);
    expect(at('.station-slot-orders')).toBeLessThan(at('.station-hint'));
    expect(at('.station-hint')).toBeLessThan(at('.station-response'));
    expect(at('.station-response')).toBeLessThan(at('.station-global-orders'));
  });
});

describe('onboarding and honesty', () => {
  it('shows the assign hint on a new campaign until someone is assigned', () => {
    const { controller, station } = mount();
    controller.start();
    expect(station.querySelector('.screen-rail .station-hint')!.textContent).toBe(t('station.hint.assign'));
    controller.select(2);
    press(railOrder(station, 'assign'));
    expect(station.querySelector('.station-hint')).toBeNull();
  });

  it('says in the details that an unstaffed module is not producing, and explains the marks', () => {
    const { controller, station } = mount();
    controller.start();
    controller.select(2);
    const detail = () => station.querySelector('.station-detail')!.textContent;
    expect(detail()).toContain(t('station.detail.idle'));
    expect(detail()).toContain(t('station.detail.legend'));
    expect(t('station.detail.legend')).toContain('○');
    controller.select(0);
    expect(detail()).not.toContain(t('station.detail.idle'));
    expect(detail()).toContain(t('station.detail.legend'));
  });
});

describe('abandon campaign', () => {
  it('asks first with the focus on keeping, and keeping or Escape changes nothing', () => {
    const { controller, station } = mount();
    controller.start();
    controller.select(2);
    press(railOrder(station, 'assign'));
    const spy = vi.spyOn(controller, 'newCampaign');
    const abandon = () => station.querySelector<HTMLButtonElement>('.screen-rail [data-action="abandon"]')!;
    expect(abandon()).toBe(station.querySelector('.screen-rail')!.lastElementChild!.querySelector('button'));
    abandon().click();
    const no = station.querySelector<HTMLButtonElement>('[data-action="abandon-no"]')!;
    expect(document.activeElement).toBe(no);
    no.click();
    expect(document.activeElement).toBe(abandon());
    abandon().click();
    key(document.activeElement!, 'Escape');
    expect(document.activeElement).toBe(abandon());
    // Escape closed the question only: the selection stays.
    expect(controller.selected()).toBe(2);
    expect(spy).not.toHaveBeenCalled();
  });

  /** Opens the question on a campaign with one order given, under a fake clock. */
  function ask() {
    vi.useFakeTimers({ toFake: ['performance'] });
    const { controller, station } = mount();
    controller.start();
    controller.select(2);
    press(railOrder(station, 'assign'));
    expect(station.textContent).toContain(t('station.orders', { n: 3 }));
    const spy = vi.spyOn(controller, 'newCampaign');
    press(station.querySelector('[data-action="abandon"]')!);
    const yes = () => station.querySelector<HTMLButtonElement>('[data-action="abandon-yes"]')!;
    // A pointer click away from the trigger's former spot (jsdom reports that spot as the origin).
    const click = (detail: number) =>
      yes().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX: 300, clientY: 300 }));
    return { controller, station, spy, yes, click };
  }
  afterEach(() => vi.useRealTimers());

  it('starts a new campaign on a yes given after the question has settled', () => {
    const { controller, station, spy, yes, click } = ask();
    vi.advanceTimersByTime(600);
    click(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(station.textContent).toContain(t('station.orders', { n: 4 }));
    expect(controller.selected()).toBeNull();
    expect(yes()).toBeNull();
  });

  it('ignores a yes right after the question opens, and keeps the question open', () => {
    const { station, spy, yes, click } = ask();
    click(1);
    vi.advanceTimersByTime(300);
    click(1); // a second tap
    expect(spy).not.toHaveBeenCalled();
    expect(yes()).not.toBeNull();
    expect(station.textContent).toContain(t('station.orders', { n: 3 }));
    vi.advanceTimersByTime(300);
    click(1); // a deliberate answer
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('ignores the later clicks of a double or triple click, however late they come', () => {
    const { spy, click } = ask();
    vi.advanceTimersByTime(600);
    click(2);
    click(3);
    expect(spy).not.toHaveBeenCalled();
  });

  it('arms again each time the question is reopened', () => {
    const { station, spy, click } = ask();
    vi.advanceTimersByTime(600);
    press(station.querySelector('[data-action="abandon-no"]')!);
    press(station.querySelector('[data-action="abandon"]')!);
    click(1);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('focus after the rail changes', () => {
  it('Escape from a slot order returns to the cell that was selected', () => {
    const { controller, station } = mount();
    controller.start();
    cells(station)[2]!.focus();
    key(cells(station)[2]!, 'Enter');
    const order = railOrder(station, 'assign');
    order.focus();
    key(order, 'Escape');
    expect(controller.selected()).toBeNull();
    expect(document.activeElement).toBe(cells(station)[2]);
    expect(cells(station).filter((c) => c.tabIndex === 0)).toEqual([cells(station)[2]]);
  });

  it('Escape from a station order also returns to the selected cell', () => {
    const { controller, station } = mount();
    controller.start();
    controller.select(3);
    const recruit = station.querySelector<HTMLButtonElement>(`.screen-rail [data-key*='"recruit"']`)!;
    recruit.focus();
    key(recruit, 'Escape');
    expect(document.activeElement).toBe(cells(station)[3]);
  });

  it('an accepted order whose button disappears leaves the focus on the grid tab stop, not on cell 0', () => {
    const { controller, station } = mount();
    controller.start();
    cells(station)[3]!.focus();
    key(cells(station)[3]!, 'Enter');
    key(cells(station)[3]!.ownerDocument.activeElement!, 'Escape');
    const response = station.querySelector<HTMLButtonElement>('.station-response button[data-key]:not([aria-disabled="true"])')!;
    response.focus();
    response.click();
    expect(document.activeElement).toBe(cells(station)[3]);
  });
});
