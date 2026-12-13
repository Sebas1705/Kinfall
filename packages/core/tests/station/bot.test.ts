import { describe, expect, it } from 'vitest';
import { replayStation, simulateStation, stationTags } from '../../src/station/bot';
import type { BotPolicy } from '../../src/station/bot';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { stationScore } from '../../src/station/score';

const POLICIES: BotPolicy[] = ['idle', 'random', 'steady'];
const MODES = ['campaign', 'daily'] as const;
const seeds = (n: number, prefix = 'bot'): string[] => Array.from({ length: n }, (_, i) => `${prefix}-${i}`);

function meanScore(policy: BotPolicy, mode: 'campaign' | 'daily', n: number): number {
  let total = 0;
  for (const seed of seeds(n)) total += stationScore(simulateStation(seed, mode, STATION_CONTENT, policy).state, STATION_CONTENT);
  return total / n;
}

describe('simulateStation', () => {
  for (const policy of POLICIES) {
    for (const mode of MODES) {
      it(`${policy} ${mode}: 20 seeds always end within 40 shifts`, () => {
        for (const seed of seeds(20)) {
          const { state } = simulateStation(seed, mode, STATION_CONTENT, policy);
          expect(state.phase).toBe('ended');
          expect(state.result === 'won' || state.result === 'lost').toBe(true);
          expect(state.shift).toBeLessThanOrEqual(40);
        }
      });
    }
  }

  it('is deterministic for the same seed and policy', () => {
    for (const policy of POLICIES) {
      const a = simulateStation('det', 'campaign', STATION_CONTENT, policy);
      const b = simulateStation('det', 'campaign', STATION_CONTENT, policy);
      expect(b.actions).toEqual(a.actions);
      expect(hashStation(b.state)).toBe(hashStation(a.state));
    }
  });

  it('idle only ends shifts and never wins the campaign', () => {
    for (const seed of seeds(20)) {
      const { state, actions } = simulateStation(seed, 'campaign', STATION_CONTENT, 'idle');
      expect(actions.every((a) => a.type !== 'order')).toBe(true);
      expect(state.result).toBe('lost');
    }
  });

  it('steady plays real orders', () => {
    let orders = 0;
    for (const seed of seeds(20)) {
      const { actions } = simulateStation(seed, 'campaign', STATION_CONTENT, 'steady');
      orders += actions.filter((a) => a.type === 'order').length;
    }
    expect(orders).toBeGreaterThan(20 * 5);
  });

  it('steady reaches tier 3 when it can easily afford it (50 seeds)', () => {
    const content = structuredClone(STATION_CONTENT);
    content.hullCost = [
      { credits: 10, supplies: 10 },
      { credits: 20, supplies: 20 },
    ];
    for (const s of Object.values(content.scenarios)) s.startResources = { power: 50, air: 100, supplies: 300, credits: 250 };
    const tier3 = seeds(50).filter((seed) => simulateStation(seed, 'campaign', content, 'steady').state.tier === 3);
    expect(tier3.length).toBeGreaterThanOrEqual(45);
  });

  it('steady puts nobody on the reactor, whose power does not depend on crew, and soon opens a Docking Bay', () => {
    for (const seed of seeds(50)) {
      const { state, actions } = simulateStation(seed, 'campaign', STATION_CONTENT, 'steady');
      const reactors = state.slots.flatMap((m, slot) => (m?.moduleId === 'reactor' ? [slot] : []));
      expect(state.crew.filter((c) => c.slot !== null && reactors.includes(c.slot)), seed).toEqual([]);
      const firstShift = actions.slice(0, actions.findIndex((a) => a.type === 'endPlan'));
      expect(firstShift.some((a) => a.type === 'order' && a.order.type === 'build' && a.order.moduleId === 'docking'), seed).toBe(true);
    }
  });

  it('steady opens a second Docking Bay in most campaigns, since the bay is the only income', () => {
    const two = seeds(50).filter(
      (seed) => simulateStation(seed, 'campaign', STATION_CONTENT, 'steady').state.slots.filter((m) => m?.moduleId === 'docking').length >= 2,
    );
    expect(two.length).toBeGreaterThanOrEqual(35);
  });

  it('steady reaches a strictly higher mean score than random, and random at least idle (50 seeds)', () => {
    for (const mode of MODES) {
      const idle = meanScore('idle', mode, 50);
      const random = meanScore('random', mode, 50);
      const steady = meanScore('steady', mode, 50);
      expect(steady, `${mode}: steady ${steady} vs random ${random}`).toBeGreaterThan(random);
      expect(random, `${mode}: random ${random} vs idle ${idle}`).toBeGreaterThanOrEqual(idle);
    }
  });

  it('an unknown unlock id gates nothing and only changes the stored unlocks field', () => {
    const none = simulateStation('unlock-seed', 'campaign', STATION_CONTENT, 'idle', []);
    const some = simulateStation('unlock-seed', 'campaign', STATION_CONTENT, 'idle', ['x']);
    expect(some.state.unlocks).toEqual(['x']);
    expect({ ...some.state, unlocks: [] }).toEqual(none.state);
  });

  it('the real evt-derelict unlock changes the campaign deck and pool but never a daily run', () => {
    const decks = (unlocks: string[]): string[][] =>
      seeds(40, 'unlock').map((seed) => simulateStation(seed, 'campaign', STATION_CONTENT, 'idle', unlocks).state.deck);
    const none = decks([]);
    const some = decks(['evt-derelict']);
    expect(none.flat()).not.toContain('derelictShip');
    expect(some.flat()).toContain('derelictShip');
    expect(some).not.toEqual(none);
    const idle = simulateStation('unlock-seed', 'campaign', STATION_CONTENT, 'idle', ['evt-derelict']);
    expect(idle.state.unlocks).toEqual(['evt-derelict']);
    expect(hashStation(idle.state)).not.toBe(hashStation(simulateStation('unlock-seed', 'campaign', STATION_CONTENT, 'idle', []).state));

    const dailyNone = simulateStation('unlock-seed', 'daily', STATION_CONTENT, 'steady', []);
    const dailySome = simulateStation('unlock-seed', 'daily', STATION_CONTENT, 'steady', ['evt-derelict', 'x']);
    expect(dailySome.actions).toEqual(dailyNone.actions);
    expect(dailySome.state.deck).toEqual(dailyNone.state.deck);
    expect(hashStation(dailySome.state)).toBe(hashStation(dailyNone.state));
  });
});

describe('station balance', () => {
  it('the campaign is winnable, not by chance, and the daily stays survivable (500 seeds)', () => {
    const rate = (policy: BotPolicy, mode: 'campaign' | 'daily'): number =>
      seeds(500).filter((seed) => simulateStation(seed, mode, STATION_CONTENT, policy).state.result === 'won').length / 5;
    const steady = rate('steady', 'campaign');
    expect(steady).toBeGreaterThanOrEqual(30);
    expect(steady).toBeLessThanOrEqual(50);
    expect(rate('random', 'campaign')).toBeLessThanOrEqual(1);
    expect(rate('steady', 'daily')).toBeGreaterThanOrEqual(90);
  }, 120_000);
});

describe('station balance: every day', () => {
  it('steady survives the daily on at least 90% of 500 dates', () => {
    const day = (i: number): string => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
    const won = Array.from({ length: 500 }, (_, i) => `daily-${day(i)}`).filter(
      (seed) => simulateStation(seed, 'daily', STATION_CONTENT, 'steady').state.result === 'won',
    ).length;
    expect(won).toBeGreaterThanOrEqual(450);
  }, 120_000);
});

describe('station balance: supplies', () => {
  it('the supply half of the hull cost matters: halving it wins clearly more campaigns (200 seeds)', () => {
    const cheapFood = structuredClone(STATION_CONTENT);
    for (const cost of cheapFood.hullCost) cost.supplies = Math.floor(cost.supplies / 2);
    const wins = (content: typeof STATION_CONTENT): number =>
      seeds(200).filter((seed) => simulateStation(seed, 'campaign', content, 'steady').state.result === 'won').length / 2;
    expect(wins(cheapFood) - wins(STATION_CONTENT)).toBeGreaterThanOrEqual(10);
  }, 120_000);
});

describe('replayStation', () => {
  for (const policy of POLICIES) {
    for (const mode of MODES) {
      it(`${policy} ${mode}: replaying a simulated run gives no rejects and the same hash`, () => {
        for (const seed of seeds(20, 'replay')) {
          const sim = simulateStation(seed, mode, STATION_CONTENT, policy);
          const r = replayStation(seed, mode, sim.actions, STATION_CONTENT);
          expect(r.rejected).toBe(0);
          expect(hashStation(r.state)).toBe(hashStation(sim.state));
        }
      });
    }
  }

  it('counts rejected orders and skips them', () => {
    const r = replayStation(
      's',
      'daily',
      [
        { type: 'order', order: { type: 'build', slot: 0, moduleId: 'solar' } },
        { type: 'order', order: { type: 'repair', slot: 7 } },
        { type: 'continue' },
        { type: 'endPlan' },
      ],
      STATION_CONTENT,
    );
    expect(r.rejected).toBe(3);
    expect(r.state.phase).toBe('report');
  });
});

describe('stationTags', () => {
  it('lists result, tier and mode', () => {
    const { state, actions } = simulateStation('tags', 'daily', STATION_CONTENT, 'idle');
    expect(stationTags(state, actions)).toEqual([`result:${state.result}`, `tier:${state.tier}`, 'mode:daily']);
  });
});
