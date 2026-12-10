import { describe, expect, it } from 'vitest';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { validateSound } from './helpers';
import { applyOrder, crewCapacity, moduleCrew } from '../../src/station/orders';
import type { Order } from '../../src/station/orders';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

const C = STATION_CONTENT;
const fresh = (): StationState => createStation('s1', 'campaign', C, ['mod-lab', 'mod-shield']);
const rich = (credits = 1000): StationState => {
  const s = fresh();
  s.resources.credits = credits;
  return s;
};

function rejected(s: StationState, o: unknown) {
  const before = hashStation(s);
  const r = applyOrder(s, o as Order, C);
  expect(r.ok).toBe(false);
  expect(typeof r.error).toBe('string');
  expect(hashStation(r.state)).toBe(before);
  expect(hashStation(s)).toBe(before);
}

describe('build', () => {
  it('spends buildCost and one order, new module level 1 health 100', () => {
    const s = fresh();
    const r = applyOrder(s, { type: 'build', slot: 5, moduleId: 'cargo' }, C);
    expect(r.ok).toBe(true);
    expect(r.state.resources.credits).toBe(s.resources.credits - C.modules.cargo.buildCost);
    expect(s.orders).toBe(4);
    expect(r.state.orders).toBe(3);
    expect(r.state.slots[5]).toEqual({ moduleId: 'cargo', level: 1, health: 100, mode: null });
    expect(validateSound(r.state)).toBeNull();
    expect(s.slots[5]).toBeNull();
  });
  it('first mode becomes the default mode', () => {
    const r = applyOrder(rich(), { type: 'build', slot: 5, moduleId: 'greenhouse' }, C);
    expect(r.state.slots[5]?.mode).toBe(C.modules.greenhouse.modes![0]);
  });
  it('rejects slot -1, 20, 1.5, NaN, locked slots 8 and 12 at tier 1, occupied slot', () => {
    for (const slot of [-1, 20, 1.5, NaN, 8, 12, '5', null, undefined]) {
      rejected(rich(), { type: 'build', slot, moduleId: 'cargo' });
    }
    rejected(rich(), { type: 'build', slot: 0, moduleId: 'cargo' });
  });
  it('rejects unknown module ids including prototype keys', () => {
    for (const moduleId of ['nope', 'constructor', '__proto__', 3, null]) rejected(rich(), { type: 'build', slot: 5, moduleId });
  });
  it('rejects insufficient credits', () => {
    const s = fresh();
    s.resources.credits = C.modules.cargo.buildCost - 1;
    rejected(s, { type: 'build', slot: 5, moduleId: 'cargo' });
  });
  it('rejects minTier above tier and unlock-gated modules without the unlock', () => {
    rejected(rich(), { type: 'build', slot: 5, moduleId: 'lab' });
    const s = rich();
    s.tier = 2;
    expect(applyOrder(s, { type: 'build', slot: 9, moduleId: 'lab' }, C).ok).toBe(true);
    const noUnlock = createStation('s1', 'campaign', C, []);
    noUnlock.tier = 2;
    noUnlock.resources.credits = 1000;
    rejected(noUnlock, { type: 'build', slot: 9, moduleId: 'lab' });
    const daily = createStation('d', 'daily', C, ['mod-lab']);
    daily.tier = 2;
    daily.resources.credits = 1000;
    rejected(daily, { type: 'build', slot: 9, moduleId: 'shield' });
  });
});

describe('phase and orders', () => {
  it('rejects in report phase and when orders are 0, accepts exactly 4', () => {
    const s = rich();
    s.phase = 'report';
    rejected(s, { type: 'build', slot: 5, moduleId: 'cargo' });
    let cur = rich();
    for (let i = 0; i < 4; i++) {
      const r = applyOrder(cur, i < 3 ? { type: 'build', slot: 5 + i, moduleId: 'cargo' } : { type: 'upgrade', slot: 0 }, C);
      expect(r.ok).toBe(true);
      cur = r.state;
    }
    expect(cur.orders).toBe(0);
    rejected(cur, { type: 'build', slot: 1, moduleId: 'cargo' });
  });
  it('rejects malformed orders without throwing', () => {
    for (const o of [null, undefined, 5, 'build', [], {}, { type: 'explode' }, { type: 'constructor' }, { type: 'upgrade' }]) {
      rejected(rich(), o);
    }
  });
});

describe('upgrade', () => {
  it('costs upgradeCost[level-1] and tops out at level 3', () => {
    let s = rich();
    const cost = C.modules.reactor.upgradeCost;
    let r = applyOrder(s, { type: 'upgrade', slot: 0 }, C);
    expect(r.ok).toBe(true);
    expect(r.state.slots[0]?.level).toBe(2);
    expect(r.state.resources.credits).toBe(1000 - cost[0]!);
    r = applyOrder(r.state, { type: 'upgrade', slot: 0 }, C);
    expect(r.state.slots[0]?.level).toBe(3);
    expect(r.state.resources.credits).toBe(1000 - cost[0]! - cost[1]!);
    rejected(r.state, { type: 'upgrade', slot: 0 });
    s = rich();
    rejected(s, { type: 'upgrade', slot: 6 });
    rejected(s, { type: 'upgrade', slot: 99 });
  });
  it('rejects insufficient credits', () => {
    const s = fresh();
    s.resources.credits = C.modules.reactor.upgradeCost[0]! - 1;
    rejected(s, { type: 'upgrade', slot: 0 });
  });
});

describe('repair', () => {
  it('costs 2 supplies and restores health', () => {
    const s = fresh();
    s.slots[0]!.health = 40;
    const r = applyOrder(s, { type: 'repair', slot: 0 }, C);
    expect(r.ok).toBe(true);
    expect(r.state.slots[0]?.health).toBe(100);
    expect(r.state.resources.supplies).toBe(s.resources.supplies - 2);
  });
  it('rejects at full health, empty slot and without supplies', () => {
    rejected(fresh(), { type: 'repair', slot: 0 });
    rejected(fresh(), { type: 'repair', slot: 7 });
    const s = fresh();
    s.slots[0]!.health = 0;
    s.resources.supplies = 1;
    rejected(s, { type: 'repair', slot: 0 });
  });
});

describe('assign', () => {
  it('moves crew to a module and back to null', () => {
    let r = applyOrder(fresh(), { type: 'assign', crewId: 'c1', slot: 0 }, C);
    expect(r.ok).toBe(true);
    expect(moduleCrew(r.state, 0)).toBe(1);
    r = applyOrder(r.state, { type: 'assign', crewId: 'c1', slot: null }, C);
    expect(r.ok).toBe(true);
    expect(r.state.crew[0]?.slot).toBeNull();
    expect(r.state.orders).toBe(2);
  });
  it('holds at most crewNeeded + 1 crew', () => {
    const s = fresh();
    s.crew.push({ id: 'c4', role: 'pilot', morale: 70, slot: null });
    s.nextCrewId = 5;
    const cap = C.modules.reactor.crewNeeded + 1;
    let cur = s;
    for (let i = 0; i < cap; i++) cur = applyOrder(cur, { type: 'assign', crewId: `c${i + 1}`, slot: 0 }, C).state;
    expect(moduleCrew(cur, 0)).toBe(cap);
    rejected(cur, { type: 'assign', crewId: `c${cap + 1}`, slot: 0 });
  });
  it('rejects unknown crew, empty/locked/out-of-range slot, no-op moves', () => {
    rejected(fresh(), { type: 'assign', crewId: 'c99', slot: 0 });
    rejected(fresh(), { type: 'assign', crewId: 'constructor', slot: 0 });
    rejected(fresh(), { type: 'assign', crewId: 'c1', slot: 7 });
    rejected(fresh(), { type: 'assign', crewId: 'c1', slot: 12 });
    rejected(fresh(), { type: 'assign', crewId: 'c1', slot: -1 });
    rejected(fresh(), { type: 'assign', crewId: 'c1', slot: 0.5 });
    rejected(fresh(), { type: 'assign', crewId: 'c1', slot: null });
    rejected(fresh(), { type: 'assign', slot: 0 });
    const s = applyOrder(fresh(), { type: 'assign', crewId: 'c1', slot: 0 }, C).state;
    rejected(s, { type: 'assign', crewId: 'c1', slot: 0 });
  });
});

describe('mode', () => {
  it('sets a listed mode only', () => {
    const r = applyOrder(fresh(), { type: 'mode', slot: 3, mode: 'oxygen' }, C);
    expect(r.ok).toBe(true);
    expect(r.state.slots[3]?.mode).toBe('oxygen');
    rejected(fresh(), { type: 'mode', slot: 3, mode: 'nope' });
    rejected(fresh(), { type: 'mode', slot: 3, mode: 'food' });
    rejected(fresh(), { type: 'mode', slot: 0, mode: 'food' });
    rejected(fresh(), { type: 'mode', slot: 7, mode: 'food' });
    rejected(fresh(), { type: 'mode', slot: 3, mode: 5 });
  });
});

describe('hull', () => {
  const ready = (): StationState => {
    const s = rich();
    s.slots[0]!.level = 2;
    s.slots[1]!.level = 2;
    s.crew.push({ id: 'c4', role: 'pilot', morale: 70, slot: null }, { id: 'c5', role: 'pilot', morale: 70, slot: null });
    s.nextCrewId = 6;
    s.resources.supplies = 999;
    return s;
  };
  it('raises tier 1 to 2 for hullCost[0] and 1 order', () => {
    const r = applyOrder(ready(), { type: 'hull' }, C);
    expect(r.ok).toBe(true);
    expect(r.state.tier).toBe(2);
    expect(r.state.resources.credits).toBe(1000 - C.hullCost[0].credits);
    expect(r.state.resources.supplies).toBe(999 - C.hullCost[0].supplies);
    expect(r.state.orders).toBe(3);
    expect(validateSound(r.state)).toBeNull();
  });
  it('needs 2 level-2 modules, enough crew and credits for tier 2', () => {
    const a = ready();
    a.slots[1]!.level = 1;
    rejected(a, { type: 'hull' });
    const b = ready();
    b.crew = b.crew.slice(0, 4);
    rejected(b, { type: 'hull' });
    const c = ready();
    c.resources.credits = C.hullCost[0].credits - 1;
    rejected(c, { type: 'hull' });
  });
  it('refuses when either resource is short, naming it, and spends nothing', () => {
    for (const [credits, supplies, error] of [
      [C.hullCost[0].credits - 1, 999, 'not enough credits'],
      [999, C.hullCost[0].supplies - 1, 'not enough supplies'],
      [0, 0, 'not enough credits'],
    ] as const) {
      const s = ready();
      s.resources.credits = credits;
      s.resources.supplies = supplies;
      const r = applyOrder(s, { type: 'hull' }, C);
      expect([r.ok, r.error]).toEqual([false, error]);
      expect(r.state.resources).toEqual(s.resources);
    }
  });
  it('accepts exactly the required amounts', () => {
    const s = ready();
    s.resources.credits = C.hullCost[0].credits;
    s.resources.supplies = C.hullCost[0].supplies;
    const r = applyOrder(s, { type: 'hull' }, C);
    expect([r.ok, r.state.resources.credits, r.state.resources.supplies]).toEqual([true, 0, 0]);
  });
  it('tier 3 needs 3 level-2 modules and 6 crew, tier 3 is the max', () => {
    let s = applyOrder(ready(), { type: 'hull' }, C).state;
    s.orders = 4;
    rejected(s, { type: 'hull' });
    s.slots[2]!.level = 2;
    s.crew.push({ id: 'c6', role: 'medic', morale: 70, slot: null });
    s.nextCrewId = 7;
    const r = applyOrder(s, { type: 'hull' }, C);
    expect(r.ok).toBe(true);
    expect(r.state.tier).toBe(3);
    expect(r.state.resources.credits).toBe(s.resources.credits - C.hullCost[1].credits);
    expect(r.state.resources.supplies).toBe(s.resources.supplies - C.hullCost[1].supplies);
    s = r.state;
    s.orders = 4;
    rejected(s, { type: 'hull' });
  });
});

describe('recruit', () => {
  const withDocking = (): StationState => {
    const s = rich();
    s.slots[5] = { moduleId: 'docking', level: 1, health: 100, mode: null };
    return s;
  };
  it('adds crew at morale 60 for 30 credits', () => {
    const r = applyOrder(withDocking(), { type: 'recruit', role: 'pilot' }, C);
    expect(r.ok).toBe(true);
    expect(r.state.crew.at(-1)).toEqual({ id: 'c4', role: 'pilot', morale: 60, slot: null });
    expect(r.state.nextCrewId).toBe(5);
    expect(r.state.resources.credits).toBe(970);
    expect(validateSound(r.state)).toBeNull();
  });
  it('rejects without docking, offline docking, at capacity, no credits, bad role', () => {
    rejected(rich(), { type: 'recruit', role: 'pilot' });
    const off = withDocking();
    off.slots[5]!.health = 0;
    rejected(off, { type: 'recruit', role: 'pilot' });
    const full = withDocking();
    while (full.crew.length < crewCapacity(full, C)) full.crew.push({ id: `c${full.nextCrewId++}`, role: 'pilot', morale: 70, slot: null });
    rejected(full, { type: 'recruit', role: 'pilot' });
    const poor = withDocking();
    poor.resources.credits = 29;
    rejected(poor, { type: 'recruit', role: 'pilot' });
    rejected(withDocking(), { type: 'recruit', role: 'wizard' });
  });
});

describe('respond', () => {
  const pending = (): StationState => {
    const s = rich();
    s.pendingResponse = 'meteorShower';
    return s;
  };
  it('records the choice and charges its cost', () => {
    const resp = C.events.meteorShower!.responses.find((r) => r.costCredits > 0)!;
    const r = applyOrder(pending(), { type: 'respond', responseId: resp.id }, C);
    expect(r.ok).toBe(true);
    expect(r.state.chosenResponse).toBe(resp.id);
    expect(r.state.resources.credits).toBe(1000 - resp.costCredits);
    expect(r.state.orders).toBe(3);
    expect(validateSound(r.state)).toBeNull();
  });
  it('rejects a response of another event, a second response, no pending event, too poor', () => {
    rejected(pending(), { type: 'respond', responseId: 'rescue' });
    const once = applyOrder(pending(), { type: 'respond', responseId: 'ignore' }, C).state;
    rejected(once, { type: 'respond', responseId: 'reinforce' });
    const none = rich();
    none.pendingResponse = null;
    rejected(none, { type: 'respond', responseId: 'ignore' });
    const poor = pending();
    poor.resources.credits = 0;
    rejected(poor, { type: 'respond', responseId: 'reinforce' });
    const bogus = pending();
    bogus.pendingResponse = '__proto__';
    rejected(bogus, { type: 'respond', responseId: 'ignore' });
  });
});

describe('purity', () => {
  it('does not mutate the input on success', () => {
    const s = rich();
    const before = hashStation(s);
    applyOrder(s, { type: 'build', slot: 5, moduleId: 'cargo' }, C);
    expect(hashStation(s)).toBe(before);
  });
});
