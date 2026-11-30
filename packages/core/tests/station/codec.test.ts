import { describe, expect, it } from 'vitest';
import { simulateStation } from '../../src/station/bot';
import { deserializeStation, hashStation, serializeStation, validateStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { advance, endPlan } from '../../src/station/game';
import { applyOrder } from '../../src/station/orders';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

const C = STATION_CONTENT;
const base = (): StationState => createStation('s1', 'campaign', C);
type Loose = Record<string, unknown>;

/** Serialize a tampered state with a valid checksum so the structural check is what fails. */
function sealed(mutate: (s: Loose) => void): string {
  const s = JSON.parse(JSON.stringify(base())) as Loose;
  mutate(s);
  return JSON.stringify({ version: 1, checksum: hashStation(s as unknown as StationState), state: s });
}

function rejects(text: string): void {
  const r = deserializeStation(text, C);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.length).toBeGreaterThan(0);
}

describe('station codec', () => {
  it('round trips', () => {
    const s = base();
    const r = deserializeStation(serializeStation(s), C);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state).toEqual(s);
  });

  it('round trips the daily scenario and a report phase', () => {
    const d = createStation('d', 'daily', C);
    expect(deserializeStation(serializeStation(d), C).ok).toBe(true);
    const rep: StationState = {
      ...base(),
      phase: 'report',
      report: {
        shift: 1,
        ticks: [{ tick: 1, resources: { power: 1, air: 2, supplies: 3, credits: 4 }, offline: ['cargo'] }],
        eventId: 'solarFlare',
        responseId: 'ignore',
        lostCrew: [],
        delta: { power: -3, air: 0, supplies: 2, credits: -1 },
      },
    };
    expect(validateStation(rep, C)).toBeNull();
    expect(deserializeStation(serializeStation(rep), C).ok).toBe(true);
  });

  it('hashes to 16 hex chars and changes with the state', () => {
    const s = base();
    expect(hashStation(s)).toMatch(/^[0-9a-f]{16}$/);
    const t = base();
    t.resources.power += 1;
    expect(hashStation(t)).not.toBe(hashStation(s));
  });

  it('rejects garbage without throwing', () => {
    const texts = ['', 'nope', '{', 'null', '[]', '42', '"x"', '{"version":1}', '{"version":1,"checksum":"x","state":null}'];
    for (const text of texts) rejects(text);
  });

  it('rejects a wrong version, unknown top-level key and wrong checksum', () => {
    const good = JSON.parse(serializeStation(base())) as Loose;
    rejects(JSON.stringify({ ...good, version: 2 }));
    rejects(JSON.stringify({ ...good, extra: 1 }));
    rejects(JSON.stringify({ ...good, checksum: '0000000000000000' }));
  });

  it('rejects structural tampering', () => {
    const cases: [string, (s: Loose) => void][] = [
      ['state version', (s) => (s.version = 2)],
      ['unknown state key', (s) => (s.extra = 1)],
      ['missing key', (s) => delete s.report],
      ['negative credits', (s) => ((s.resources as Loose).credits = -1)],
      ['float air', (s) => ((s.resources as Loose).air = 1.5)],
      ['extra resource', (s) => ((s.resources as Loose).gold = 1)],
      ['21 slots', (s) => (s.slots as unknown[]).push(null)],
      ['19 slots', (s) => (s.slots as unknown[]).pop()],
      ['unknown moduleId', (s) => ((s.slots as Loose[])[0]!.moduleId = 'warpCore')],
      ['module in locked slot', (s) => ((s.slots as unknown[])[12] = { moduleId: 'cargo', level: 1, health: 100, mode: null })],
      ['bad health', (s) => ((s.slots as Loose[])[0]!.health = 101)],
      ['bad mode', (s) => ((s.slots as Loose[])[3]!.mode = 'plasma')],
      ['crew slot on empty slot', (s) => ((s.crew as Loose[])[0]!.slot = 10)],
      ['crew slot out of range', (s) => ((s.crew as Loose[])[0]!.slot = 20)],
      ['duplicate crew id', (s) => ((s.crew as Loose[])[1]!.id = 'c1')],
      ['morale 101', (s) => ((s.crew as Loose[])[0]!.morale = 101)],
      ['unknown role', (s) => ((s.crew as Loose[])[0]!.role = 'cook')],
      ['nextCrewId too low', (s) => (s.nextCrewId = 3)],
      [
        'too many crew',
        (s) => {
          for (let i = 0; i < 4; i++) (s.crew as unknown[]).push({ id: `c${10 + i}`, role: 'pilot', morale: 70, slot: null });
        },
      ],
      ['orders 5', (s) => (s.orders = 5)],
      ['orders -1', (s) => (s.orders = -1)],
      ['deck unknown event', (s) => ((s.deck as string[])[3] = 'nope')],
      ['deck short', (s) => (s.deck as string[]).pop()],
      ['deck locked event', (s) => ((s.deck as string[])[0] = 'derelictShip')],
      ['shift 31', (s) => (s.shift = 31)],
      ['shift 0', (s) => (s.shift = 0)],
      ['bad phase', (s) => (s.phase = 'busy')],
      ['ended without result', (s) => (s.phase = 'ended')],
      ['result while live', (s) => (s.result = 'won')],
      ['report phase without report', (s) => (s.phase = 'report')],
      ['bad report', (s) => (s.report = { shift: 1 })],
      ['pending unknown', (s) => (s.pendingResponse = 'nope')],
      ['chosen not a response', (s) => (s.chosenResponse = 'zzz')],
      [
        'chosen without pending',
        (s) => {
          s.pendingResponse = null;
          s.chosenResponse = 'ignore';
        },
      ],
      ['noAirShifts 3', (s) => (s.noAirShifts = 3)],
      ['tier 4', (s) => (s.tier = 4)],
      [
        'lab module without unlock',
        (s) => {
          s.tier = 2;
          (s.slots as unknown[])[9] = { moduleId: 'lab', level: 1, health: 100, mode: null };
        },
      ],
      ['unsorted unlocks', (s) => (s.unlocks = ['b', 'a'])],
      [
        'daily with unlocks',
        (s) => {
          s.mode = 'daily';
          s.unlocks = ['a'];
        },
      ],
      [
        'state emptied',
        (s) => {
          for (const k of Object.keys(s)) delete s[k];
        },
      ],
    ];
    for (const [name, mutate] of cases) {
      const r = deserializeStation(sealed(mutate), C);
      expect(r.ok, name).toBe(false);
    }
  });

  it('accepts a valid ended state and rejects malformed values without throwing', () => {
    const ended: StationState = { ...base(), phase: 'ended', result: 'lost' };
    expect(validateStation(ended, C)).toBeNull();
    const bad: unknown[] = [undefined, null, 0, 'x', [], { slots: 'x' }, { ...base(), crew: [null] }, { ...base(), slots: [undefined] }];
    for (const v of bad) {
      expect(() => validateStation(v, C)).not.toThrow();
      expect(validateStation(v, C)).not.toBeNull();
    }
  });
});

describe('station codec hardening', () => {
  const tampered = (mutate: (s: Loose) => void, make: () => StationState = base): string | null => {
    const s = JSON.parse(JSON.stringify(make())) as Loose;
    mutate(s);
    return validateStation(s, C);
  };
  const dailyBase = (): StationState => createStation('s1', 'daily', C);

  it('rejects the tampered values the engine can never produce', () => {
    const cases: [string, (s: Loose) => void, (() => StationState)?][] = [
      ['daily with pendingResponse derelictShip', (s) => (s.pendingResponse = 'derelictShip'), dailyBase],
      ['campaign pendingResponse not the shift event', (s) => (s.pendingResponse = s.pendingResponse === 'solarFlare' ? 'dustCloud' : 'solarFlare')],
      ['credits 1e300', (s) => ((s.resources as Loose).credits = 1e300)],
      ['credits 1000', (s) => ((s.resources as Loose).credits = 1000)],
      ['supplies unsafe integer', (s) => ((s.resources as Loose).supplies = 2 ** 53)],
      ['nextCrewId 1e21', (s) => (s.nextCrewId = 1e21)],
      ['nextCrewId above the bound', (s) => (s.nextCrewId = 1_000_001)],
      ['crew id 1e21', (s) => ((s.crew as Loose[])[0]!.id = 'c1000000000000000000000')],
      ['shift 1e21', (s) => (s.shift = 1e21)],
      ['orders NaN-like', (s) => (s.orders = 0.5)],
      ['edited campaign deck', (s) => ((s.deck as string[])[5] = (s.deck as string[])[5] === 'solarFlare' ? 'dustCloud' : 'solarFlare')],
      ['swapped campaign deck', (s) => (s.deck as string[]).reverse()],
      ['edited daily deck', (s) => ((s.deck as string[])[0] = 'dustCloud'), dailyBase],
      ['noAirShifts 2 while live', (s) => (s.noAirShifts = 2)],
      ['zero crew while live', (s) => (s.crew = [])],
      ['empty seed', (s) => (s.seed = '')],
      [
        'report delta out of range',
        (s) => {
          s.phase = 'report';
          s.report = {
            shift: 1,
            ticks: [],
            eventId: null,
            responseId: null,
            lostCrew: [],
            delta: { power: 1000, air: 0, supplies: 0, credits: 0 },
          };
        },
      ],
      [
        'report delta unsafe',
        (s) => {
          s.phase = 'report';
          s.report = { shift: 1, ticks: [], eventId: null, responseId: null, lostCrew: [], delta: { power: 0, air: -1e300, supplies: 0, credits: 0 } };
        },
      ],
      [
        'report tick resources above the cap',
        (s) => {
          s.phase = 'report';
          s.report = {
            shift: 1,
            ticks: [{ tick: 1, resources: { power: 0, air: 0, supplies: 0, credits: 5000 }, offline: [] }],
            eventId: null,
            responseId: null,
            lostCrew: [],
            delta: { power: 0, air: 0, supplies: 0, credits: 0 },
          };
        },
      ],
    ];
    for (const [name, mutate, make] of cases) {
      expect(tampered(mutate, make), name).not.toBeNull();
    }
  });

  it('accepts the boundary values the engine can reach', () => {
    expect(tampered((s) => ((s.resources as Loose).credits = 999))).toBeNull();
    expect(tampered((s) => (s.nextCrewId = 1_000_000))).toBeNull();
    expect(tampered((s) => ((s.report as unknown) = null))).toBeNull();
    const ended = { ...base(), phase: 'ended' as const, result: 'lost' as const, crew: [], noAirShifts: 2 };
    expect(validateStation(ended, C)).toBeNull();
  });

  it('a null pendingResponse is only legal for a tier-gated event', () => {
    let ungated = '';
    for (let i = 0; ungated === ''; i++) {
      if (C.events[createStation(`p${i}`, 'campaign', C).deck[0]!]!.minTier === 1) ungated = `p${i}`;
    }
    expect(tampered((s) => (s.pendingResponse = null), () => createStation(ungated, 'campaign', C))).not.toBeNull();
    expect(tampered((s) => (s.pendingResponse = null), dailyBase)).not.toBeNull();
  });

  it('accepts every state the engine reaches while a bot plays, step by step', () => {
    const all = ['evt-derelict', 'mod-lab', 'mod-shield'];
    let steps = 0;
    for (const policy of ['idle', 'random', 'steady'] as const) {
      for (const mode of ['campaign', 'daily'] as const) {
        for (let i = 0; i < 30; i++) {
          const unlocks = i % 3 === 0 ? all : [];
          const seed = `walk-${i}`;
          const { actions } = simulateStation(seed, mode, C, policy, unlocks);
          let s = createStation(seed, mode, C, unlocks);
          expect(validateStation(s, C), `${policy}/${mode}/${seed} start`).toBeNull();
          for (const a of actions) {
            if (a.type === 'order') {
              const r = applyOrder(s, a.order, C);
              if (r.ok) s = r.state;
            } else if (a.type === 'endPlan') s = endPlan(s, C);
            else s = advance(s, C);
            steps++;
            expect(validateStation(s, C), `${policy}/${mode}/${seed} step ${steps}`).toBeNull();
          }
        }
      }
    }
    expect(steps).toBeGreaterThan(1000);
  });
});
