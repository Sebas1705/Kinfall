import { describe, expect, it } from 'vitest';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { validateSound } from './helpers';
import { rollFor } from '../../src/station/events';
import { advance, endPlan, isEnded } from '../../src/station/game';
import { applyOrder } from '../../src/station/orders';
import { createStation, ORDERS_PER_SHIFT } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

const C = STATION_CONTENT;

/** Plays endPlan/advance until the run ends; returns every intermediate state. */
function playOut(start: StationState, maxShifts = 40): StationState[] {
  const states: StationState[] = [start];
  let s = start;
  for (let i = 0; i < maxShifts && !isEnded(s); i++) {
    s = endPlan(s, C);
    states.push(s);
    if (isEnded(s)) break;
    s = advance(s, C);
    states.push(s);
  }
  return states;
}

/** A state that cannot lose on air or crew for a long time. */
function rich(seed: string, mode: 'campaign' | 'daily'): StationState {
  const s = createStation(seed, mode, C);
  s.resources.air = 999;
  s.resources.supplies = 999;
  s.resources.power = 999;
  return s;
}

describe('endPlan', () => {
  it('resolves the shift into the report phase when nothing is decided', () => {
    const s = endPlan(createStation('g1', 'campaign', C), C);
    expect(s.phase).toBe('report');
    expect(s.result).toBeNull();
    expect(s.report!.shift).toBe(1);
    expect(validateSound(s)).toBeNull();
  });

  it('does not mutate its input', () => {
    const s = createStation('g1', 'campaign', C);
    const before = hashStation(s);
    endPlan(s, C);
    expect(hashStation(s)).toBe(before);
  });

  it('returns the state unchanged outside the plan phase', () => {
    const report = endPlan(createStation('g1', 'campaign', C), C);
    expect(endPlan(report, C)).toBe(report);
    const ended = endPlan({ ...createStation('g1', 'campaign', C), crew: [] }, C);
    expect(endPlan(ended, C)).toBe(ended);
  });

  it('loses when the crew is empty after resolution', () => {
    const s = createStation('g2', 'campaign', C);
    s.crew = [];
    const out = endPlan(s, C);
    expect(out.phase).toBe('ended');
    expect(out.result).toBe('lost');
    expect(validateSound(out)).toBeNull();
  });

  it('loses after a second consecutive shift without air', () => {
    const s = createStation('g3', 'campaign', C);
    s.slots = s.slots.map(() => null);
    s.crew = s.crew.map((c) => ({ ...c, slot: null }));
    s.resources.air = 0;
    s.noAirShifts = 1;
    const out = endPlan(s, C);
    expect(out.noAirShifts).toBe(2);
    expect(out.phase).toBe('ended');
    expect(out.result).toBe('lost');
    expect(validateSound(out)).toBeNull();
  });

  it('does not lose on the first shift without air', () => {
    const s = createStation('g3', 'campaign', C);
    s.slots = s.slots.map(() => null);
    s.crew = s.crew.map((c) => ({ ...c, slot: null }));
    s.resources.air = 0;
    const out = endPlan(s, C);
    expect(out.noAirShifts).toBe(1);
    expect(out.phase).toBe('report');
  });

  it('wins a campaign at shift 30 with tier 3 and crew', () => {
    const s = rich('g4', 'campaign');
    s.shift = 30;
    s.tier = 3;
    s.pendingResponse = null;
    const out = endPlan(s, C);
    expect(out.phase).toBe('ended');
    expect(out.result).toBe('won');
    expect(validateSound(out)).toBeNull();
  });

  it('loses at shift 30 on tier 3 when the air has been out two shifts in a row (loss takes precedence)', () => {
    const s = createStation('g5', 'campaign', C);
    s.slots = s.slots.map(() => null);
    s.crew = s.crew.map((c) => ({ ...c, slot: null }));
    s.shift = 30;
    s.tier = 3;
    s.pendingResponse = null;
    s.resources.air = 0;
    s.noAirShifts = 1;
    const out = endPlan(s, C);
    expect(out.noAirShifts).toBe(2);
    expect(out.crew.length).toBeGreaterThan(0);
    expect(out.phase).toBe('ended');
    expect(out.result).toBe('lost');
  });

  it('loses a campaign at shift 30 below tier 3', () => {
    for (const tier of [1, 2] as const) {
      const s = rich('g4', 'campaign');
      s.shift = 30;
      s.tier = tier;
      s.pendingResponse = null;
      expect(endPlan(s, C).result).toBe('lost');
    }
  });

  it('does not win a campaign before shift 30 even at tier 3', () => {
    const s = rich('g4', 'campaign');
    s.shift = 29;
    s.tier = 3;
    s.pendingResponse = null;
    expect(endPlan(s, C).phase).toBe('report');
  });

  it('wins the daily scenario after shift 12 at any tier', () => {
    const s = rich('g5', 'daily');
    s.shift = 12;
    s.pendingResponse = null;
    const out = endPlan(s, C);
    expect(out.tier).toBe(1);
    expect(out.result).toBe('won');
    expect(out.phase).toBe('ended');
    expect(validateSound(out)).toBeNull();
  });

  it('lists crew lost to events in the report', () => {
    let found = false;
    for (let n = 0; n < 200 && !found; n++) {
      const seed = `ill${n}`;
      const s = createStation(seed, 'campaign', C);
      s.crew = s.crew.map((c) => ({ ...c, role: 'pilot' as const }));
      s.pendingResponse = 'illness';
      s.chosenResponse = null;
      if (rollFor(seed, s.shift) >= 40) continue;
      found = true;
      const last = s.crew[s.crew.length - 1]!.id;
      const out = endPlan(s, C);
      expect(out.crew.some((c) => c.id === last)).toBe(false);
      expect(out.report!.lostCrew).toContain(last);
      expect(new Set(out.report!.lostCrew).size).toBe(out.report!.lostCrew.length);
      expect(validateSound(out)).toBeNull();
    }
    expect(found).toBe(true);
  });
});

describe('advance', () => {
  it('moves from report to the next plan with fresh orders and the next event', () => {
    const report = endPlan(createStation('a1', 'campaign', C), C);
    const next = advance(report, C);
    expect(next.shift).toBe(2);
    expect(next.phase).toBe('plan');
    expect(next.orders).toBe(ORDERS_PER_SHIFT);
    expect(next.chosenResponse).toBeNull();
    expect(next.pendingResponse).toBe(next.deck[1]);
    expect(next.report).toEqual(report.report);
    expect(validateSound(next)).toBeNull();
    expect(report.shift).toBe(1);
    expect(report.phase).toBe('report');
  });

  it('is a no-op from plan and from ended', () => {
    const plan = createStation('a2', 'campaign', C);
    expect(advance(plan, C)).toBe(plan);
    const ended = endPlan({ ...createStation('a2', 'campaign', C), crew: [] }, C);
    expect(isEnded(ended)).toBe(true);
    expect(advance(ended, C)).toBe(ended);
  });

  it('resets orders at every new plan, even after spending them', () => {
    let s = rich('a3', 'campaign');
    for (let i = 0; i < 5; i++) {
      s = applyOrder(s, { type: 'repair', slot: 0 }, C).state;
      s = endPlan(s, C);
      expect(isEnded(s)).toBe(false);
      s = advance(s, C);
      expect(s.orders).toBe(ORDERS_PER_SHIFT);
    }
  });
});

describe('full runs', () => {
  it('a do-nothing campaign terminates as lost within 30 shifts without throwing', () => {
    const states = playOut(createStation('idle', 'campaign', C));
    const last = states[states.length - 1]!;
    expect(isEnded(last)).toBe(true);
    expect(last.result).toBe('lost');
    expect(last.shift).toBeLessThanOrEqual(30);
    for (const s of states) expect(validateSound(s)).toBeNull();
  });

  it('a do-nothing campaign terminates as lost for many seeds', () => {
    for (let n = 0; n < 30; n++) {
      const last = playOut(createStation(`idle${n}`, 'campaign', C)).pop()!;
      expect(last.result).toBe('lost');
      expect(last.shift).toBeLessThanOrEqual(30);
    }
  });

  it('a daily scenario with ample resources reaches shift 12 and is won', () => {
    const states = playOut(rich('day', 'daily'));
    const last = states[states.length - 1]!;
    expect(last.shift).toBe(12);
    expect(last.phase).toBe('ended');
    expect(last.result === 'won' || last.crew.length === 0).toBe(true);
    for (const s of states) expect(validateSound(s)).toBeNull();
  });

  it('a daily scenario never runs past shift 12', () => {
    for (let n = 0; n < 20; n++) {
      const last = playOut(createStation(`day${n}`, 'daily', C)).pop()!;
      expect(isEnded(last)).toBe(true);
      expect(last.shift).toBeLessThanOrEqual(12);
    }
  });

  it('is deterministic: same seed and scripted orders give the same hash at every step', () => {
    const run = (): string[] => {
      let s = createStation('det', 'campaign', C);
      const hashes = [hashStation(s)];
      for (let i = 0; i < 30 && !isEnded(s); i++) {
        s = applyOrder(s, { type: 'repair', slot: i % 8 }, C).state;
        s = endPlan(s, C);
        hashes.push(hashStation(s));
        if (isEnded(s)) break;
        s = advance(s, C);
        hashes.push(hashStation(s));
      }
      return hashes;
    };
    const a = run();
    expect(a.length).toBeGreaterThan(4);
    expect(run()).toEqual(a);
  });
});
