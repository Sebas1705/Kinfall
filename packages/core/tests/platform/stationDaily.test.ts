import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../../src/platform/runStorage';
import { createDailyBook, STATION_ATTEMPTS_KEY, STATION_DAILY_KEY } from '../../src/platform/stationDaily';
import { createStationStorage, STATION_STORAGE_KEY } from '../../src/platform/stationStorage';
import { STATION_CONTENT } from '../../src/station/content';
import { createStation } from '../../src/station/state';

const C = STATION_CONTENT;

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const broken: StorageLike = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('daily book', () => {
  it('uses its own documented keys', () => {
    expect([STATION_DAILY_KEY, STATION_ATTEMPTS_KEY]).toEqual(['kinfall.station.daily.v1', 'kinfall.station.daily.attempts.v1']);
  });

  it('counts attempts per date', () => {
    const book = createDailyBook(fakeStorage(), C);
    expect(book.attempts('2026-12-10')).toBe(0);
    expect(book.recordStart('2026-12-10')).toBe(1);
    expect(book.recordStart('2026-12-10')).toBe(2);
    expect(book.recordStart('2026-12-09')).toBe(1);
    expect(book.attempts('2026-12-10')).toBe(2);
  });

  it('counts from zero over a damaged counter and never throws on blocked storage', () => {
    const store = fakeStorage();
    for (const junk of ['{', '[1]', 'null', '{"2026-12-10":"7"}', '{"2026-12-10":-3}']) {
      store.data.set(STATION_ATTEMPTS_KEY, junk);
      expect(createDailyBook(store, C).recordStart('2026-12-10'), junk).toBe(1);
    }
    for (const storage of [broken, null]) {
      const book = createDailyBook(storage, C);
      expect(book.recordStart('2026-12-10')).toBe(1);
      expect(book.saved()).toBeNull();
    }
  });

  it('reports the saved daily and nothing else', () => {
    const store = fakeStorage();
    const book = createDailyBook(store, C);
    expect(book.saved()).toBeNull();
    const slot = createStationStorage(store, C, STATION_DAILY_KEY);
    slot.save(createStation('daily-2026-12-10', 'daily', C));
    expect(book.saved()).toEqual({ date: '2026-12-10', ended: false });
    expect(store.data.has(STATION_STORAGE_KEY)).toBe(false);
    store.data.set(STATION_DAILY_KEY, 'junk');
    expect(book.saved()).toBeNull();
    slot.save(createStation('s1', 'campaign', C));
    expect(book.saved()).toBeNull();
  });
});
