import { beforeEach, describe, expect, it } from 'vitest';
import { createStationController, type StationUi } from '../../src/models/stationController';
import type { StationEndModel, StationModel } from '../../src/models/station';
import { buildDailyPanel, codeErrorText, codeIntent, resultCard } from '../../src/models/stationDaily';
import { configureI18n } from '../../src/platform/i18n';
import { registerStrings } from '../../src/platform/registerStrings';
import type { StorageLike } from '../../src/platform/runStorage';
import { createDailyBook, STATION_DAILY_KEY } from '../../src/platform/stationDaily';
import { createStationStorage, STATION_STORAGE_KEY } from '../../src/platform/stationStorage';
import { stationEn, stationEs } from '../../src/platform/strings.station';
import { simulateStation } from '../../src/station/bot';
import { STATION_CONTENT } from '../../src/station/content';
import { dailySeed } from '../../src/station/daily';
import { createStation } from '../../src/station/state';

const C = STATION_CONTENT;
const TODAY = '2026-12-10';
const OTHER = '2026-12-08';

beforeEach(() => {
  registerStrings(stationEn, stationEs);
  configureI18n({ detect: () => 'en' });
});

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function setup(store: StorageLike, date = TODAY, fresh = false) {
  const calls: { station: StationModel[]; end: StationEndModel[]; prompt: string[]; shift: number } = { station: [], end: [], prompt: [], shift: 0 };
  const ui: StationUi = {
    showStation: (m) => void calls.station.push(m),
    showShift: () => void calls.shift++,
    showEnd: (m) => void calls.end.push(m),
    showSavePrompt: (kind) => void calls.prompt.push(kind),
    announce: () => {},
    saveFailed: () => {},
  };
  const book = createDailyBook(store, C);
  const controller = createStationController({ content: C, storage: store, ui, newSeed: () => 'campaign-seed', daily: { date, book, fresh } });
  return { controller, calls, book };
}

type Harness = ReturnType<typeof setup>;
function playOut(h: Harness): void {
  for (let i = 0; i < 100 && h.calls.end.length === 0; i++) {
    h.controller.endPlan();
    h.controller.continue();
  }
}

describe('daily controller', () => {
  it('starts the day in its own slot, counts one attempt and leaves the campaign alone', () => {
    const store = fakeStorage();
    createStationStorage(store, C).save(createStation('mine', 'campaign', C));
    const campaign = store.data.get(STATION_STORAGE_KEY);
    const h = setup(store);
    h.controller.start();
    expect(h.book.saved()).toEqual({ date: TODAY, ended: false });
    expect(h.book.attempts(TODAY)).toBe(1);
    expect(h.calls.station[0]!.daily).toEqual({ date: TODAY, heading: 'Daily · 2026-12-10' });
    playOut(h);
    expect(h.book.saved()).toEqual({ date: TODAY, ended: true });
    expect(store.data.get(STATION_STORAGE_KEY)).toBe(campaign);
  });

  it('tags the shift report with the day too', () => {
    const shifts: (string | undefined)[] = [];
    const store = fakeStorage();
    const ui: StationUi = { showStation: () => {}, showShift: (m) => void shifts.push(m.daily?.date), showEnd: () => {}, showSavePrompt: () => {}, announce: () => {}, saveFailed: () => {} };
    const c = createStationController({ content: C, storage: store, ui, newSeed: () => 'x', daily: { date: TODAY, book: createDailyBook(store, C) } });
    c.start();
    c.endPlan();
    c.refresh();
    expect(shifts).toEqual([TODAY, TODAY]);
  });

  it('resumes the attempt of its date without counting another', () => {
    const store = fakeStorage();
    const first = setup(store);
    first.controller.start();
    first.controller.endPlan();
    const again = setup(store);
    again.controller.start();
    expect(again.calls.station[0]!.shift).toBe(2);
    expect(again.book.attempts(TODAY)).toBe(1);
  });

  it('starts over when asked to, when the slot holds another day, and on try again', () => {
    const store = fakeStorage();
    setup(store, OTHER).controller.start();
    const other = setup(store);
    other.controller.start();
    expect(other.book.saved()).toEqual({ date: TODAY, ended: false });
    const fresh = setup(store, TODAY, true);
    fresh.controller.start();
    expect(fresh.book.attempts(TODAY)).toBe(2);
    fresh.controller.newCampaign();
    expect(fresh.book.attempts(TODAY)).toBe(3);
  });

  it('reports a damaged daily slot before discarding it, even for a fresh attempt', () => {
    const store = fakeStorage();
    store.data.set(STATION_DAILY_KEY, 'junk');
    const h = setup(store, TODAY, true);
    h.controller.start();
    expect(h.calls.prompt).toEqual(['corrupt']);
    expect(store.data.get(STATION_DAILY_KEY)).toBe('junk');
    h.controller.discardSave();
    expect(h.book.saved()).toEqual({ date: TODAY, ended: false });
  });

  it('puts the card on the end screen', () => {
    const h = setup(fakeStorage());
    h.controller.start();
    playOut(h);
    const end = h.calls.end[0]!;
    expect(end.daily).toEqual({ date: TODAY, heading: 'Daily · 2026-12-10' });
    expect(end.card!.split('\n')[0]).toBe('Kinfall · Station · 2026-12-10 · attempt 1');
    expect(end.card!.split('\n')[3]).toBe('Code: KF-S1-20261210');
  });
});

describe('result card', () => {
  const won = simulateStation(dailySeed(TODAY), 'daily', C, 'steady').state;

  it('is four lines in each language', () => {
    expect(won.result).toBe('won');
    const crew = won.crew.length;
    const lines = resultCard(won, C, 2).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('Kinfall · Station · 2026-12-10 · attempt 2');
    expect(lines[1]).toMatch(/^Survived · \d+ points$/);
    expect(lines[2]).toBe(`12 shifts · ${crew} crew · hull ${won.tier}`);
    configureI18n({ detect: () => 'es' });
    const es = resultCard(won, C, 2).split('\n');
    expect(es[0]).toBe('Kinfall · Estación · 2026-12-10 · intento 2');
    expect(es[1]).toMatch(/^Superado · \d+ puntos$/);
    expect(es[2]).toBe(`12 turnos · ${crew} tripulantes · casco ${won.tier}`);
    expect(es[3]).toBe('Código: KF-S1-20261210');
  });

  it('counts one shift and one crew member in the singular, and a loss by shifts survived', () => {
    const lost = { ...won, result: 'lost' as const, shift: 2, crew: won.crew.slice(0, 1) };
    const lines = resultCard(lost, C, 1).split('\n');
    expect(lines[1]).toMatch(/^Lost · /);
    expect(lines[2]).toBe(`1 shift · 1 crew · hull ${won.tier}`);
  });
});

describe('daily panel', () => {
  it('offers only today when nothing is saved', () => {
    const p = buildDailyPanel(createDailyBook(fakeStorage(), C), TODAY);
    expect(p).toEqual({ title: 'Daily challenge', today: TODAY, todayLabel: 'Today: 2026-12-10', resume: null, last: null, needsConfirm: false });
  });

  it('offers to continue an unfinished attempt and asks before replacing it', () => {
    const store = fakeStorage();
    setup(store, OTHER).controller.start();
    const book = createDailyBook(store, C);
    const p = buildDailyPanel(book, TODAY);
    expect(p.resume).toEqual({ date: OTHER, label: 'Continue (2026-12-08)' });
    expect(p.last).toBeNull();
    expect(p.needsConfirm).toBe(true);
    expect(codeIntent(book, OTHER)).toBe('resume');
    expect(codeIntent(book, TODAY)).toBe('confirm');
  });

  it('offers the last result of a finished attempt', () => {
    const store = fakeStorage();
    const h = setup(store);
    h.controller.start();
    playOut(h);
    const p = buildDailyPanel(h.book, TODAY);
    expect(p.resume).toBeNull();
    expect(p.last).toEqual({ date: TODAY, label: 'Last result (2026-12-10)' });
    expect(p.needsConfirm).toBe(false);
    expect(codeIntent(h.book, TODAY)).toBe('new');
  });

  it('has a message for every refused code', () => {
    const texts = (['format', 'date', 'early', 'future', 'version'] as const).map(codeErrorText);
    expect(new Set(texts).size).toBe(5);
    for (const text of texts) expect(text).not.toMatch(/^station\./);
  });
});

it.each(['started', 'resumed'] as const)('keeps the number of the %s attempt when another is counted', (kind) => {
  const store = fakeStorage();
  if (kind === 'resumed') {
    setup(store).controller.start();
    setup(store, TODAY, true).controller.start();
  }
  const attempt = kind === 'resumed' ? 2 : 1;
  const h = setup(store);
  h.controller.start();

  const otherBook = createDailyBook(store, C);
  expect(otherBook.recordStart(TODAY)).toBe(attempt + 1);
  playOut(h);
  expect(h.calls.end[0]?.card).toContain(` · attempt ${attempt}\n`);

  configureI18n({ detect: () => 'es' });
  h.controller.refresh();
  expect(h.calls.end[1]?.card).toContain(` · intento ${attempt}\n`);
});
