import { describe, expect, it } from 'vitest';
import type { StorageLike } from '../../src/platform/runStorage';
import { createStationStorage, STATION_STORAGE_KEY } from '../../src/platform/stationStorage';
import { hashStation, serializeStation } from '../../src/station/codec';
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

describe('createStationStorage', () => {
  it('uses the documented key', () => {
    expect(STATION_STORAGE_KEY).toBe('kinfall.station.v1');
  });

  it('round-trips a station', () => {
    const store = fakeStorage();
    const s = createStationStorage(store, C);
    const state = createStation('rt', 'campaign', C);
    expect(s.save(state)).toEqual({ ok: true });
    expect(store.data.has(STATION_STORAGE_KEY)).toBe(true);
    const r = s.load();
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(hashStation(r.state)).toBe(hashStation(state));
  });

  it('is none when the slot is empty', () => {
    expect(createStationStorage(fakeStorage(), C).load()).toEqual({ kind: 'none' });
  });

  it('is corrupt for tampered text and leaves it in place', () => {
    const store = fakeStorage();
    const s = createStationStorage(store, C);
    const text = serializeStation(createStation('tamper', 'campaign', C)).replace('"tier":1', '"tier":3');
    store.data.set(STATION_STORAGE_KEY, text);
    expect(s.load().kind).toBe('corrupt');
    expect(store.data.get(STATION_STORAGE_KEY)).toBe(text);
    store.data.set(STATION_STORAGE_KEY, 'not json');
    expect(s.load().kind).toBe('corrupt');
    expect(store.data.get(STATION_STORAGE_KEY)).toBe('not json');
  });

  it('is unavailable without storage', () => {
    const s = createStationStorage(null, C);
    expect(s.load().kind).toBe('unavailable');
    expect(s.save(createStation('x', 'campaign', C)).ok).toBe(false);
    expect(s.clear()).toEqual({ ok: true });
  });

  it('is unavailable when storage throws, and never throws', () => {
    const boom: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const s = createStationStorage(boom, C);
    expect(s.load()).toEqual({ kind: 'unavailable', error: 'blocked' });
    expect(s.save(createStation('q', 'campaign', C))).toEqual({ ok: false, error: 'quota' });
    expect(s.clear()).toEqual({ ok: false, error: 'blocked' });
  });

  it('clear removes the slot', () => {
    const store = fakeStorage();
    const s = createStationStorage(store, C);
    s.save(createStation('c', 'campaign', C));
    expect(s.clear()).toEqual({ ok: true });
    expect(s.load()).toEqual({ kind: 'none' });
  });
});
