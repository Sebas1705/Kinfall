// Test helpers for the station session: an in-memory slot seeded with a core fixture, a session with
// predictable seeds and a settable clock, and storage wrappers whose reads fail or wait.
import type { AsyncStorageLike } from '@kinfall/core/platform/asyncRunStorage';
import { STATION_STORAGE_KEY } from '@kinfall/core/platform/stationStorage';
import { deserializeStation, serializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { fixtureState, type Fixture } from '@kinfall/core/station/fixtures';
import { endPlan, MAX_NO_AIR_SHIFTS } from '@kinfall/core/station/game';
import { eventForShift, type StationState } from '@kinfall/core/station/state';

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

export const ENDINGS = ['won', 'crew', 'air', 'tier'] as const;
/** How a finished campaign ended: won, or lost with no crew, no air or the hull short of tier 3 after the last shift. */
export type Ending = (typeof ENDINGS)[number];

/** `state` moved to the campaign's last shift, with that shift's event. */
function onLastShift(state: StationState): StationState {
  state.shift = STATION_CONTENT.scenarios[state.mode].shifts;
  state.pendingResponse = eventForShift(state.deck, state.shift, state.tier, STATION_CONTENT);
  state.chosenResponse = null;
  return state;
}

function finished(state: StationState, result: 'won' | 'lost'): StationState {
  state.phase = 'ended';
  state.result = result;
  return state;
}

const ENDED: Record<Ending, () => StationState> = {
  // Built by hand: the biggest station (tier 3, 8 crew, 999 credits) after the last shift, so the largest score.
  won: () => finished(onLastShift(fixtureState('late')), 'won'),
  // Played: every crew member leaves during the shift.
  crew: () => {
    const s = fixtureState('crewlost');
    for (const c of s.crew) c.morale = 0;
    return endPlan(s, STATION_CONTENT);
  },
  air: () => {
    const s = fixtureState('fresh');
    s.noAirShifts = MAX_NO_AIR_SHIFTS;
    return finished(s, 'lost');
  },
  tier: () => finished(onLastShift(fixtureState('fresh')), 'lost'),
};

/** A finished campaign that is a valid save. */
export function endedState(ending: Ending): StationState {
  const back = deserializeStation(serializeStation(ENDED[ending]()), STATION_CONTENT);
  if (!back.ok) throw new Error(`ending ${ending} is not a valid save: ${back.error}`);
  return back.state;
}

/** A memory storage whose slot holds the finished campaign `ending`. */
export function endedStorage(ending: Ending): MemoryStorage {
  return memoryStorage({ [STATION_KEY]: serializeStation(endedState(ending)) }, STATION_KEY);
}
