// Station controller (presentation side, shared by the web and a future Android client): owns the
// campaign state, saves after every accepted order, and drives a UI port. No DOM, no timers; the
// storage, the seed source and the UI are injected. The engine never sees a clock or a random source.
import { STATION_REJECT_KEYS } from '../platform/strings.station';
import { t } from '../platform/i18n';
import type { StorageLike } from '../platform/runStorage';
import { STATION_DAILY_KEY, type DailyBook } from '../platform/stationDaily';
import { createStationStorage } from '../platform/stationStorage';
import { dailySeed, seedDate } from '../station/daily';
import { advance, endPlan as engineEndPlan } from '../station/game';
import { applyOrder } from '../station/orders';
import { createStation } from '../station/state';
import type { StationState } from '../station/state';
import type { StationContent } from '../station/types';
import { buildShiftModel, buildStationEndModel, buildStationModel, globalActions, slotActions } from './station';
import type { DailyTag, ShiftModel, SlotAction, StationEndModel, StationModel } from './station';
import { resultCard } from './stationDaily';

export interface StationUi {
  showStation(m: StationModel, opts: { focus: boolean }): void;
  showShift(m: ShiftModel): void;
  showEnd(m: StationEndModel): void;
  showSavePrompt(kind: 'corrupt' | 'unavailable', error: string): void;
  announce(message: string): void;
  /** Non-blocking: an autosave failed (called once per failing streak, again after a success then a failure). */
  saveFailed(error: string): void;
}

export interface StationControllerDeps {
  content: StationContent;
  storage: StorageLike | null;
  ui: StationUi;
  newSeed: () => string;
  /**
   * Plays the daily challenge of `date` in the daily slot instead of the campaign. `start` resumes the slot when it
   * holds that day and starts an attempt otherwise, or always with `fresh`; `newCampaign` is then "try again".
   */
  daily?: { date: string; book: DailyBook; fresh?: boolean };
}

export interface StationController {
  /**
   * Resumes a valid save, otherwise starts a new campaign. A corrupt save is left in place and prompts;
   * after that there is no state, so select/act/endPlan/refresh do nothing until discardSave or newCampaign.
   */
  start(): void;
  newCampaign(): void;
  select(slot: number | null): void;
  act(action: SlotAction): void;
  endPlan(): void;
  continue(): void;
  discardSave(): void;
  /** Re-renders the current phase (after a language change) without changing state. */
  refresh(): void;
  current(): 'station' | 'shift' | 'end';
  /** The selected slot, or null. */
  selected(): number | null;
  /** The orders to offer for the selected slot (global ones only when none is selected). */
  actions(): SlotAction[];
}

export function createStationController(deps: StationControllerDeps): StationController {
  const { content, ui, newSeed, daily } = deps;
  const store = createStationStorage(deps.storage, content, daily ? STATION_DAILY_KEY : undefined);
  const dailyTag = (): { daily?: DailyTag } => (daily ? { daily: { date: daily.date, heading: t('station.daily.heading', { date: daily.date }) } } : {});
  let state: StationState | null = null;
  // The resolved shift, kept in memory while its report is on screen. The slot already holds the next plan.
  let resolved: StationState | null = null;
  let phase: 'station' | 'shift' | 'end' = 'station';
  let selectedSlot: number | null = null;
  let attempt = 1;

  function showStation(focus: boolean): void {
    if (state) ui.showStation({ ...buildStationModel(state, content), ...dailyTag() }, { focus });
  }

  function showEnd(): void {
    if (!state || state.result === null) return;
    const card = daily ? { card: resultCard(state, content, attempt) } : {};
    ui.showEnd({ ...buildStationEndModel(state, content), ...dailyTag(), ...card });
  }

  /** Shows the screen for `state` as loaded or just created: the plan, or the end of a finished run. */
  function present(focus: boolean): void {
    if (!state) return;
    resolved = null;
    if (state.phase === 'ended') {
      phase = 'end';
      showEnd();
    } else {
      phase = 'station';
      showStation(focus);
    }
  }

  let saveFailing = false;

  function save(): void {
    if (!state) return;
    const r = store.save(state);
    if (r.ok) saveFailing = false;
    else if (!saveFailing) {
      saveFailing = true;
      ui.saveFailed(r.error);
    }
  }

  function begin(): void {
    if (daily) attempt = daily.book.recordStart(daily.date);
    state = daily ? createStation(dailySeed(daily.date), 'daily', content) : createStation(newSeed(), 'campaign', content);
    selectedSlot = null;
    save();
    present(true);
  }

  function start(): void {
    const loaded = store.load();
    // A readable slot that is not the day asked for (or a request to start over) is replaced; a damaged one prompts first.
    const replace = daily !== undefined && loaded.kind === 'ok' && (daily.fresh === true || seedDate(loaded.state.seed) !== daily.date);
    if (replace) {
      begin();
    } else if (loaded.kind === 'ok') {
      state = loaded.state;
      if (daily) attempt = daily.book.attempts(daily.date) || 1;
      selectedSlot = null;
      // A save normally holds a plan or the final state; a stray report is moved on to its next plan.
      if (state.phase === 'report') state = advance(state, content);
      if (state.phase === 'report') {
        // A report on the final shift has nowhere to go: the save is not one this controller could have written.
        state = null;
        ui.showSavePrompt('corrupt', 'Station save is stuck in a report with no next shift.');
        return;
      }
      if (loaded.state !== state) save();
      present(true);
    } else if (loaded.kind === 'none') {
      begin();
    } else if (loaded.kind === 'unavailable') {
      ui.showSavePrompt('unavailable', loaded.error);
      // One notice per cause: the prompt already said saving is off, so the latch starts closed.
      saveFailing = true;
      begin();
    } else {
      ui.showSavePrompt('corrupt', loaded.error);
    }
  }

  function rejectionReason(error: string | undefined): string {
    return t((error !== undefined ? STATION_REJECT_KEYS[error] : undefined) ?? 'station.reject.invalid');
  }

  return {
    start,
    newCampaign: begin,
    select(slot) {
      if (phase !== 'station' || !state) return;
      if (slot !== null && (!Number.isInteger(slot) || slot < 0 || slot >= state.slots.length)) return;
      selectedSlot = slot;
      showStation(false);
    },
    act(action) {
      if (phase !== 'station' || !state) return;
      if (!action.enabled) {
        if (action.reason !== null) ui.announce(action.reason);
        return;
      }
      const r = applyOrder(state, action.order, content);
      if (!r.ok) {
        ui.announce(rejectionReason(r.error));
        return;
      }
      state = r.state;
      save();
      showStation(false);
      // After the redraw (which announces the screen), so the result of the order is what is read.
      ui.announce(t('station.done', { order: action.label, n: state.orders }));
    },
    endPlan() {
      if (phase !== 'station' || !state || state.phase !== 'plan') return;
      const after = engineEndPlan(state, content);
      resolved = after;
      // Save the next plan (or the final state) now: a reload mid-report resumes there, not at a repeat.
      state = after.phase === 'ended' ? after : advance(after, content);
      selectedSlot = null;
      save();
      phase = 'shift';
      ui.showShift({ ...buildShiftModel(after, content), ...dailyTag() });
    },
    continue() {
      if (phase !== 'shift' || !state) return;
      resolved = null;
      present(true);
    },
    discardSave() {
      store.clear();
      begin();
    },
    refresh() {
      if (!state) return;
      if (phase === 'shift' && resolved) ui.showShift({ ...buildShiftModel(resolved, content), ...dailyTag() });
      else if (phase === 'end') showEnd();
      else showStation(false);
    },
    current: () => phase,
    selected: () => selectedSlot,
    actions() {
      if (!state || phase !== 'station') return [];
      return selectedSlot === null ? globalActions(state, content) : slotActions(state, content, selectedSlot);
    },
  };
}
