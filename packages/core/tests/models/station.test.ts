import { beforeAll, describe, expect, it } from 'vitest';
import { buildShiftModel, buildStationEndModel, buildStationModel, globalActions, slotActions } from '../../src/models/station';
import { setLang, t } from '../../src/platform/i18n';
import { registerStrings } from '../../src/platform/registerStrings';
import { stationEn, stationEs } from '../../src/platform/strings.station';
import { simulateStation, replayStation } from '../../src/station/bot';
import type { StationAction } from '../../src/station/bot';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { advance, endPlan } from '../../src/station/game';
import { applyOrder } from '../../src/station/orders';
import { stationScore } from '../../src/station/score';
import { createStation } from '../../src/station/state';
import { validateSound } from '../station/helpers';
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
      for (const a of globalActions(s, C)) {
        expect(a.enabled).toBe(applyOrder(s, a.order, C).ok);
        // Doing nothing is never offered as a paid order.
        if (a.order.type === 'respond') expect(a.order.responseId).not.toBe('ignore');
      }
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

  it('names the offline modules once for the whole report and only counts them in each tick', () => {
    setLang('en');
    const start = createStation('dark', 'campaign', C);
    start.slots[0]!.health = 0;
    start.slots[1]!.health = 0;
    start.resources.power = 0;
    const s = endPlan(start, C);
    const m = buildShiftModel(s, C);
    m.ticks.forEach((tick, i) => {
      expect(tick.lines).toHaveLength(2);
      expect(tick.lines[1]).toBe(`Offline: ${s.report!.ticks[i]!.offline.length}`);
    });
    expect(m.offlineLine).toMatch(/^Offline modules: /);
    const names = m.offlineLine!.replace('Offline modules: ', '').split(', ');
    expect(names).toContain('Life support');
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBe(new Set(s.report!.ticks.flatMap((t) => t.offline)).size);
  });

  it('writes the tick values short (name and number, no units), so six of them fit a phone', () => {
    setLang('en');
    const s = endPlan(createStation('shift', 'campaign', C), C);
    const r = s.report!.ticks[0]!.resources;
    expect(buildShiftModel(s, C).ticks[0]!.lines[0]).toBe(`Power ${r.power}, Air ${r.air}, Supplies ${r.supplies}, Credits ${r.credits}`);
  });

  it('has no offline line when nothing went dark', () => {
    const s = endPlan(createStation('shift', 'campaign', C), C);
    expect(s.report!.ticks.every((t) => t.offline.length === 0)).toBe(true);
    expect(buildShiftModel(s, C).offlineLine).toBeNull();
    expect(buildShiftModel(createStation('none', 'campaign', C), C).offlineLine).toBeNull();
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

function wonState(mode: 'campaign' | 'daily'): StationState {
  const s = createStation('won', mode, C);
  s.shift = C.scenarios[mode].shifts;
  s.tier = mode === 'campaign' ? 3 : 2;
  s.phase = 'ended';
  s.result = 'won';
  s.pendingResponse = null;
  s.resources.credits = 123;
  return s;
}

describe('buildStationEndModel, won and unfinished', () => {
  for (const lang of ['en', 'es'] as const) {
    for (const mode of ['campaign', 'daily'] as const) {
      it(`won ${mode} (${lang}): title, cause and terms`, () => {
        setLang(lang);
        const s = wonState(mode);
        expect(validateSound(s)).toBeNull();
        const m = buildStationEndModel(s, C);
        expect(m.result).toBe('won');
        expect(m.title).toBe(t('station.end.won'));
        expect(m.cause).toBe(t('station.end.cause.won'));
        expect(m.cause).not.toBe('station.end.cause.won');
        expect(m.cause.length).toBeGreaterThan(0);
        expect(m.score).toBe(stationScore(s, C));
        expect(m.lines.reduce((a, l) => a + Number(l.value), 0)).toBe(m.score);
        setLang('en');
      });
    }
  }

  it('throws for a run without a result', () => {
    expect(() => buildStationEndModel(createStation('x', 'campaign', C), C)).toThrow(/not ended/);
  });
});

describe('lostLine', () => {
  function withLost(ids: string[]): StationState {
    const s = endPlan(createStation('lost', 'campaign', C), C);
    s.report!.lostCrew = ids;
    return s;
  }
  it('is null for nobody, singular for one, plural for several (en and es)', () => {
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      expect(buildShiftModel(withLost([]), C).lostLine).toBeNull();
      const one = buildShiftModel(withLost(['c1']), C);
      expect(one.lostLine).toBe(t('station.report.lostOne'));
      expect(one.lostCrew).toEqual(['c1']);
      const two = buildShiftModel(withLost(['c1', 'c2']), C).lostLine!;
      expect(two).toContain('2');
      expect(two).not.toBe(one.lostLine);
      expect(two).not.toMatch(/c1|station\./);
    }
    setLang('en');
  });
});

describe('slot labels and fallbacks', () => {
  it('t() on a missing key returns the key itself', () => {
    expect(t('station.nope.nothing' as never)).toBe('station.nope.nothing');
  });

  it('worst-case module cells stay under 60 characters', () => {
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      for (const id of Object.keys(C.modules) as (keyof typeof C.modules)[]) {
        for (const offline of [false, true]) {
          for (const crew of [0, 1, 3]) {
            const s = createStation('wc', 'campaign', C);
            s.tier = 3;
            s.slots[19] = { moduleId: id, level: 3, health: offline ? 0 : 100, mode: null };
            s.crew = Array.from({ length: crew }, (_, i) => ({ id: `c${i + 1}`, role: 'engineer' as const, morale: 70, slot: 19 }));
            const label = buildStationModel(s, C).slots[19]!.label;
            expect(label.length, label).toBeLessThan(60);
          }
        }
      }
    }
    setLang('en');
  });


  it('names crew by role (and a number when roles repeat), never by id', () => {
    setLang('en');
    const s = createStation('names', 'campaign', C);
    s.crew.push({ id: 'c9', role: 'engineer', morale: 60, slot: null });
    const slot = s.slots.findIndex((m) => m !== null);
    const labels = slotActions(s, C, slot).filter((a) => a.order.type === 'assign').map((a) => a.label);
    expect(labels.length).toBeGreaterThan(2);
    for (const l of labels) expect(l).not.toMatch(/\bc\d+\b/);
    expect(labels).toContain('Assign Engineer 1');
    expect(labels).toContain('Assign Engineer 9');
    expect(labels).toContain('Assign Botanist');
    const crew = buildStationModel(s, C).crew.map((c) => c.label);
    expect(crew).toContain('Engineer 9, morale 60');
    expect(crew).toContain('Botanist, morale 70');
  });

  it('keeps the number of a crew member when another one of the role is lost', () => {
    setLang('en');
    const s = createStation('stable', 'campaign', C);
    s.crew.push({ id: 'c9', role: 'engineer', morale: 60, slot: null }, { id: 'c10', role: 'engineer', morale: 60, slot: null });
    const before = buildStationModel(s, C).crew.map((c) => c.label);
    expect(before).toContain('Engineer 9, morale 60');
    s.crew = s.crew.filter((c) => c.id !== 'c1');
    const after = buildStationModel(s, C).crew.map((c) => c.label);
    expect(after).toContain('Engineer 9, morale 60');
    expect(after).toContain('Engineer 10, morale 60');
  });

  it('offers assigning a crew member who works in another slot, and it is accepted', () => {
    setLang('en');
    let s = createStation('move', 'campaign', C);
    const slots = s.slots.map((m, i) => (m && C.modules[m.moduleId].crewNeeded > 0 ? i : -1)).filter((i) => i >= 0);
    expect(slots.length).toBeGreaterThan(1);
    s = applyOrder(s, { type: 'assign', crewId: 'c1', slot: slots[0]! }, C).state;
    const move = slotActions(s, C, slots[1]!).find((a) => a.order.type === 'assign' && a.order.crewId === 'c1' && a.order.slot === slots[1]);
    expect(move?.enabled).toBe(true);
  });
});

describe('localisation', () => {
  it('has no key falling back to its id, in en and es, and keeps labels short', () => {
    const states = botStates(30);
    const finals = ['idle', 'random', 'steady'].map((p, i) => simulateStation(`loc-${i}`, 'campaign', C, p as 'idle').state);
    const keyIds = new Set(Object.keys(stationEn));
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      for (const s of [...states, ...finals]) {
        const sm = buildStationModel(s, C);
        const shm = buildShiftModel(s, C);
        const em = s.result === null ? null : buildStationEndModel(s, C);
        const acts = Array.from({ length: 20 }, (_, i) => slotActions(s, C, i)).flat();
        for (const str of [...strings(sm), ...strings(shm), ...strings(em), ...strings(acts)]) {
          // A missing key renders as its own id; no rendered text may equal or contain one.
          expect(str, str).not.toMatch(/station\.[a-zA-Z]+(\.[a-zA-Z]+)*/);
          expect(keyIds.has(str), str).toBe(false);
        }
        for (const c of sm.slots) expect(c.label.length, c.label).toBeLessThan(60);
        for (const tk of shm.ticks) for (const l of tk.lines) expect(l.length, l).toBeLessThan(100);
        if (shm.event) expect(shm.event.outcome.length).toBeLessThan(100);
      }
    }
    setLang('en');
  });
});

describe('pending event', () => {
  it('names the event, its severity and what happens if nothing is done (en and es)', () => {
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      const s = createStation('fresh', 'campaign', C);
      const def = C.events[s.pendingResponse!]!;
      const r = buildStationModel(s, C).response!;
      expect(r.event).toEqual({ name: t(`station.event.${def.id}.name` as never), severity: def.severity });
      expect(r.defaultOutcome).toBe(t(`station.event.${def.id}.ignore` as never));
    }
    setLang('en');
  });

  it('offers every response except ignore, which stays free to the rules', () => {
    setLang('en');
    for (const id of Object.keys(C.events)) {
      const s = createStation('fresh', 'campaign', C);
      s.pendingResponse = id;
      const offered = globalActions(s, C).flatMap((a) => (a.order.type === 'respond' ? [a.order.responseId] : []));
      expect(offered, id).toEqual(C.events[id]!.responses.map((r) => r.id).filter((r) => r !== 'ignore'));
      expect(offered.length, id).toBeGreaterThan(0);
      expect(applyOrder(s, { type: 'respond', responseId: 'ignore' }, C).ok, id).toBe(true);
    }
  });
});

describe('unstaffed modules', () => {
  const idle = { en: 'no crew: not producing', es: 'sin gente: parado' } as const;

  it('says so in the cell label of a crew module with output and nobody in it (en and es)', () => {
    for (const lang of ['en', 'es'] as const) {
      setLang(lang);
      const s = createStation('idle', 'campaign', C);
      const slots = buildStationModel(s, C).slots;
      // Life support (2) and greenhouse (3) produce only with crew.
      for (const i of [2, 3]) {
        expect(slots[i]!.idle).toBe(true);
        expect(slots[i]!.label).toContain(idle[lang]);
        expect(slots[i]!.label).toContain('100%');
      }
      // The reactor makes power without crew, the solar array and the habitat need none.
      for (const i of [0, 1, 4]) {
        expect(slots[i]!.idle).toBeFalsy();
        expect(slots[i]!.label).not.toContain(idle[lang]);
      }
    }
    setLang('en');
  });

  it('stops saying it once the module is staffed, and never for offline or output-less modules', () => {
    setLang('en');
    let s = createStation('idle', 'campaign', C);
    s = applyOrder(s, { type: 'assign', crewId: 'c1', slot: 2 }, C).state;
    expect(buildStationModel(s, C).slots[2]!.idle).toBeFalsy();
    expect(buildStationModel(s, C).slots[2]!.label).toContain('1 of 1 crew');
    s.slots[3]!.health = 0;
    expect(buildStationModel(s, C).slots[3]!.idle).toBeFalsy();
    s.slots[5] = { moduleId: 'workshop', level: 1, health: 100, mode: null };
    expect(buildStationModel(s, C).slots[5]!.idle).toBeFalsy();
  });

  it('hints at assigning crew only on the first plan of a campaign with nobody assigned', () => {
    setLang('en');
    const s = createStation('hint', 'campaign', C);
    expect(buildStationModel(s, C).hint).toBe('Assign crew to modules so they produce.');
    expect(buildStationModel(applyOrder(s, { type: 'assign', crewId: 'c1', slot: 2 }, C).state, C).hint).toBeNull();
    expect(buildStationModel(advance(endPlan(s, C), C), C).hint).toBeNull();
    setLang('es');
    expect(buildStationModel(s, C).hint).toBe('Asigna tripulación a los módulos para que produzcan.');
    setLang('en');
  });
});
