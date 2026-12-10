import { beforeAll, describe, expect, it } from 'vitest';
import type { ShiftModel, SlotAction, StationEndModel, StationModel } from '../../src/models/station';
import { globalActions, slotActions } from '../../src/models/station';
import { createStationController } from '../../src/models/stationController';
import type { StationUi } from '../../src/models/stationController';
import { setLang } from '../../src/platform/i18n';
import { registerStrings } from '../../src/platform/registerStrings';
import type { StorageLike } from '../../src/platform/runStorage';
import { createStationStorage, STATION_STORAGE_KEY } from '../../src/platform/stationStorage';
import { stationEn, stationEs } from '../../src/platform/strings.station';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { advance, endPlan } from '../../src/station/game';
import { serializeStation, validateStation } from '../../src/station/codec';
import { createStation, eventForShift } from '../../src/station/state';

const C = STATION_CONTENT;

beforeAll(() => {
  registerStrings(stationEn, stationEs);
  setLang('en');
});

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

interface Calls {
  station: { m: StationModel; focus: boolean }[];
  shift: ShiftModel[];
  end: StationEndModel[];
  prompt: { kind: string; error: string }[];
  announce: string[];
  saveFailed: string[];
}

function fakeUi(): { ui: StationUi; calls: Calls } {
  const calls: Calls = { station: [], shift: [], end: [], prompt: [], announce: [], saveFailed: [] };
  const ui: StationUi = {
    showStation: (m, opts) => void calls.station.push({ m, focus: opts.focus }),
    showShift: (m) => void calls.shift.push(m),
    showEnd: (m) => void calls.end.push(m),
    showSavePrompt: (kind, error) => void calls.prompt.push({ kind, error }),
    announce: (message) => void calls.announce.push(message),
    saveFailed: (error) => void calls.saveFailed.push(error),
  };
  return { ui, calls };
}

function setup(store: StorageLike | null = fakeStorage(), seeds = ['s1', 's2', 's3', 's4']) {
  const { ui, calls } = fakeUi();
  let i = 0;
  const controller = createStationController({ content: C, storage: store, ui, newSeed: () => seeds[i++ % seeds.length]! });
  const slot = createStationStorage(store, C);
  return { controller, calls, slot, store };
}

function savedState(slot: ReturnType<typeof createStationStorage>) {
  const r = slot.load();
  if (r.kind !== 'ok') throw new Error(`no saved state: ${r.kind}`);
  return r.state;
}

function playOut(h: ReturnType<typeof setup>): void {
  for (let i = 0; i < 100 && h.calls.end.length === 0; i++) {
    h.controller.endPlan();
    h.controller.continue();
  }
}

describe('createStationController', () => {
  it('starts a fresh campaign when there is no save', () => {
    const { controller, calls, slot } = setup();
    controller.start();
    expect(controller.current()).toBe('station');
    expect(calls.station).toHaveLength(1);
    expect(calls.station[0]!.m.shift).toBe(1);
    expect(calls.station[0]!.focus).toBe(true);
    expect(hashStation(savedState(slot))).toBe(hashStation(createStation('s1', 'campaign', C)));
  });

  it('changes the model and saves after an accepted order', () => {
    const { controller, calls, slot } = setup();
    controller.start();
    const before = calls.station.at(-1)!.m;
    const act = slotActions(createStation('s1', 'campaign', C), C, 7).find((a) => a.enabled && a.order.type !== 'hull');
    expect(act).toBeDefined();
    controller.act(act!);
    const after = calls.station.at(-1)!.m;
    expect(after.orders).toBe(before.orders - 1);
    expect(savedState(slot).orders).toBe(before.orders - 1);
  });

  it('announces every accepted order with its label and the orders left (en and es)', () => {
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      const { controller, calls } = setup();
      controller.start();
      controller.select(7);
      const build = controller.actions().find((a) => a.enabled && a.order.type === 'build')!;
      controller.act(build);
      expect(calls.announce).toEqual([lang === 'en' ? `${build.label} done. Orders left: 3` : `${build.label}: hecho. Órdenes restantes: 3`]);
    }
    setLang('en');
  });

  it('announces a rejected order and changes nothing', () => {
    const { controller, calls, slot } = setup();
    controller.start();
    const hash = hashStation(savedState(slot));
    const shown = calls.station.length;
    const bad: SlotAction = { order: { type: 'repair', slot: 19 }, label: 'x', enabled: true, reason: null };
    controller.act(bad);
    expect(calls.announce).toHaveLength(1);
    expect(calls.announce[0]!.length).toBeGreaterThan(0);
    expect(hashStation(savedState(slot))).toBe(hash);
    expect(calls.station).toHaveLength(shown);
    // A disabled action announces its own reason without touching the engine.
    controller.act({ order: { type: 'hull' }, label: 'h', enabled: false, reason: 'No credits.' });
    expect(calls.announce.at(-1)).toBe('No credits.');
  });

  it('endPlan shows the report, saves the next plan at once, and continue shows it', () => {
    const { controller, calls, slot } = setup();
    controller.start();
    controller.endPlan();
    expect(controller.current()).toBe('shift');
    expect(calls.shift).toHaveLength(1);
    expect(calls.shift[0]!.shift).toBe(1);
    const saved = savedState(slot);
    expect(saved.shift).toBe(2);
    expect(saved.phase).toBe('plan');
    controller.continue();
    expect(controller.current()).toBe('station');
    expect(calls.station.at(-1)!.m.shift).toBe(2);
    expect(calls.station.at(-1)!.focus).toBe(true);
    expect(savedState(slot).shift).toBe(2);
  });

  it('resumes at the next plan after a reload mid-report, without repeating the report', () => {
    const store = fakeStorage();
    const first = setup(store);
    first.controller.start();
    first.controller.endPlan();
    const second = setup(store);
    second.controller.start();
    expect(second.controller.current()).toBe('station');
    expect(second.calls.shift).toHaveLength(0);
    expect(second.calls.station.at(-1)!.m.shift).toBe(2);
  });

  it('ignores orders and a second endPlan while the report is showing', () => {
    const { controller, calls, slot } = setup();
    controller.start();
    controller.endPlan();
    const hash = hashStation(savedState(slot));
    controller.endPlan();
    controller.act(globalActions(createStation('s1', 'campaign', C), C)[0]!);
    expect(calls.shift).toHaveLength(1);
    expect(hashStation(savedState(slot))).toBe(hash);
  });

  it('a do-nothing campaign reaches a lost end screen and never throws', () => {
    const h = setup();
    h.controller.start();
    playOut(h);
    expect(h.calls.end).toHaveLength(1);
    expect(h.calls.end[0]!.result).toBe('lost');
    expect(h.controller.current()).toBe('end');
    expect(savedState(h.slot).phase).toBe('ended');
  });

  it('keeps the final state: a reload on the end screen shows the end screen again', () => {
    const store = fakeStorage();
    const first = setup(store);
    first.controller.start();
    playOut(first);
    const second = setup(store);
    second.controller.start();
    expect(second.controller.current()).toBe('end');
    expect(second.calls.end).toHaveLength(1);
    expect(second.calls.station).toHaveLength(0);
  });

  it('newCampaign after the end replaces the slot', () => {
    const h = setup();
    h.controller.start();
    playOut(h);
    h.controller.newCampaign();
    expect(h.controller.current()).toBe('station');
    const saved = savedState(h.slot);
    expect(saved.phase).toBe('plan');
    expect(saved.shift).toBe(1);
    expect(saved.seed).toBe('s2');
  });

  it('refresh re-emits the current screen without changing state', () => {
    const { controller, calls, slot } = setup();
    controller.start();
    const hash = hashStation(savedState(slot));
    const n = calls.station.length;
    controller.refresh();
    expect(calls.station).toHaveLength(n + 1);
    expect(calls.station.at(-1)!.m).toEqual(calls.station[n - 1]!.m);
    expect(hashStation(savedState(slot))).toBe(hash);
    controller.endPlan();
    const after = hashStation(savedState(slot));
    controller.refresh();
    expect(calls.shift).toHaveLength(2);
    expect(calls.shift[1]).toEqual(calls.shift[0]);
    expect(hashStation(savedState(slot))).toBe(after);
  });

  it('refresh on the end screen re-emits the end model', () => {
    const h = setup();
    h.controller.start();
    playOut(h);
    h.controller.refresh();
    expect(h.calls.end).toHaveLength(2);
    expect(h.calls.end[1]).toEqual(h.calls.end[0]);
  });

  it('shows the report of a finished run before the end screen', () => {
    const { controller, calls } = setup();
    controller.start();
    for (let i = 0; i < 100; i++) {
      controller.endPlan();
      if (calls.shift.at(-1)?.ended) break;
      controller.continue();
    }
    expect(calls.shift.at(-1)!.ended).toBe(true);
    expect(controller.current()).toBe('shift');
    expect(calls.end).toHaveLength(0);
    controller.continue();
    expect(calls.end).toHaveLength(1);
    expect(controller.current()).toBe('end');
  });

  it('select tracks the chosen slot and re-shows the station without focus', () => {
    const { controller, calls } = setup();
    controller.start();
    controller.select(3);
    expect(controller.selected()).toBe(3);
    expect(calls.station.at(-1)!.focus).toBe(false);
    controller.select(null);
    expect(controller.selected()).toBeNull();
  });

  it('prompts on a corrupt save and discardSave starts a new campaign', () => {
    const store = fakeStorage();
    store.data.set(STATION_STORAGE_KEY, 'garbage');
    const { controller, calls, slot } = setup(store);
    controller.start();
    expect(calls.prompt).toHaveLength(1);
    expect(calls.prompt[0]!.kind).toBe('corrupt');
    expect(store.data.get(STATION_STORAGE_KEY)).toBe('garbage');
    controller.discardSave();
    expect(calls.station).toHaveLength(1);
    expect(savedState(slot).shift).toBe(1);
  });

  it('plays on with unavailable storage after prompting', () => {
    const { controller, calls } = setup(null);
    controller.start();
    expect(calls.prompt[0]!.kind).toBe('unavailable');
    expect(calls.station).toHaveLength(1);
    expect(calls.saveFailed).toHaveLength(0);
    controller.endPlan();
    controller.continue();
    expect(calls.station.at(-1)!.m.shift).toBe(2);
  });

  it('reports a failing autosave once per streak', () => {
    const data = new Map<string, string>();
    let failing = true;
    const store: StorageLike = {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => {
        if (failing) throw new Error('quota');
        data.set(k, v);
      },
      removeItem: (k) => void data.delete(k),
    };
    const { controller, calls } = setup(store);
    controller.start();
    expect(calls.saveFailed).toEqual(['quota']);
    controller.select(7);
    const acts = () => controller.actions().filter((a) => a.enabled && a.order.type !== 'hull');
    controller.act(acts()[0]!);
    controller.act(acts()[0]!);
    expect(calls.saveFailed).toHaveLength(1);
    failing = false;
    controller.act(acts()[0]!);
    expect(calls.saveFailed).toHaveLength(1);
    failing = true;
    controller.act(acts()[0]!);
    expect(calls.saveFailed).toHaveLength(2);
  });

  it('treats a valid save stuck in a final-shift report as corrupt', () => {
    let s = createStation('stuck', 'campaign', C);
    s = endPlan(s, C);
    expect(s.phase).toBe('report');
    const last = C.scenarios.campaign.shifts;
    const crafted = {
      ...s,
      shift: last,
      pendingResponse: eventForShift(s.deck, last, s.tier, C),
      chosenResponse: null,
      report: { ...s.report!, shift: last },
    };
    // The crafted save must pass the validator, so the prompt below comes from the controller, not the codec.
    expect(validateStation(crafted, C)).toBeNull();
    const store = fakeStorage();
    store.data.set(STATION_STORAGE_KEY, serializeStation(crafted));
    const h = setup(store);
    h.controller.start();
    expect(h.calls.prompt).toHaveLength(1);
    expect(h.calls.prompt[0]!.kind).toBe('corrupt');
    expect(h.calls.prompt[0]!.error.startsWith('Station save is stuck in a report')).toBe(true);
    expect(h.calls.station).toHaveLength(0);
    h.controller.select(1);
    h.controller.endPlan();
    h.controller.refresh();
    expect(h.calls.station).toHaveLength(0);
    expect(advance(crafted, C)).toBe(crafted);
  });

  it('gives the corrupt prompt for a wrong-version save', () => {
    const store = fakeStorage();
    const envelope = JSON.parse(serializeStation(createStation('v', 'campaign', C))) as { version: number };
    envelope.version = 2;
    store.data.set(STATION_STORAGE_KEY, JSON.stringify(envelope));
    const h = setup(store);
    h.controller.start();
    expect(h.calls.prompt.map((p) => p.kind)).toEqual(['corrupt']);
    expect(h.calls.prompt[0]!.error).toContain('Unsupported station save version');
  });

  it('ignores a double continue and orders on the end screen', () => {
    const h = setup();
    h.controller.start();
    h.controller.endPlan();
    h.controller.continue();
    const n = h.calls.station.length;
    h.controller.continue();
    expect(h.calls.station).toHaveLength(n);
    playOut(h);
    const hash = hashStation(savedState(h.slot));
    h.controller.act(globalActions(createStation('s1', 'campaign', C), C)[0]!);
    h.controller.select(2);
    expect(hashStation(savedState(h.slot))).toBe(hash);
    expect(h.controller.current()).toBe('end');
  });

  it('select ignores non-integer and out-of-range slots', () => {
    const { controller, calls } = setup();
    controller.start();
    controller.select(2);
    const n = calls.station.length;
    for (const bad of [1.5, -1, 20, Number.NaN, 999]) controller.select(bad);
    expect(controller.selected()).toBe(2);
    expect(calls.station).toHaveLength(n);
  });
});

describe('hull order label', () => {
  it('shows both costs in each language', () => {
    const label = () => globalActions(createStation('s1', 'campaign', C), C).find((a) => a.order.type === 'hull')!.label;
    const { credits, supplies } = C.hullCost[0];
    setLang('en');
    expect(label()).toBe(`Expand the hull (${credits} cr, ${supplies} crates)`);
    setLang('es');
    expect(label()).toBe(`Ampliar el casco (${credits} cr, ${supplies} cajas)`);
    setLang('en');
  });
});
