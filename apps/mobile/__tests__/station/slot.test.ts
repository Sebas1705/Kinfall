import { describe, expect, it } from '@jest/globals';

import { openStationSlot } from '../../src/station/slot';
import { failingReads, flush, STATION_KEY, stationStorage } from '../../test-support/stationFixtures';

function recorder() {
  const failed: string[] = [];
  let wrote = 0;
  return {
    failed,
    get wrote() {
      return wrote;
    },
    on: { writeFailed: (e: string) => failed.push(e), wrote: () => void wrote++ },
  };
}

describe('station slot', () => {
  it('reads the slot once and serves it synchronously', async () => {
    const storage = stationStorage();
    storage.data.set(STATION_KEY, 'saved text');
    let reads = 0;
    const counting = { ...storage, getItem: (k: string) => (reads++, storage.getItem(k)) };
    const slot = await openStationSlot(counting, recorder().on);
    expect(slot.storage!.getItem(STATION_KEY)).toBe('saved text');
    expect(slot.storage!.getItem('other')).toBeNull();
    // Later changes behind the bridge are not seen: the slot was read once, when it opened.
    storage.data.set(STATION_KEY, 'changed');
    expect(slot.storage!.getItem(STATION_KEY)).toBe('saved text');
    // A write is served back at once, before it lands.
    slot.storage!.setItem(STATION_KEY, 'mine');
    expect(slot.storage!.getItem(STATION_KEY)).toBe('mine');
    slot.storage!.removeItem(STATION_KEY);
    expect(slot.storage!.getItem(STATION_KEY)).toBeNull();
    await slot.whenIdle();
    expect(reads).toBe(1);
  });

  it('writes land in order and one at a time', async () => {
    const storage = stationStorage();
    const rec = recorder();
    const slot = await openStationSlot(storage, rec.on);
    storage.hold = true;
    slot.storage!.setItem(STATION_KEY, 'a');
    slot.storage!.setItem(STATION_KEY, 'b');
    slot.storage!.setItem(STATION_KEY, 'c');
    await flush();
    expect(storage.writes).toEqual([]);
    storage.hold = false;
    storage.release();
    await slot.whenIdle();
    expect(storage.writes).toEqual(['a', 'b', 'c']);
    expect(storage.maxInFlight).toBe(1);
    expect(storage.data.get(STATION_KEY)).toBe('c');
    expect(rec.wrote).toBe(3);
    expect(rec.failed).toEqual([]);
  });

  it('a failed read makes every write and removal throw, and storage is untouched', async () => {
    const storage = stationStorage();
    storage.data.set(STATION_KEY, 'unreadable but precious');
    const rec = recorder();
    const slot = await openStationSlot(failingReads(storage, new Error('read blocked')), rec.on);
    expect(slot.storage).not.toBeNull();
    expect(() => slot.storage!.getItem(STATION_KEY)).toThrow('read blocked');
    expect(() => slot.storage!.setItem(STATION_KEY, 'x')).toThrow('read blocked');
    expect(() => slot.storage!.removeItem(STATION_KEY)).toThrow('read blocked');
    await slot.whenIdle();
    expect(storage.writes).toEqual([]);
    expect(storage.removes).toBe(0);
    expect(storage.data.get(STATION_KEY)).toBe('unreadable but precious');
    expect(rec.failed).toEqual([]);
  });

  it('a failed write calls writeFailed and keeps later writes going', async () => {
    const storage = stationStorage();
    const rec = recorder();
    const slot = await openStationSlot(storage, rec.on);
    storage.failNext = [new Error('disk full')];
    slot.storage!.setItem(STATION_KEY, 'lost');
    slot.storage!.setItem(STATION_KEY, 'kept');
    await slot.whenIdle();
    expect(rec.failed).toEqual(['disk full']);
    expect(rec.wrote).toBe(1);
    expect(storage.writes).toEqual(['kept']);
    expect(storage.data.get(STATION_KEY)).toBe('kept');
  });

  it('null storage gives storage: null', async () => {
    const slot = await openStationSlot(null, recorder().on);
    expect(slot.storage).toBeNull();
    await expect(slot.whenIdle()).resolves.toBeUndefined();
  });
});
