import { deserializeStation, serializeStation } from '../station/codec';
import type { StationState } from '../station/state';
import type { StationContent } from '../station/types';
import { describe, STORAGE_UNAVAILABLE } from './runStorage';
import type { SaveResult, StorageLike } from './runStorage';

/** The single storage slot of the current station campaign; the daily challenge passes its own key. */
export const STATION_STORAGE_KEY = 'kinfall.station.v1';

export type StationLoadResult =
  | { kind: 'none' }
  | { kind: 'ok'; state: StationState }
  | { kind: 'corrupt'; error: string }
  | { kind: 'unavailable'; error: string };

export interface StationStorage {
  save(state: StationState): SaveResult;
  load(): StationLoadResult;
  /** Deletes the slot; reports a failure (blocked storage) instead of throwing. */
  clear(): SaveResult;
}

/**
 * Autosave slot for the station campaign, same semantics as `createRunStorage`: never throws; missing
 * or failing storage is `unavailable`; present text that fails validation is `corrupt` and is left in
 * place so the UI can offer to discard it.
 */
export function createStationStorage(storage: StorageLike | null, content: StationContent, key: string = STATION_STORAGE_KEY): StationStorage {
  return {
    save(state: StationState): SaveResult {
      if (!storage) return { ok: false, error: STORAGE_UNAVAILABLE };
      try {
        storage.setItem(key, serializeStation(state));
        return { ok: true };
      } catch (e) {
        return { ok: false, error: describe(e) };
      }
    },
    load(): StationLoadResult {
      if (!storage) return { kind: 'unavailable', error: STORAGE_UNAVAILABLE };
      let text: string | null;
      try {
        text = storage.getItem(key);
      } catch (e) {
        return { kind: 'unavailable', error: describe(e) };
      }
      if (text === null) return { kind: 'none' };
      const result = deserializeStation(text, content);
      return result.ok ? { kind: 'ok', state: result.state } : { kind: 'corrupt', error: result.error };
    },
    clear(): SaveResult {
      if (!storage) return { ok: true };
      try {
        storage.removeItem(key);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: describe(e) };
      }
    },
  };
}
