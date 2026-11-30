import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/sim/rng';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { validateSound } from './helpers';
import { applyEffect, beginShift, eventAtTick3, forecast, outcomeFor, rollFor } from '../../src/station/events';
import { applyOrder } from '../../src/station/orders';
import { resolveShift } from '../../src/station/resolve';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';
import type { ModuleId } from '../../src/station/types';

const C = STATION_CONTENT;
const ROLLS = [0, 39, 40, 49, 50, 99];

/** A fresh campaign station whose pending event is `eventId`. */
function withEvent(eventId: string, seed = 'ev'): StationState {
  const s = createStation(seed, 'campaign', C);
  s.pendingResponse = eventId;
  return s;
}
const put = (s: StationState, slot: number, moduleId: ModuleId, level: 1 | 2 | 3 = 1, health = 100) => {
  s.slots[slot] = { moduleId, level, health, mode: C.modules[moduleId].modes?.[0] ?? null };
};
const totalHealth = (s: StationState): number => s.slots.reduce((n, m) => n + (m ? m.health : 0), 0);
const hook = eventAtTick3(C);

describe('forecast', () => {
  it('returns the deck event of the current shift with category and severity only', () => {
    const s = createStation('f1', 'campaign', C);
    const f = forecast(s, C)!;
    expect(f.eventId).toBe(s.deck[0]);
    expect(Object.keys(f).sort()).toEqual(['category', 'eventId', 'severity']);
    expect(f.category).toBe(C.events[f.eventId]!.category);
    expect(f.severity).toBe(C.events[f.eventId]!.severity);
  });

  it('follows the shift and is null after the deck ends', () => {
    const s = beginShift({ ...createStation('f1', 'daily', C), shift: 7 }, C);
    expect(forecast(s, C)!.eventId).toBe(s.deck[6]);
    expect(forecast(beginShift({ ...s, shift: 13 }, C), C)).toBeNull();
  });
});

describe('beginShift', () => {
  it('sets the pending event for the shift and clears the choice', () => {
    const s = createStation('b1', 'campaign', C);
    s.shift = 4;
    s.chosenResponse = 'ignore';
    const b = beginShift({ ...s, tier: 3 }, C);
    expect(b.pendingResponse).toBe(s.deck[3]);
    expect(b.chosenResponse).toBeNull();
    s.shift = 31;
    expect(beginShift(s, C).pendingResponse).toBeNull();
  });
});

describe('determinism isolation', () => {
  it('rollFor equals the seeded outcome stream', () => {
    for (const shift of [1, 2, 17, 30]) {
      expect(rollFor('seed-x', shift)).toBe(createRng(`seed-x|outcome|${shift}`).nextInt(100));
    }
    for (let i = 1; i <= 30; i++) {
      const r = rollFor('seed-x', i);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(100);
    }
  });

  it('player choices change neither the deck nor the rolls', () => {
    const idle = createStation('iso', 'campaign', C);
    let busy = createStation('iso', 'campaign', C);
    busy.resources.credits = 500;
    const builds: [number, ModuleId][] = [[5, 'cargo'], [6, 'workshop'], [7, 'docking'], [8, 'lab']];
    for (const [slot, moduleId] of builds) {
      const r = applyOrder(busy, { type: 'build', slot, moduleId }, C);
      if (r.ok) busy = r.state;
    }
    expect(busy.orders).toBeLessThan(idle.orders);
    expect(busy.deck).toEqual(idle.deck);
    for (let shift = 1; shift <= 30; shift++) expect(rollFor(busy.seed, shift)).toBe(rollFor(idle.seed, shift));
  });

  it('the hook gives the same result for the same state', () => {
    const s = withEvent('meteorShower');
    expect(hashStation(hook(s))).toBe(hashStation(hook(s)));
  });
});

describe('meteorShower', () => {
  it('reinforce yields strictly less health loss than no response', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const s = withEvent('meteorShower', seed);
      const ignored = totalHealth(s) - totalHealth(hook(s));
      s.chosenResponse = 'reinforce';
      const reinforced = totalHealth(s) - totalHealth(hook(s));
      expect(ignored).toBeGreaterThan(0);
      expect(reinforced).toBeLessThan(ignored);
    }
  });

  it('hits one to three occupied slots only', () => {
    const s = withEvent('meteorShower');
    for (const roll of ROLLS) {
      const hit = outcomeFor('meteorShower', null, roll, s).filter((e) => e.moduleSlot !== undefined);
      expect(hit.length).toBeGreaterThanOrEqual(1);
      expect(hit.length).toBeLessThanOrEqual(3);
      expect(new Set(hit.map((e) => e.moduleSlot)).size).toBe(hit.length);
      for (const e of hit) expect(s.slots[e.moduleSlot!]).not.toBeNull();
    }
  });

  it('a shield reduces damage by level * 10 per hit', () => {
    const s = withEvent('meteorShower');
    const base = outcomeFor('meteorShower', null, 0, s)[0]!.healthDelta!;
    put(s, 5, 'shield', 2);
    const shielded = outcomeFor('meteorShower', null, 0, s)[0]!.healthDelta!;
    expect(shielded).toBe(base + 20);
  });
});

describe('other pinned events', () => {
  it('solarFlare takes weak modules offline and spares healthy ones', () => {
    const s = withEvent('solarFlare');
    s.slots[1]!.health = 30;
    const after = hook(s);
    expect(after.slots[1]!.health).toBe(0);
    expect(after.slots[0]!.health).toBe(100);
    s.chosenResponse = 'shelter';
    expect(hook(s).slots[1]!.health).toBe(30);
  });

  it('supplyDrop adds supplies', () => {
    const s = withEvent('supplyDrop');
    expect(hook(s).resources.supplies).toBeGreaterThan(s.resources.supplies);
  });

  it('visitorsTrade trade converts up to 10 supplies at 1:2', () => {
    const s = withEvent('visitorsTrade');
    s.chosenResponse = 'trade';
    s.resources.supplies = 30;
    let a = hook(s);
    expect(a.resources.supplies).toBe(20);
    expect(a.resources.credits).toBe(s.resources.credits + 20);
    s.resources.supplies = 4;
    a = hook(s);
    expect(a.resources.supplies).toBe(0);
    expect(a.resources.credits).toBe(s.resources.credits + 8);
  });

  it('illness with a living medic never removes crew', () => {
    const s = withEvent('illness');
    expect(s.crew.some((c) => c.role === 'medic')).toBe(true);
    for (const roll of ROLLS) {
      for (const r of [null, 'treat', 'quarantine']) {
        expect(outcomeFor('illness', r, roll, s).some((e) => (e.crewDelta ?? 0) < 0)).toBe(false);
      }
    }
  });

  it('illness without a medic costs a crew member below roll 40 only', () => {
    const s = withEvent('illness');
    s.crew = s.crew.filter((c) => c.role !== 'medic');
    const lost = (roll: number) => outcomeFor('illness', null, roll, s).some((e) => e.crewDelta === -1);
    expect(lost(39)).toBe(true);
    expect(lost(40)).toBe(false);
    expect(outcomeFor('illness', 'treat', 0, s)).toEqual([]);
  });

  it('reactorFault damages the reactor by 40 unless repaired', () => {
    const s = withEvent('reactorFault');
    expect(hook(s).slots[0]!.health).toBe(60);
    s.chosenResponse = 'repair';
    expect(hook(s).slots[0]!.health).toBe(100);
  });

  it('distressCall rescue: roll >= 50 adds a crew member and 20 credits, otherwise costs 20 air', () => {
    const s = withEvent('distressCall');
    s.chosenResponse = 'rescue';
    const e = outcomeFor('distressCall', 'rescue', 50, s);
    expect(e).toContainEqual({ crewDelta: 1 });
    expect(e).toContainEqual({ resource: 'credits', amount: 20 });
    expect(outcomeFor('distressCall', 'rescue', 49, s)).toEqual([{ resource: 'air', amount: -20 }]);
    expect(outcomeFor('distressCall', null, 99, s)).toEqual([]);
  });

  it('distressCall cannot be answered without the credits', () => {
    const s = createStation('d', 'campaign', C);
    s.pendingResponse = 'distressCall';
    s.resources.credits = C.events.distressCall!.responses.find((r) => r.id === 'rescue')!.costCredits - 1;
    const r = applyOrder(s, { type: 'respond', responseId: 'rescue' }, C);
    expect(r.ok).toBe(false);
    expect(hashStation(r.state)).toBe(hashStation(s));
  });
});

describe('event isolation from player choices', () => {
  it('the tick-3 effect depends only on the event, the state and the roll, not on Orders spent earlier', () => {
    for (const eventId of ['meteorShower', 'supplyDrop', 'illness', 'derelictShip']) {
      const spent = (orders: number): StationState => {
        const s = createStation('iso', 'campaign', C, ['evt-derelict']);
        s.pendingResponse = eventId;
        s.orders = orders;
        return s;
      };
      const a = hook(spent(4));
      const b = hook(spent(0));
      expect({ ...a, orders: 0 }).toEqual({ ...b, orders: 0 });
      expect(rollFor('iso', 1)).toBe(rollFor('iso', 1));
      const ea = outcomeFor(eventId, null, rollFor('iso', 1), spent(4), C);
      const eb = outcomeFor(eventId, null, rollFor('iso', 1), spent(0), C);
      expect(ea).toEqual(eb);
    }
  });
});

describe('every event in content', () => {
  const s = createStation('all', 'campaign', C);
  for (const [id, def] of Object.entries(C.events)) {
    for (const resp of [null, ...def.responses.map((r) => r.id)]) {
      it(`${id} / ${resp ?? 'null'} yields a valid effect`, () => {
        for (const roll of ROLLS) {
          const effect = outcomeFor(id, resp, roll, s);
          expect(Array.isArray(effect)).toBe(true);
        }
      });
    }
  }

  it('outcomeFor treats ignore like no response', () => {
    for (const id of Object.keys(C.events)) {
      for (const roll of ROLLS) expect(outcomeFor(id, 'ignore', roll, s)).toEqual(outcomeFor(id, null, roll, s));
    }
  });

  it('unknown events have no effect', () => {
    expect(outcomeFor('nope', null, 0, s)).toEqual([]);
  });
});

describe('state stays valid after any event', () => {
  const variants: [string, (s: StationState) => void][] = [
    ['fresh', () => {}],
    ['empty resources, hurt modules', (s) => {
      s.resources = { power: 0, air: 0, supplies: 0, credits: 0 };
      for (const m of s.slots) if (m) m.health = 5;
    }],
    ['no crew', (s) => {
      s.crew = [];
    }],
    ['crew full, no medic, shield, low morale', (s) => {
      s.crew = s.crew.filter((c) => c.role !== 'medic');
      while (s.crew.length < C.tierCrew[0]) {
        s.crew.push({ id: `c${s.nextCrewId}`, role: 'pilot', morale: 3, slot: null });
        s.nextCrewId += 1;
      }
      s.tier = 2;
      put(s, 6, 'shield', 3);
    }],
    ['caps and no slots', (s) => {
      s.resources = { power: 999, air: 999, supplies: 999, credits: 999 };
      s.slots = s.slots.map(() => null);
      s.crew.forEach((c) => {
        c.slot = null;
      });
    }],
  ];
  for (const [name, mutate] of variants) {
    it(`variant: ${name}`, () => {
      for (const [id, def] of Object.entries(C.events)) {
        for (const resp of [null, ...def.responses.map((r) => r.id)]) {
          for (const seed of ['v1', 'v2', 'v3']) {
            const s = createStation(seed, 'campaign', C, ['evt-derelict', 'mod-shield', 'mod-lab']);
            s.tier = 2;
            mutate(s);
            s.pendingResponse = id;
            s.chosenResponse = resp;
            expect(validateSound(hook(s)), `${id}/${resp}/${seed}`).toBeNull();
            for (const roll of ROLLS) {
              const out = applyEffect(s, outcomeFor(id, resp, roll, s, C), C);
              expect(validateSound(out), `${id}/${resp}/roll ${roll}`).toBeNull();
            }
          }
        }
      }
    });
  }

  it('is valid through a full resolveShift with each event', () => {
    for (const id of Object.keys(C.events)) {
      const s = createStation('full', 'campaign', C, ['evt-derelict']);
      s.pendingResponse = id;
      const out = resolveShift(s, C, { eventAtTick3: hook });
      expect(validateSound(out), id).toBeNull();
    }
  });

  it('crew gains respect capacity and ids stay unique', () => {
    const s = withEvent('distressCall');
    while (s.crew.length < C.tierCrew[0]) {
      s.crew.push({ id: `c${s.nextCrewId}`, role: 'pilot', morale: 50, slot: null });
      s.nextCrewId += 1;
    }
    expect(s.crew.length).toBe(C.tierCrew[0]);
    const effect = outcomeFor('distressCall', 'rescue', 99, s);
    expect(effect.some((e) => e.crewDelta === 1)).toBe(true);
    s.chosenResponse = 'rescue';
    // Force the winning roll by searching a seed whose roll is >= 50.
    let seed = 0;
    while (rollFor(`cap${seed}`, s.shift) < 50) seed++;
    const won = hook({ ...s, seed: `cap${seed}` });
    expect(won.crew.length).toBe(C.tierCrew[0]);
    expect(validateSound({ ...won, seed: s.seed })).toBeNull();
  });
});
