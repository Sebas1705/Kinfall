// Test helpers for the station session: an in-memory slot seeded with a core fixture, a session with
// predictable seeds and a settable clock, and storage wrappers whose reads fail or wait.
import type { AsyncStorageLike } from '@kinfall/core/platform/asyncRunStorage';
import { STATION_STORAGE_KEY } from '@kinfall/core/platform/stationStorage';
import { serializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { fixtureState, type Fixture } from '@kinfall/core/station/fixtures';

import { createStationSession, type StationSession } from '../src/station/session';
import { memoryStorage, type MemoryStorage } from './runFixtures';

export const STATION_KEY = STATION_STORAGE_KEY;

/** A memory storage tracking the station slot, holding `fixture` as a save (empty without one). */
export function stationStorage(fixture?: Fixture): MemoryStorage {
  const initial: Record<string, string> = fixture ? { [STATION_KEY]: serializeStation(fixtureState(fixture)) } : {};
  return memoryStorage(initial, STATION_KEY);
}

export interface TestClock {
  now: number;
}

/** A session over `storage` with fresh seeds FRESH1, FRESH2, ... and the clock `clock` (advance `clock.now` by hand). */
export function makeStationSession(storage: AsyncStorageLike | null, clock: TestClock = { now: 0 }): StationSession {
  let n = 0;
  return createStationSession({
    content: STATION_CONTENT,
    storage,
    newSeed: () => `FRESH${++n}`,
    now: () => clock.now,
  });
}

/** `storage` whose reads reject with `error`. */
export function failingReads(storage: AsyncStorageLike, error: Error): AsyncStorageLike {
  return {
    getItem: async () => {
      throw error;
    },
    setItem: (k, v) => storage.setItem(k, v),
    removeItem: (k) => storage.removeItem(k),
  };
}

/** `storage` whose first read waits for `releaseRead()`. */
export function gatedFirstRead(storage: AsyncStorageLike): AsyncStorageLike & { releaseRead(): void } {
  let gate: (() => void) | null = null;
  let first = true;
  return {
    async getItem(k) {
      if (first) {
        first = false;
        await new Promise<void>((r) => (gate = r));
      }
      return storage.getItem(k);
    },
    setItem: (k, v) => storage.setItem(k, v),
    removeItem: (k) => storage.removeItem(k),
    releaseRead() {
      gate?.();
    },
  };
}

/** Lets pending promise callbacks (queued writes, reads) run. */
export const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
