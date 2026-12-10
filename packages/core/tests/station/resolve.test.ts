import { describe, expect, it } from 'vitest';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { resolveShift } from '../../src/station/resolve';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';
import type { ModuleId } from '../../src/station/types';

const C = STATION_CONTENT;
const fresh = (): StationState => createStation('s1', 'campaign', C);
const put = (s: StationState, slot: number, moduleId: ModuleId, level: 1 | 2 | 3 = 1) => {
  s.slots[slot] = { moduleId, level, health: 100, mode: C.modules[moduleId].modes?.[0] ?? null };
};
const bare = (): StationState => {
  const s = fresh();
  s.slots = s.slots.map(() => null);
  s.crew = [];
  s.resources = { power: 0, air: 100, supplies: 100, credits: 0 };
  return s;
};

describe('resolveShift', () => {
  it('resolves a quiet campaign shift', () => {
    const r = resolveShift(fresh(), C);
    expect(r.phase).toBe('report');
    expect(r.report!.ticks).toHaveLength(6);
    expect(r.orders).toBe(0);
    for (const t of r.report!.ticks) for (const v of Object.values(t.resources)) expect(v).toBeGreaterThanOrEqual(0);
  });

  it('is deterministic', () => {
    expect(hashStation(resolveShift(fresh(), C))).toBe(hashStation(resolveShift(fresh(), C)));
  });

  it('does not mutate its input', () => {
    const s = fresh();
    const h = hashStation(s);
    resolveShift(s, C);
    expect(hashStation(s)).toBe(h);
  });

  it('switches off the highest priority number first when power is short', () => {
    const s = bare();
    put(s, 0, 'lifeSupport'); // priority 1, use 3
    put(s, 1, 'lab'); // priority 7, use 3
    put(s, 2, 'cargo'); // priority 5, use 1
    const r = resolveShift(s, C);
    expect(r.resources.power).toBe(0);
    expect(r.report!.ticks[0]!.offline).toEqual(['lab', 'cargo', 'lifeSupport']);
  });

  it('keeps lower priority consumers when the pool covers part of the demand', () => {
    const s = bare();
    s.resources.power = 4;
    put(s, 0, 'lifeSupport');
    put(s, 1, 'lab');
    const r = resolveShift(s, C);
    expect(r.report!.ticks[0]!.offline).toEqual(['lab']);
    expect(r.report!.ticks[0]!.resources.power).toBe(1);
  });

  it('ties on priority switch off the higher slot first', () => {
    const s = bare();
    s.resources.power = 3;
    put(s, 2, 'docking'); // priority 6, use 2
    put(s, 5, 'shield'); // priority 6, use 3
    const r = resolveShift(s, C);
    expect(r.report!.ticks[0]!.offline).toEqual(['shield']);
  });

  it('producers add to the pool and are never switched off', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'lab');
    const r = resolveShift(s, C);
    expect(r.report!.ticks[0]!.offline).toEqual([]);
    expect(r.report!.ticks[0]!.resources.power).toBe(5);
  });

  it('health 0 modules are offline and produce nothing', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'lifeSupport');
    s.slots[1]!.health = 0;
    const r = resolveShift(s, C);
    expect(r.report!.ticks[0]!.offline).toEqual(['lifeSupport']);
    expect(r.resources.air).toBe(100);
  });

  it('lists lost crew with no air and removes them', () => {
    const s = bare();
    s.resources.air = 0;
    s.crew = [
      { id: 'c1', role: 'engineer', morale: 30, slot: 3 },
      { id: 'c2', role: 'medic', morale: 90, slot: null },
    ];
    const r = resolveShift(s, C);
    expect(r.report!.lostCrew).toEqual(['c1']);
    expect(r.crew.map((c) => c.id)).toEqual(['c2']);
    expect(r.crew[0]!.morale).toBe(60);
    expect(r.noAirShifts).toBe(1);
    expect(resolveShift({ ...r, phase: 'plan' }, C).noAirShifts).toBe(2);
  });

  it('unmet supplies lower morale by 3 per tick', () => {
    const s = bare();
    s.resources.supplies = 0;
    s.crew = [{ id: 'c1', role: 'engineer', morale: 50, slot: null }];
    expect(resolveShift(s, C).crew[0]!.morale).toBe(50 - 18);
  });

  it('habitat adds morale per level, capped at 100', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'habitat', 2);
    s.crew = [{ id: 'c1', role: 'engineer', morale: 70, slot: null }];
    expect(resolveShift(s, C).crew[0]!.morale).toBe(82);
    s.crew[0]!.morale = 99;
    expect(resolveShift(s, C).crew[0]!.morale).toBe(100);
  });

  it('resolves with zero crew and zero modules', () => {
    const r = resolveShift(bare(), C);
    expect(r.report!.ticks).toHaveLength(6);
    expect(r.phase).toBe('report');
  });

  it('scales output by assigned crew', () => {
    // No shipped module needs 2 crew, so override life support to test the floor scaling.
    const need = 2;
    const full = C.modules.lifeSupport.output[0]!.air!;
    const C2 = { ...C, modules: { ...C.modules, lifeSupport: { ...C.modules.lifeSupport, crewNeeded: need } } };
    const run = (assigned: number) => {
      const s = bare();
      put(s, 0, 'reactor');
      put(s, 1, 'lifeSupport');
      s.resources.air = 0;
      // Crew sit on slot 1 (assigned) or elsewhere; extra crew only add air consumption, so compare production.
      for (let i = 0; i < assigned; i++) s.crew.push({ id: `c${i + 1}`, role: 'engineer', morale: 100, slot: 1 });
      const r = resolveShift(s, C2);
      return r.report!.ticks[0]!.resources.air + assigned;
    };
    expect(run(0)).toBe(0);
    expect(run(need)).toBe(full);
    expect(run(1)).toBe(Math.floor(full / need));
  });

  it('a crewNeeded 0 module is always full', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'cargo');
    expect(resolveShift(s, C).resources.supplies).toBe(100 + 6);
  });

  it('greenhouse in oxygen mode makes air', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'greenhouse');
    s.slots[1]!.mode = 'oxygen';
    s.resources.air = 0;
    s.crew = [{ id: 'c1', role: 'botanist', morale: 100, slot: 1 }];
    const r = resolveShift(s, C);
    expect(r.report!.ticks[0]!.resources.air).toBe(5 - 1);
    expect(r.resources.supplies).toBe(100 - 6);
  });

  it('caps resources at 999', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'cargo');
    s.resources.supplies = 998;
    s.resources.power = 998;
    const r = resolveShift(s, C);
    expect(r.resources.supplies).toBeLessThanOrEqual(999);
    expect(r.resources.power).toBe(999);
  });

  it('calls the tick-3 hook once with the tick-3 state and carries its changes', () => {
    const s = bare();
    put(s, 0, 'reactor');
    s.resources.credits = 10;
    const seen: number[] = [];
    const r = resolveShift(s, C, {
      eventAtTick3: (st) => {
        seen.push(st.resources.power);
        st.resources.credits += 7;
        return st;
      },
    });
    expect(seen).toEqual([16]);
    expect(r.report!.ticks[1]!.resources.credits).toBe(10);
    expect(r.report!.ticks[2]!.resources.credits).toBe(17);
    expect(r.report!.delta.credits).toBe(7);
  });

  it('records event and response ids and negative deltas', () => {
    const s = fresh();
    s.chosenResponse = 'x';
    const r = resolveShift(s, C);
    expect(r.report!.eventId).toBe(s.pendingResponse);
    expect(r.report!.responseId).toBe('x');
    expect(r.report!.shift).toBe(1);
    expect(r.report!.delta.air).toBeLessThan(0);
  });

  it('returns other phases unchanged without throwing', () => {
    for (const phase of ['report', 'ended'] as const) {
      const s = fresh();
      s.phase = phase;
      const r = resolveShift(s, C, {
        eventAtTick3: () => {
          throw new Error('no');
        },
      });
      expect(hashStation(r)).toBe(hashStation(s));
      expect(r).not.toBe(s);
    }
  });

  it('supplies need is one per two crew rounded up', () => {
    const need = (n: number) => {
      const s = bare();
      for (let i = 0; i < n; i++) s.crew.push({ id: `c${i + 1}`, role: 'engineer', morale: 100, slot: null });
      return 100 - resolveShift(s, C).report!.ticks[0]!.resources.supplies;
    };
    expect([need(1), need(2), need(3)]).toEqual([1, 1, 2]);
  });

  it('habitat comfort does not offset an air shortage', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'habitat', 1);
    s.resources.air = 0;
    s.crew = [{ id: 'c1', role: 'engineer', morale: 5, slot: null }];
    const r = resolveShift(s, C);
    expect(r.report!.lostCrew).toEqual(['c1']);
    expect(r.crew).toEqual([]);
  });

  it('a starving station with a powered habitat still loses crew through morale', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'lifeSupport');
    put(s, 2, 'habitat', 3);
    s.resources.air = 999;
    s.crew = [
      { id: 'c1', role: 'engineer', morale: 70, slot: 1 },
      { id: 'c2', role: 'botanist', morale: 70, slot: null },
      { id: 'c3', role: 'medic', morale: 70, slot: null },
    ];
    s.pendingResponse = null;
    let cur: StationState = s;
    for (let i = 0; i < 12 && cur.crew.length > 0; i++) {
      cur.resources.supplies = 0;
      cur.resources.air = 999;
      cur = resolveShift(cur, C);
      cur = { ...cur, phase: 'plan' };
    }
    expect(cur.crew.length).toBe(0);
  });

  it('comfort still applies on ticks with enough air and supplies', () => {
    const s = bare();
    put(s, 0, 'reactor');
    put(s, 1, 'habitat', 2);
    s.crew = [{ id: 'c1', role: 'engineer', morale: 50, slot: null }];
    expect(resolveShift(s, C).crew[0]!.morale).toBe(62);
  });
});
