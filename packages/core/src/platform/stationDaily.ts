// What this device remembers about the daily challenge: the saved attempt (its own slot) and how many attempts were
// started on each date. Never throws.
import { seedDate } from '../station/daily';
import type { StationContent } from '../station/types';
import type { StorageLike } from './runStorage';
import { createStationStorage } from './stationStorage';

export const STATION_DAILY_KEY = 'kinfall.station.daily.v1';
export const STATION_ATTEMPTS_KEY = 'kinfall.station.daily.attempts.v1';

export interface DailyBook {
  /** The attempt in the daily slot, or null when it is empty, unreadable or not a daily. */
  saved(): { date: string; ended: boolean } | null;
  attempts(date: string): number;
  /** Counts a new attempt and returns its number; with blocked storage the number is still at least 1. */
  recordStart(date: string): number;
}

export function createDailyBook(storage: StorageLike | null, content: StationContent): DailyBook {
  const slot = createStationStorage(storage, content, STATION_DAILY_KEY);
  // Kept in memory too, so the numbers stay right while storage refuses writes.
  const memory = new Map<string, number>();

  function stored(): Record<string, number> {
    const out: Record<string, number> = {};
    try {
      const raw: unknown = JSON.parse(storage?.getItem(STATION_ATTEMPTS_KEY) ?? '{}');
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
      for (const [date, n] of Object.entries(raw)) if (Number.isInteger(n) && (n as number) > 0) out[date] = n as number;
    } catch {
      // Unreadable or damaged: count from what this session knows.
    }
    return out;
  }

  const attempts = (date: string): number => Math.max(stored()[date] ?? 0, memory.get(date) ?? 0);

  return {
    saved() {
      const loaded = slot.load();
      if (loaded.kind !== 'ok' || loaded.state.mode !== 'daily') return null;
      const date = seedDate(loaded.state.seed);
      return date === null ? null : { date, ended: loaded.state.phase === 'ended' };
    },
    attempts,
    recordStart(date) {
      const n = attempts(date) + 1;
      memory.set(date, n);
      try {
        storage?.setItem(STATION_ATTEMPTS_KEY, JSON.stringify({ ...stored(), [date]: n }));
      } catch {
        // The daily slot's own save reports blocked storage to the player.
      }
      return n;
    },
  };
}
