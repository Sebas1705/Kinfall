import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { SlotAction } from '@kinfall/core/models/station';
import { setLang } from '@kinfall/core/platform/i18n';
import { STATION_ATTEMPTS_KEY, STATION_DAILY_KEY } from '@kinfall/core/platform/stationDaily';
import { deserializeStation, serializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { fixtureState } from '@kinfall/core/station/fixtures';

import { ORDER_GUARD_MS, type StationSession } from '../../src/station/session';
import {
  failingReads,
  flush,
  gatedFirstRead,
  makeStationSession,
  STATION_KEY,
  stationStorage,
} from '../../test-support/stationFixtures';

afterEach(() => setLang('en'));

function enabled(session: StationSession, skip = 0): SlotAction {
  const a = session.getSnapshot().actions.filter((x) => x.enabled)[skip];
  if (!a) throw new Error('no enabled order');
  return a;
}

function disabled(session: StationSession): SlotAction {
  const a = session.getSnapshot().actions.find((x) => !x.enabled);
  if (!a) throw new Error('no disabled order');
  return a;
}

/** Selects the first slot holding a module, whose orders (assigning crew) are enabled on a fresh plan. */
function selectModule(session: StationSession): void {
  const cell = session.getSnapshot().station!.slots.find((c) => c.state === 'module');
  if (!cell) throw new Error('no module');
  session.select(cell.slot);
}

const orders = (session: StationSession) => session.getSnapshot().station!.orders;

/** An order no real screen would offer while nothing is loaded; it must change nothing. */
const FAKE: SlotAction = { order: { type: 'hull' }, label: 'Hull', enabled: true, reason: null };

describe('station session: opening the slot', () => {
  it('a first open starts a campaign and saves it', async () => {
    const storage = stationStorage();
    const session = makeStationSession(storage);
    expect(session.getSnapshot().view).toBe('loading');
    await session.open();
    const snap = session.getSnapshot();
    expect(snap.view).toBe('station');
    expect(snap.station?.shift).toBe(1);
    expect(snap.selected).toBeNull();
    expect(snap.actions.length).toBeGreaterThan(0);
    expect(snap.arrival).toBe(1);
    expect(snap.saveWarning).toBeNull();
    // Discarding belongs to the corrupt view only.
    session.discardSave();
    expect(session.getSnapshot()).toBe(snap);
    await session.whenIdle();
    expect(storage.removes).toBe(0);
    expect(storage.writes).toHaveLength(1);
    const saved = deserializeStation(storage.data.get(STATION_KEY)!, STATION_CONTENT);
    expect(saved.ok && saved.state.seed).toBe('FRESH1');
  });

  it('re-opening resumes the exact plan, also with a write still pending', async () => {
    const storage = stationStorage('fresh');
    const clock = { now: 0 };
    const session = makeStationSession(storage, clock);
    await session.open();
    // Past the guard that the plan's arrival starts.
    clock.now += ORDER_GUARD_MS;
    storage.hold = true;
    session.act(enabled(session));
    const played = session.getSnapshot();
    expect(played.station!.orders).toBe(fixtureState('fresh').orders - 1);
    const reopening = session.open();
    expect(session.getSnapshot().view).toBe('loading');
    await flush();
    // The write is still held: the slot must not be read before it lands.
    expect(storage.writes).toHaveLength(0);
    storage.hold = false;
    storage.release();
    await reopening;
    const back = session.getSnapshot();
    expect(back.view).toBe('station');
    expect(back.station).toEqual(played.station);
    expect(back.actions).toEqual(played.actions);
    expect(back.arrival).toBe(played.arrival + 1);
    await session.whenIdle();
    // Resuming a plan writes nothing more.
    expect(storage.writes).toHaveLength(1);
    // Another session over the same storage sees the same plan.
    const other = makeStationSession(storage);
    await other.open();
    expect(other.getSnapshot().station).toEqual(played.station);
  });

  it('during a report a new session opens at the next shift', async () => {
    const storage = stationStorage('fresh');
    const session = makeStationSession(storage);
    await session.open();
    const arrived = session.getSnapshot().arrival;
    session.endPlan();
    const report = session.getSnapshot();
    expect(report.view).toBe('shift');
    expect(report.shift?.shift).toBe(1);
    expect(report.station).toBeNull();
    expect(report.actions).toEqual([]);
    expect(report.arrival).toBe(arrived + 1);
    await session.whenIdle();
    const next = makeStationSession(storage);
    await next.open();
    expect(next.getSnapshot().view).toBe('station');
    expect(next.getSnapshot().station?.shift).toBe(2);
    session.continue();
    expect(session.getSnapshot().view).toBe('station');
    expect(session.getSnapshot().station).toEqual(next.getSnapshot().station);
    expect(session.getSnapshot().arrival).toBe(arrived + 2);
  });

  it('a corrupt save shows the corrupt view and is left in place until discardSave', async () => {
    const storage = stationStorage();
    storage.data.set(STATION_KEY, 'not a station');
    const session = makeStationSession(storage);
    await session.open();
    const snap = session.getSnapshot();
    expect(snap.view).toBe('corrupt');
    expect(snap.station).toBeNull();
    expect(snap.actions).toEqual([]);
    expect(snap.arrival).toBe(1);
    // Nothing reachable from the corrupt view may overwrite or delete it, abandon included.
    session.select(0);
    session.act(FAKE);
    session.endPlan();
    session.continue();
    session.abandon();
    session.refresh();
    await session.whenIdle();
    expect(session.getSnapshot()).toBe(snap);
    expect(storage.data.get(STATION_KEY)).toBe('not a station');
    expect(storage.writes).toEqual([]);
    expect(storage.removes).toBe(0);
    // A re-open reads it again and still finds it corrupt.
    await session.open();
    expect(session.getSnapshot().view).toBe('corrupt');
    session.discardSave();
    expect(session.getSnapshot().view).toBe('station');
    expect(session.getSnapshot().station?.shift).toBe(1);
    await session.whenIdle();
    expect(storage.removes).toBe(1);
    expect(storage.writes).toHaveLength(1);
    expect(deserializeStation(storage.data.get(STATION_KEY)!, STATION_CONTENT).ok).toBe(true);
  });

  it('an unreadable slot plays with a warning and never writes', async () => {
    const storage = stationStorage('fresh');
    const before = storage.data.get(STATION_KEY);
    let broken = true;
    const flaky = failingReads(storage, new Error('read blocked'));
    const switching = {
      getItem: (k: string) => (broken ? flaky.getItem(k) : storage.getItem(k)),
      setItem: (k: string, v: string) => storage.setItem(k, v),
      removeItem: (k: string) => storage.removeItem(k),
    };
    const clock = { now: 0 };
    const session = makeStationSession(switching, clock);
    await session.open();
    let snap = session.getSnapshot();
    expect(snap.view).toBe('station');
    expect(snap.saveWarning).toBe('read blocked');
    // A new campaign is played in memory.
    expect(snap.station?.shift).toBe(1);
    const start = orders(session);
    clock.now += ORDER_GUARD_MS;
    selectModule(session);
    session.act(enabled(session));
    expect(orders(session)).toBe(start - 1);
    session.endPlan();
    session.continue();
    clock.now += ORDER_GUARD_MS;
    session.abandon();
    session.discardSave();
    await session.whenIdle();
    expect(storage.writes).toEqual([]);
    expect(storage.removes).toBe(0);
    expect(storage.data.get(STATION_KEY)).toBe(before);
    // The next open reads again; now the save comes back.
    broken = false;
    await session.open();
    snap = session.getSnapshot();
    expect(snap.view).toBe('station');
    expect(snap.station?.orders).toBe(fixtureState('fresh').orders);
    // The read works again, so its warning is over.
    expect(snap.saveWarning).toBeNull();
  });

  it('null storage plays with a warning', async () => {
    const session = makeStationSession(null);
    await session.open();
    expect(session.getSnapshot().view).toBe('station');
    expect(session.getSnapshot().saveWarning).not.toBeNull();
    await session.whenIdle();
  });
});

describe('station session: orders', () => {
  it('two enabled orders within ORDER_GUARD_MS apply once, after it apply twice', async () => {
    const storage = stationStorage('fresh');
    const clock = { now: 1000 };
    const session = makeStationSession(storage, clock);
    await session.open();
    clock.now += ORDER_GUARD_MS;
    selectModule(session);
    const start = orders(session);
    session.act(enabled(session));
    expect(orders(session)).toBe(start - 1);
    // Any enabled order, not only the same one: the list redraws under the finger.
    clock.now += ORDER_GUARD_MS - 1;
    session.act(enabled(session, 1));
    expect(orders(session)).toBe(start - 1);
    // The guard counts from the order that applied, so the ignored tap does not extend it.
    clock.now += 1;
    session.act(enabled(session));
    expect(orders(session)).toBe(start - 2);
    await session.whenIdle();
    expect(storage.writes).toHaveLength(2);
  });

  it('an enabled order within ORDER_GUARD_MS of a plan arriving does nothing', async () => {
    // The second tap of a double tap on Continue, New run, Play or a confirm "yes" can land on an order of the new plan.
    const storage = stationStorage('fresh');
    const clock = { now: 1000 };
    const session = makeStationSession(storage, clock);
    /** Gives an enabled order of the module slot; true when it applied. */
    const tryOrder = () => {
      selectModule(session);
      const before = orders(session);
      session.act(enabled(session));
      return orders(session) === before - 1;
    };
    const waitsOutTheArrival = () => {
      expect(tryOrder()).toBe(false);
      clock.now += ORDER_GUARD_MS - 1;
      expect(tryOrder()).toBe(false);
      clock.now += 1;
      expect(tryOrder()).toBe(true);
    };
    // An open (the hub's Play, or a resume).
    await session.open();
    waitsOutTheArrival();
    // The next plan, after the report.
    clock.now += ORDER_GUARD_MS;
    session.endPlan();
    session.continue();
    expect(session.getSnapshot().station!.shift).toBe(2);
    waitsOutTheArrival();
    // A new campaign (Abandon's yes, or New run).
    clock.now += ORDER_GUARD_MS;
    session.abandon();
    waitsOutTheArrival();
    // Redraws are not arrivals: a selection or a language refresh do not start the guard.
    clock.now += ORDER_GUARD_MS;
    setLang('es');
    session.refresh();
    setLang('en');
    session.refresh();
    expect(tryOrder()).toBe(true);
    await session.whenIdle();
  });

  it('a disabled order only announces its reason', async () => {
    const storage = stationStorage('fresh');
    const clock = { now: 0 };
    const session = makeStationSession(storage, clock);
    await session.open();
    const off = disabled(session);
    const station = session.getSnapshot().station;
    session.act(off);
    expect(session.getSnapshot().announcement).toEqual({ n: 1, text: off.reason });
    // The same text again is a new announcement.
    session.act(off);
    expect(session.getSnapshot().announcement).toEqual({ n: 2, text: off.reason });
    expect(session.getSnapshot().station).toBe(station);
    // A disabled order does not arm the guard (only the plan's arrival did, and that is over).
    clock.now += ORDER_GUARD_MS;
    const start = orders(session);
    session.act(enabled(session));
    expect(orders(session)).toBe(start - 1);
    expect(session.getSnapshot().announcement?.n).toBe(3);
    await session.whenIdle();
    expect(storage.writes).toHaveLength(1);
  });

  it('one warning per failure streak, cleared by a good write', async () => {
    const storage = stationStorage();
    const clock = { now: 0 };
    const session = makeStationSession(storage, clock);
    storage.failNext = [new Error('disk full 1'), new Error('disk full 2')];
    await session.open();
    await session.whenIdle();
    expect(session.getSnapshot().saveWarning).toBe('disk full 1');
    session.dismissSaveWarning();
    expect(session.getSnapshot().saveWarning).toBeNull();
    clock.now += ORDER_GUARD_MS;
    selectModule(session);
    // Same streak: no second warning.
    session.act(enabled(session));
    await session.whenIdle();
    expect(session.getSnapshot().saveWarning).toBeNull();
    // A good write ends the streak; the next failure warns again.
    clock.now += ORDER_GUARD_MS;
    session.act(enabled(session));
    await session.whenIdle();
    expect(session.getSnapshot().saveWarning).toBeNull();
    storage.failNext = [new Error('disk full 3')];
    session.endPlan();
    await session.whenIdle();
    expect(session.getSnapshot().saveWarning).toBe('disk full 3');
    // A re-open keeps the streak: the warning stays until a good write.
    await session.open();
    expect(session.getSnapshot().saveWarning).toBe('disk full 3');
    session.endPlan();
    await session.whenIdle();
    expect(session.getSnapshot().saveWarning).toBeNull();
  });

  it('actions before open resolves do nothing', async () => {
    const storage = stationStorage('fresh');
    const gated = gatedFirstRead(storage);
    const session = makeStationSession(gated);
    const opening = session.open();
    await flush();
    const loading = session.getSnapshot();
    expect(loading.view).toBe('loading');
    session.select(0);
    session.act(FAKE);
    session.endPlan();
    session.continue();
    session.abandon();
    session.discardSave();
    session.refresh();
    expect(session.getSnapshot()).toBe(loading);
    gated.releaseRead();
    await opening;
    const snap = session.getSnapshot();
    expect(snap.view).toBe('station');
    expect(snap.selected).toBeNull();
    expect(snap.station?.orders).toBe(fixtureState('fresh').orders);
    expect(snap.arrival).toBe(1);
    await session.whenIdle();
    expect(storage.writes).toEqual([]);
    expect(storage.removes).toBe(0);
  });

  it('the older of two overlapping opens changes nothing', async () => {
    const storage = stationStorage('fresh');
    const gated = gatedFirstRead(storage);
    const session = makeStationSession(gated);
    const older = session.open();
    await flush();
    const newer = session.open();
    await newer;
    const snap = session.getSnapshot();
    expect(snap.view).toBe('station');
    expect(snap.arrival).toBe(1);
    gated.releaseRead();
    await older;
    await session.whenIdle();
    expect(session.getSnapshot()).toBe(snap);
    expect(storage.writes).toEqual([]);
  });

  it("refresh after setLang('es') re-labels without changing view, selection or arrival", async () => {
    const storage = stationStorage('t1one');
    const session = makeStationSession(storage);
    await session.open();
    session.select(5);
    const en = session.getSnapshot();
    expect(en.selected).toBe(5);
    setLang('es');
    session.refresh();
    const es = session.getSnapshot();
    expect(es.view).toBe('station');
    expect(es.selected).toBe(5);
    expect(es.arrival).toBe(en.arrival);
    expect(es.station!.slots[5]!.label).not.toBe(en.station!.slots[5]!.label);
    expect(es.actions.map((a) => a.order)).toEqual(en.actions.map((a) => a.order));
    expect(es.actions[0]!.label).not.toBe(en.actions[0]!.label);
    // The report re-labels too, without counting as a new arrival.
    session.endPlan();
    const report = session.getSnapshot();
    setLang('en');
    session.refresh();
    expect(session.getSnapshot().view).toBe('shift');
    expect(session.getSnapshot().arrival).toBe(report.arrival);
    expect(session.getSnapshot().shift).not.toEqual(report.shift);
    await session.whenIdle();
    expect(storage.data.get(STATION_KEY)).not.toBe(serializeStation(fixtureState('t1one')));
  });
});

describe('station session: the announcement', () => {
  /** Gives one enabled order (a fresh plan: assign crew) so that an announcement is showing; returns its number. */
  function announceOne(session: StationSession, clock: { now: number }): number {
    clock.now += ORDER_GUARD_MS;
    selectModule(session);
    session.act(enabled(session));
    const a = session.getSnapshot().announcement;
    if (!a) throw new Error('nothing announced');
    return a.n;
  }

  it('clearAnnouncement empties the line once; the next number still grows', async () => {
    const clock = { now: 0 };
    const session = makeStationSession(stationStorage('fresh'), clock);
    await session.open();
    const last = announceOne(session, clock);
    const listener = jest.fn();
    session.subscribe(listener);
    session.clearAnnouncement();
    expect(session.getSnapshot().announcement).toBeNull();
    session.clearAnnouncement();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(announceOne(session, clock)).toBeGreaterThan(last);
  });

  it('is cleared by a new campaign, a discard, a language refresh, a new shift, the next plan and a re-open; its number keeps growing', async () => {
    const clock = { now: 0 };
    const storage = stationStorage('fresh');
    const session = makeStationSession(storage, clock);
    await session.open();
    let last = announceOne(session, clock);

    session.abandon();
    expect(session.getSnapshot().announcement).toBeNull();
    let n = announceOne(session, clock);
    expect(n).toBeGreaterThan(last);
    last = n;

    setLang('es');
    session.refresh();
    expect(session.getSnapshot().announcement).toBeNull();
    setLang('en');
    n = announceOne(session, clock);
    expect(n).toBeGreaterThan(last);
    last = n;

    session.endPlan();
    expect(session.getSnapshot().view).toBe('shift');
    expect(session.getSnapshot().announcement).toBeNull();
    session.continue();
    expect(session.getSnapshot().announcement).toBeNull();
    n = announceOne(session, clock);
    expect(n).toBeGreaterThan(last);
    last = n;

    await session.open();
    expect(session.getSnapshot().announcement).toBeNull();
    n = announceOne(session, clock);
    expect(n).toBeGreaterThan(last);
  });

  it('is cleared when a corrupt save is discarded', async () => {
    const storage = stationStorage();
    storage.data.set(STATION_KEY, 'not a station');
    const clock = { now: 0 };
    const session = makeStationSession(storage, clock);
    await session.open();
    expect(session.getSnapshot().view).toBe('corrupt');
    session.discardSave();
    expect(session.getSnapshot().announcement).toBeNull();
    const first = announceOne(session, clock);
    expect(first).toBeGreaterThan(0);
  });
});

describe('station session: unsaved campaign and daily slots', () => {
  const clock = { now: Date.UTC(2026, 11, 10, 12) };

  it('restores progress and warnings separately when switching between slots with failed writes', async () => {
    const storage = stationStorage('fresh');
    const saved = new Map(storage.data);
    const session = makeStationSession(storage, clock);
    await session.open();
    storage.failNext = [new Error('campaign write failed')];
    session.endPlan();
    session.continue();
    await session.whenIdle();
    const campaign = session.getSnapshot().station;
    expect(campaign?.shift).toBe(2);
    session.dismissSaveWarning();

    await session.openDailyPanel();
    expect(session.getSnapshot().saveWarning).toBeNull();
    const date = session.today();
    storage.failNext = Array.from({ length: 3 }, () => new Error('daily write failed'));
    session.playDaily(date, true);
    session.endPlan();
    session.continue();
    await session.whenIdle();
    const daily = session.getSnapshot().station;
    expect(daily?.shift).toBe(2);
    session.dismissSaveWarning();

    await session.open();
    expect(session.getSnapshot().station).toEqual(campaign);
    expect(session.getSnapshot().saveWarning).toBe('campaign write failed');
    await session.openDailyPanel();
    expect(session.getSnapshot().panel?.resume?.date).toBe(date);
    expect(session.getSnapshot().saveWarning).toBe('daily write failed');
    session.playDaily(date, false);
    expect(session.getSnapshot().station).toEqual(daily);
    await session.whenIdle();
    expect(storage.data).toEqual(saved);
  });

  it('retains a failed counter write after the daily save lands, then reads again once both keys are saved', async () => {
    const storage = stationStorage('fresh');
    const read = jest.spyOn(storage, 'getItem');
    const session = makeStationSession(storage, clock);
    await session.open();
    await session.openDailyPanel();
    const date = session.today();
    storage.failNext = [new Error('counter write failed')];
    session.playDaily(date, true);
    await session.whenIdle();
    expect(storage.data.has(STATION_DAILY_KEY)).toBe(true);
    expect(storage.data.has(STATION_ATTEMPTS_KEY)).toBe(false);
    expect(session.getSnapshot().saveWarning).toBe('counter write failed');

    await session.open();
    read.mockClear();
    await session.openDailyPanel();
    expect(read).not.toHaveBeenCalled();
    session.playDaily(date, false);
    session.abandon();
    await session.whenIdle();
    expect(session.getSnapshot().saveWarning).toBeNull();
    expect(JSON.parse(storage.data.get(STATION_ATTEMPTS_KEY)!)).toEqual({ [date]: 2 });

    await session.openDailyPanel();
    expect(read.mock.calls.map(([key]) => key)).toEqual([STATION_DAILY_KEY, STATION_ATTEMPTS_KEY]);
    expect(session.getSnapshot().panel?.resume?.date).toBe(date);
  });
});
