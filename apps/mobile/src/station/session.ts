// Station session: the mobile adapter of the core station controller's StationUi port, without any UI.
// It opens the save slot (slot.ts), runs the controller over it and publishes an immutable snapshot
// that React reads through useSyncExternalStore (see useStationSession.tsx). Plain TypeScript:
// unit-testable without React.
//
// Opening: every open waits for the writes of the previous slot to settle, then reuses a slot with
// failed writes or reads it again. Until it has, every action is ignored (the view is 'loading'). When opens
// overlap, only the latest one starts a controller; an older one that finishes later changes nothing.
//
// Saves: a write that fails shows one warning per failure streak (the snapshot carries the storage's
// text; the screen builds the sentence). Successful writes clear it once every failed key is saved.
// An unreadable slot is played in memory with a warning, and the next open reads it again. A corrupt
// save stays in place until discardSave (the confirmed discard of the corrupt view).
import { buildDailyPanel, codeErrorText, codeIntent, type DailyPanelModel } from '@kinfall/core/models/stationDaily';
import type { ShiftModel, SlotAction, StationEndModel, StationModel } from '@kinfall/core/models/station';
import { createStationController, type StationController, type StationUi } from '@kinfall/core/models/stationController';
import type { AsyncStorageLike } from '@kinfall/core/platform/asyncRunStorage';
import { registerStrings } from '@kinfall/core/platform/registerStrings';
import { createDailyBook, STATION_ATTEMPTS_KEY, STATION_DAILY_KEY, type DailyBook } from '@kinfall/core/platform/stationDaily';
import { stationEn, stationEs } from '@kinfall/core/platform/strings.station';
import { parseShareCode, utcDate } from '@kinfall/core/station/daily';
import type { StationContent } from '@kinfall/core/station/types';

import { openStationSlot, type StationSlot } from './slot';

registerStrings(stationEn, stationEs);

/**
 * After an enabled order applies, and after a plan arrives (an open, the next shift, a new campaign), enabled orders
 * are ignored for this long: a double tap, a list redrawn under the finger, or the second tap of the press that
 * brought the plan landing on one of its orders.
 */
export const ORDER_GUARD_MS = 400;

export type StationView = 'loading' | 'station' | 'shift' | 'end' | 'corrupt' | 'panel';

export interface StationSnapshot {
  view: StationView;
  /** True on the daily challenge's screens (its panel, plan, report, end or damaged save). */
  daily: boolean;
  /** The daily panel, on the 'panel' view only. */
  panel: DailyPanelModel | null;
  station: StationModel | null;
  shift: ShiftModel | null;
  end: StationEndModel | null;
  /** The selected slot on the plan, or null. */
  selected: number | null;
  /** The orders offered for the selection (the global ones without one); empty off the plan. */
  actions: SlotAction[];
  /** The latest message for screen readers; `n` grows with every one, so a repeated text is announced again. */
  announcement: { n: number; text: string } | null;
  /** Storage error text; the screen builds the sentence. Shown until dismissed or a save succeeds. */
  saveWarning: string | null;
  /** Bumped when a screen is newly shown (and should take the focus), not on redraws. */
  arrival: number;
}

export interface StationSession {
  getSnapshot(): StationSnapshot;
  subscribe(listener: () => void): () => void;
  /** Waits for pending writes, opens the campaign slot and starts the controller. */
  open(): Promise<void>;
  /** Opens the daily slot and shows the panel; `open` goes back to the campaign. */
  openDailyPanel(): Promise<void>;
  /** From the panel: plays `date`, resuming its attempt unless `fresh`. */
  playDaily(date: string, fresh: boolean): void;
  /** From the panel. */
  submitCode(text: string): CodeResult;
  /** The current UTC date, by the session's clock. */
  today(): string;
  select(slot: number | null): void;
  act(action: SlotAction): void;
  endPlan(): void;
  continue(): void;
  /** Starts a new campaign over the current one (plan, report or end). Never over a corrupt save. */
  abandon(): void;
  /** The corrupt view's confirmed discard: removes the save and starts a new campaign. */
  discardSave(): void;
  /** Re-labels the visible screen after a language change; view, selection and arrival stay. */
  refresh(): void;
  dismissSaveWarning(): void;
  /** Empties the message line (for a message already delivered elsewhere: a reason said in the build sheet). */
  clearAnnouncement(): void;
  /** Resolves once the latest open has finished and every queued write has landed. */
  whenIdle(): Promise<void>;
}

/** What became of a typed code: refused (why), waiting for a confirmation, or taken. */
export type CodeResult = { error: string } | { confirm: () => void } | null;

export interface StationSessionDeps {
  content: StationContent;
  storage: AsyncStorageLike | null;
  newSeed: () => string;
  /** Clock for the order guard (Date.now by default). */
  now?: () => number;
}

const EMPTY: StationSnapshot = {
  view: 'loading',
  daily: false,
  panel: null,
  station: null,
  shift: null,
  end: null,
  selected: null,
  actions: [],
  announcement: null,
  saveWarning: null,
  arrival: 0,
};

export function createStationSession(deps: StationSessionDeps): StationSession {
  const { content } = deps;
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  let snap: StationSnapshot = EMPTY;

  /** The controller of the latest open, null while an open is in progress. */
  let controller: StationController | null = null;
  let slot: StationSlot | null = null;
  /** The daily book over the installed slot, when that slot is the daily one. */
  let book: DailyBook | null = null;
  /** The latest campaign and daily slots, reusable while any of their writes have failed. */
  const slots = new Map<boolean, StationSlot>();
  /** Bumped by every open: an open that is no longer the latest installs nothing. */
  let generation = 0;
  let latestOpen: Promise<void> = Promise.resolve();

  /** True from a failed save until the next good one (one warning per streak). */
  let saveFailing = false;
  /** True while the warning shown is the one of an unreadable slot (a good read clears it). */
  let readWarning = false;
  let announced = 0;
  let lastOrderAt: number | null = null;
  /** True while re-labelling: redraws are not arrivals. */
  let refreshing = false;

  // Changes made during one controller call are published once, at its end.
  let depth = 0;
  let dirty = false;
  const emit = () => {
    for (const l of [...listeners]) l();
  };
  const set = (patch: Partial<StationSnapshot>) => {
    snap = { ...snap, ...patch };
    if (depth > 0) dirty = true;
    else emit();
  };
  const batch = (fn: () => void) => {
    depth++;
    try {
      fn();
    } finally {
      depth--;
    }
    if (depth === 0 && dirty) {
      dirty = false;
      emit();
    }
  };

  const arrive = (focus: boolean) => (focus && !refreshing ? snap.arrival + 1 : snap.arrival);
  /**
   * A new screen (a focused arrival) starts with an empty message line: the last order's line belongs
   * to the plan it was given on. `announced` is never reset, so the next message still gets a new `n`.
   */
  const fresh = (focus: boolean) => (focus && !refreshing ? { announcement: null } : {});

  const writeFailed = (error: string) => {
    if (saveFailing) return;
    saveFailing = true;
    readWarning = false;
    set({ saveWarning: error });
  };

  const wrote = () => {
    if (!saveFailing) return;
    saveFailing = false;
    readWarning = false;
    if (snap.saveWarning !== null) set({ saveWarning: null });
  };

  function makeUi(c: () => StationController): StationUi {
    return {
      showStation(m, opts) {
        // A newly shown plan starts the order guard: the second tap of the press that brought it (Continue, New run,
        // Play, a confirmation's yes) may land on one of its orders. A redraw (a selection, an order, a language) does not.
        if (opts.focus && !refreshing) lastOrderAt = now();
        set({ view: 'station', station: m, shift: null, end: null, selected: c().selected(), actions: c().actions(), arrival: arrive(opts.focus), ...fresh(opts.focus) });
      },
      showShift(m) {
        set({ view: 'shift', station: null, shift: m, end: null, selected: null, actions: [], arrival: arrive(true), ...fresh(true) });
      },
      showEnd(m) {
        set({ view: 'end', station: null, shift: null, end: m, selected: null, actions: [], arrival: arrive(true), ...fresh(true) });
      },
      showSavePrompt(kind, error) {
        if (kind === 'unavailable') {
          // The prompt is the notice of this open; writes are off, so the streak starts now.
          saveFailing = true;
          readWarning = true;
          set({ saveWarning: error });
          return;
        }
        set({ view: 'corrupt', station: null, shift: null, end: null, selected: null, actions: [], arrival: arrive(true), ...fresh(true) });
      },
      announce(message) {
        set({ announcement: { n: ++announced, text: message } });
      },
      saveFailed: writeFailed,
    };
  }

  /** The controller when the current view lets `views` drive it. */
  const live = (...views: StationView[]): StationController | null => (controller && views.includes(snap.view) ? controller : null);

  async function doOpen(daily: boolean): Promise<void> {
    const gen = ++generation;
    controller = null;
    book = null;
    if (snap.view !== 'loading' || snap.announcement !== null) {
      set({ view: 'loading', panel: null, station: null, shift: null, end: null, selected: null, actions: [], announcement: null });
    }
    // Never read the slot under writes of the previous controller that have not landed yet.
    const previous = slot;
    if (previous) await previous.whenIdle();
    if (gen !== generation) return;
    const cached = slots.get(daily);
    const opened: StationSlot = cached && cached.writeError !== null
      ? cached
      : await openStationSlot(
          deps.storage,
          {
            writeFailed: (e) => {
              if (slot === opened) writeFailed(e);
            },
            wrote: () => {
              if (slot === opened && opened.writeError === null) wrote();
            },
          },
          daily ? [STATION_DAILY_KEY, STATION_ATTEMPTS_KEY] : undefined,
        );
    if (gen !== generation) return;
    slot = opened;
    slots.set(daily, opened);
    // The campaign and the daily are saved apart: a warning, and the streak that silences the next, belong to one slot.
    if (daily !== snap.daily) {
      saveFailing = false;
      readWarning = false;
      if (snap.saveWarning !== null) set({ saveWarning: null });
    }
    const writeError = opened.writeError;
    if (writeError !== null) {
      saveFailing = true;
      readWarning = false;
      if (snap.saveWarning !== writeError) set({ saveWarning: writeError });
    }
    lastOrderAt = null;
    if (daily) {
      book = createDailyBook(opened.storage, content);
      set({ view: 'panel', daily: true, panel: buildDailyPanel(book, utcDate(now())), arrival: snap.arrival + 1, announcement: null });
      return;
    }
    if (snap.daily) set({ daily: false });
    install(opened);
  }

  /** Installs a controller over `opened` (the campaign, or with `day` the daily) and starts it. */
  function install(opened: StationSlot, day?: { date: string; book: DailyBook; fresh: boolean }): void {
    const c: StationController = createStationController({ content, storage: opened.storage, ui: makeUi(() => c), newSeed: deps.newSeed, daily: day });
    controller = c;
    // The warning of an earlier unreadable open lasts only until a read works (start prompts again if not).
    const earlierReadWarning = readWarning;
    readWarning = false;
    batch(() => {
      c.start();
      if (earlierReadWarning && !readWarning) {
        saveFailing = false;
        if (snap.saveWarning !== null) set({ saveWarning: null });
      }
    });
  }

  const playDaily = (date: string, fresh: boolean) => {
    // Only the panel starts a day, once: the controller takes over from it.
    if (snap.view !== 'panel' || !slot || !book) return;
    const opened = slot;
    const day = { date, book, fresh };
    batch(() => {
      set({ view: 'loading', panel: null });
      install(opened, day);
    });
  };

  const session: StationSession = {
    getSnapshot: () => snap,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    openDailyPanel() {
      const p = doOpen(true);
      latestOpen = p;
      return p;
    },
    playDaily,
    today: () => utcDate(now()),
    submitCode(text) {
      if (snap.view !== 'panel' || !book) return null;
      const parsed = parseShareCode(text, utcDate(now()));
      if (!parsed.ok) {
        const error = codeErrorText(parsed.error);
        set({ announcement: { n: ++announced, text: error } });
        return { error };
      }
      const intent = codeIntent(book, parsed.date);
      const play = () => playDaily(parsed.date, intent !== 'resume');
      if (intent === 'confirm') return { confirm: play };
      play();
      return null;
    },
    open() {
      const p = doOpen(false);
      latestOpen = p;
      return p;
    },
    select(slotIndex) {
      const c = live('station');
      if (c) batch(() => c.select(slotIndex));
    },
    act(action) {
      const c = live('station');
      if (!c) return;
      if (action.enabled) {
        const t = now();
        // A clock that went back does not block orders.
        if (lastOrderAt !== null && t >= lastOrderAt && t - lastOrderAt < ORDER_GUARD_MS) return;
        lastOrderAt = t;
      }
      batch(() => c.act(action));
    },
    endPlan() {
      const c = live('station');
      if (c) batch(() => c.endPlan());
    },
    continue() {
      const c = live('shift');
      if (c) batch(() => c.continue());
    },
    abandon() {
      const c = live('station', 'shift', 'end');
      if (c) batch(() => c.newCampaign());
    },
    discardSave() {
      const c = live('corrupt');
      if (c) batch(() => c.discardSave());
    },
    refresh() {
      if (snap.view === 'panel' && book) {
        set({ panel: buildDailyPanel(book, utcDate(now())), announcement: null });
        return;
      }
      const c = live('station', 'shift', 'end');
      if (!c) return;
      refreshing = true;
      try {
        // The last line was written in the old language: drop it rather than leave it untranslated.
        batch(() => {
          if (snap.announcement !== null) set({ announcement: null });
          c.refresh();
        });
      } finally {
        refreshing = false;
      }
    },
    dismissSaveWarning() {
      if (snap.saveWarning !== null) set({ saveWarning: null });
    },
    clearAnnouncement() {
      if (snap.announcement !== null) set({ announcement: null });
    },
    async whenIdle() {
      // An open or a write started while waiting extends the wait: stop when nothing new appeared.
      let open: Promise<void>;
      let current: StationSlot | null;
      do {
        open = latestOpen;
        await open;
        current = slot;
        if (current) await current.whenIdle();
      } while (open !== latestOpen || current !== slot);
    },
  };
  return session;
}
