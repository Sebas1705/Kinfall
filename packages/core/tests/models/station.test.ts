import { beforeAll, describe, expect, it } from 'vitest';
import { buildShiftModel, buildStationEndModel, buildStationModel, globalActions, slotActions } from '../../src/models/station';
import { registerStrings, setLang } from '../../src/platform/i18n';
import { stationEn, stationEs } from '../../src/platform/strings.station';
import { simulateStation, replayStation } from '../../src/station/bot';
import type { StationAction } from '../../src/station/bot';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { advance, endPlan } from '../../src/station/game';
import { applyOrder } from '../../src/station/orders';
import { stationScore } from '../../src/station/score';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

const C = STATION_CONTENT;

beforeAll(() => {
  registerStrings(stationEn, stationEs);
});

/** Walks the strings of a model tree. */
function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v !== null && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}

/** A range of mid-game states: prefixes of random-bot games. */
function botStates(n: number): StationState[] {
  const out: StationState[] = [];
  for (let i = 0; i < n; i++) {
    const seed = `vm-${i}`;
    const mode = i % 2 === 0 ? 'campaign' : 'daily';
    const { actions } = simulateStation(seed, mode, C, 'random');
    const cut = Math.min(actions.length, 1 + ((i * 7) % Math.max(1, actions.length)));
    out.push(replayStation(seed, mode, actions.slice(0, cut) as StationAction[], C).state);
  }
  return out;
}

describe('buildStationModel', () => {
  it('describes a fresh station', () => {
    setLang('en');
    const s = createStation('fresh', 'campaign', C);
    const m = buildStationModel(s, C);
    expect(m.resources.map((r) => r.id)).toEqual(['power', 'air', 'supplies', 'credits']);
    expect(m.slots).toHaveLength(20);
    expect(m.slots.filter((c) => c.state !== 'locked')).toHaveLength(8);
    expect(m.orders).toBe(4);
    expect(m.tier).toBe(1);
    expect(m.shift).toBe(1);
    expect(m.shiftsTotal).toBe(C.scenarios.campaign.shifts);
    expect(m.canEndPlan).toBe(true);
    expect(m.resources.every((r) => r.delta === null)).toBe(true);
  });

  it('forecast names category and severity, never an outcome', () => {
    setLang('en');
    const s = createStation('fresh', 'campaign', C);
    const m = buildStationModel(s, C);
    expect(m.forecast).not.toBeNull();
    const f = m.forecast!;
    const def = C.events[s.pendingResponse!]!;
    expect(f.category).toBe(def.category);
    expect(f.severity).toBe(def.severity);
    expect(f.text.toLowerCase()).toContain(`severity ${def.severity}`);
    for (const id of Object.keys(C.events)) expect(f.text).not.toContain(stationEn[`station.event.${id}.name` as keyof typeof stationEn] as string);
  });

  it('uses the singular crew label for one crew member', () => {
    setLang('en');
    let s = createStation('crew', 'campaign', C);
    const slot = s.slots.findIndex((x) => x !== null && C.modules[x.moduleId].crewNeeded > 0);
    const r = applyOrder(s, { type: 'assign', crewId: 'c1', slot }, C);
    expect(r.ok).toBe(true);
    s = r.state;
    const cell = buildStationModel(s, C).slots[slot]!;
    expect(cell.crew).toBe(1);
    expect(cell.label).toMatch(/1 of \d+ crew/);
  });
});

describe('slotActions', () => {
  it('lists only buildable modules for an empty slot and explains a rejection', () => {
    setLang('en');
    const s = createStation('act', 'campaign', C);
    s.resources.credits = 10;
    const empty = s.slots.findIndex((x, i) => x === null && i < 8);
    const acts = slotActions(s, C, empty);
    const builds = acts.filter((a) => a.order.type === 'build');
    const ids = builds.map((a) => (a.order as { moduleId: string }).moduleId);
    expect(ids).not.toContain('lab');
    expect(ids).not.toContain('shield');
    expect(ids.length).toBeGreaterThan(0);
    const dear = builds.find((a) => a.enabled === false);
    expect(dear?.reason).toBe(stationEn['station.reject.credits']);
    expect(acts.filter((a) => a.order.type === 'upgrade')).toHaveLength(0);
  });

  it('never mutates the input state', () => {
    for (const s of botStates(10)) {
      const before = hashStation(s);
      const json = JSON.stringify(s);
      for (let slot = 0; slot < 20; slot++) slotActions(s, C, slot);
      buildStationModel(s, C);
      buildShiftModel(s, C);
      expect(hashStation(s)).toBe(before);
      expect(JSON.stringify(s)).toBe(json);
    }
  });

  it('enabled flags equal what a real applyOrder accepts (30 bot states)', () => {
    setLang('en');
    let total = 0;
    let disabled = 0;
    for (const s of botStates(30)) {
      for (let slot = 0; slot < 20; slot++) {
        for (const a of slotActions(s, C, slot)) {
          const real = applyOrder(s, a.order, C);
          expect(a.enabled).toBe(real.ok);
          expect(a.reason === null).toBe(real.ok);
          if (!real.ok) {
            expect(a.reason).not.toMatch(/^station\./);
            disabled++;
          }
          total++;
        }
      }
      for (const a of globalActions(s, C)) expect(a.enabled).toBe(applyOrder(s, a.order, C).ok);
    }
    expect(total).toBeGreaterThan(500);
    expect(disabled).toBeGreaterThan(0);
  });
});

describe('buildShiftModel', () => {
  it('lists six ticks and the event outcome without a roll number', () => {
    setLang('en');
    let s = createStation('shift', 'campaign', C);
    s = endPlan(s, C);
    const m = buildShiftModel(s, C);
    expect(m.ticks).toHaveLength(6);
    expect(m.ticks.map((x) => x.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(m.ended).toBe(false);
    expect(m.event).not.toBeNull();
    expect(m.event!.outcome).not.toMatch(/roll/i);
    expect(m.next === null || m.next.text.length > 0).toBe(true);
    s = advance(s, C);
    expect(s.phase).toBe('plan');
  });

  it('has no event or next when the report says so', () => {
    const s = createStation('none', 'campaign', C);
    const m = buildShiftModel(s, C);
    expect(m.ticks).toEqual([]);
    expect(m.event).toBeNull();
  });
});

describe('buildStationEndModel', () => {
  it('terms sum to the stationScore', () => {
    setLang('en');
    for (let i = 0; i < 12; i++) {
      const mode = i % 2 === 0 ? 'campaign' : 'daily';
      const policy = (['idle', 'random', 'steady'] as const)[i % 3]!;
      const { state } = simulateStation(`end-${i}`, mode, C, policy);
      const m = buildStationEndModel(state, C);
      expect(m.result).toBe(state.result);
      expect(m.score).toBe(stationScore(state, C));
      expect(m.lines.reduce((a, l) => a + Number(l.value), 0)).toBe(m.score);
      expect(m.lines).toHaveLength(4);
      if (m.result === 'lost') expect(m.cause.length).toBeGreaterThan(0);
    }
  });
});

describe('localisation', () => {
  it('has no key falling back to its id, in en and es, and keeps labels short', () => {
    const states = botStates(30);
    const finals = ['idle', 'random', 'steady'].map((p, i) => simulateStation(`loc-${i}`, 'campaign', C, p as 'idle').state);
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      for (const s of [...states, ...finals]) {
        const sm = buildStationModel(s, C);
        const shm = buildShiftModel(s, C);
        const em = buildStationEndModel(s, C);
        const acts = Array.from({ length: 20 }, (_, i) => slotActions(s, C, i)).flat();
        for (const str of [...strings(sm), ...strings(shm), ...strings(em), ...strings(acts)]) {
          expect(str, str).not.toMatch(/station\.[a-zA-Z]+\./);
          expect(str).not.toMatch(/^station\./);
        }
        for (const c of sm.slots) expect(c.label.length, c.label).toBeLessThan(60);
        for (const tk of shm.ticks) for (const l of tk.lines) expect(l.length, l).toBeLessThan(100);
        if (shm.event) expect(shm.event.outcome.length).toBeLessThan(100);
      }
    }
    setLang('en');
  });
});
