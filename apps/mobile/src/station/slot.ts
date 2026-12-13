// The station save slot as the core controller wants it: a synchronous StorageLike. The slot is read
// once into memory when it opens; reads are then served from memory, and every write or removal
// updates memory at once and is queued to the async storage, where they land one at a time in the
// order they were made. A slot whose read failed never writes: what could not be read is never
// overwritten or deleted (the next open reads again).
import type { AsyncStorageLike } from '@kinfall/core/platform/asyncRunStorage';
import { describe, type StorageLike } from '@kinfall/core/platform/runStorage';
import { STATION_STORAGE_KEY } from '@kinfall/core/platform/stationStorage';

export interface StationSlot {
  /** Null without a storage. After a failed read, every call throws the read error. */
  storage: StorageLike | null;
  /** Error from a failed write that has yet to be superseded on the same key. */
  readonly writeError: string | null;
  /** Resolves once every queued write and removal has landed (or failed). */
  whenIdle(): Promise<void>;
}

export interface StationSlotEvents {
  /** A queued write or removal failed; `error` is the storage's text. */
  writeFailed(error: string): void;
  /** A queued write or removal landed. */
  wrote(): void;
}

/** `keys` are the entries read at opening: the campaign slot, or the daily slot and its attempt counter. */
export async function openStationSlot(storage: AsyncStorageLike | null, on: StationSlotEvents, keys: string[] = [STATION_STORAGE_KEY]): Promise<StationSlot> {
  if (!storage) return { storage: null, writeError: null, whenIdle: () => Promise.resolve() };

  let texts: (string | null)[];
  try {
    texts = await Promise.all(keys.map((key) => storage.getItem(key)));
  } catch (e) {
    const error = describe(e);
    const refuse = (): never => {
      throw new Error(error);
    };
    return { storage: { getItem: refuse, setItem: refuse, removeItem: refuse }, writeError: null, whenIdle: () => Promise.resolve() };
  }

  const memory = new Map<string, string>();
  texts.forEach((text, i) => {
    if (text !== null) memory.set(keys[i]!, text);
  });
  let queue: Promise<void> = Promise.resolve();

  const failures = new Map<string, string>();
  const enqueue = (key: string, task: () => Promise<void>) => {
    queue = queue
      .then(async () => {
        try {
          await task();
        } catch (e) {
          const error = describe(e);
          failures.set(key, error);
          on.writeFailed(error);
          return;
        }
        failures.delete(key);
        on.wrote();
      })
      // A throwing listener must not stop the writes queued after it.
      .catch(() => {});
  };

  return {
    get writeError() {
      return failures.values().next().value ?? null;
    },
    storage: {
      getItem: (key) => memory.get(key) ?? null,
      setItem(key, value) {
        memory.set(key, value);
        enqueue(key, () => storage.setItem(key, value));
      },
      removeItem(key) {
        memory.delete(key);
        enqueue(key, () => storage.removeItem(key));
      },
    },
    async whenIdle() {
      // Writes queued while waiting extend the queue: wait until it stops growing.
      let tail: Promise<void>;
      do {
        tail = queue;
        await tail;
      } while (tail !== queue);
    },
  };
}
