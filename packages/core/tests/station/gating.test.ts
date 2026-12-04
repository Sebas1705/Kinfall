import { describe, expect, it } from 'vitest';
import { validateStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { beginShift, forecast } from '../../src/station/events';
import { advance, endPlan, isEnded } from '../../src/station/game';
import { simulateStation } from '../../src/station/bot';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

const C = STATION_CONTENT;
const GATED = ['microMeteors', 'airLeak', 'derelictShip'];
const gated = (id: string | undefined): boolean => id !== undefined && C.events[id]!.minTier > 1;

/** Plays a state to the end with idle orders, collecting the event id of each report. */
function playIdle(start: StationState): { events: (string | null)[]; shifts: number; final: StationState } {
  const events: (string | null)[] = [];
  let s = start;
  while (!isEnded(s)) {
    s = endPlan(s, C);
    events.push(s.report!.eventId);
    if (isEnded(s)) break;
    s = advance(s, C);
  }
  return { events, shifts: events.length, final: s };
}

/** First seed whose campaign deck holds a gated event at (0-based) index `at`, optionally also checking `pred`. */
function seedWithGatedAt(at: number): string {
  for (let i = 0; i < 500; i++) {
    const seed = `gate-${i}`;
    if (gated(createStation(seed, 'campaign', C).deck[at])) return seed;
  }
  throw new Error('no seed found');
}

describe('event minTier gate', () => {
  it('a Tier 1 station never fires tier-gated events, but keeps them in the deck', () => {
    let sawGatedInDeck = false;
    let skipped = 0;
    for (let i = 0; i < 40; i++) {
      const start = createStation(`t1-${i}`, 'campaign', C, ['evt-derelict']);
      const deck = [...start.deck];
      const { events, final } = playIdle(start);
      expect(final.tier).toBe(1);
      for (const id of events) expect(GATED).not.toContain(id);
      events.forEach((id, idx) => {
        if (gated(deck[idx])) {
          sawGatedInDeck = true;
          expect(id, `seed ${i} shift ${idx + 1}`).toBeNull();
          skipped++;
        } else expect(id).toBe(deck[idx]);
      });
      expect(final.deck).toEqual(deck);
    }
    expect(sawGatedInDeck).toBe(true);
    expect(skipped).toBeGreaterThan(0);
  });

  it('createStation announces null when deck[0] is gated, and the state validates', () => {
    const seed = seedWithGatedAt(0);
    const s = createStation(seed, 'campaign', C);
    expect(s.pendingResponse).toBeNull();
    expect(forecast(s, C)).toBeNull();
    expect(validateStation(s, C)).toBeNull();
  });

  it('after the hull reaches Tier 2 a gated event can fire', () => {
    const seed = seedWithGatedAt(0);
    const s0 = createStation(seed, 'campaign', C);
    const s = beginShift({ ...s0, tier: 2 }, C);
    expect(s.pendingResponse).toBe(s0.deck[0]);
    expect(GATED).toContain(s.pendingResponse);
    expect(forecast(s, C)!.eventId).toBe(s0.deck[0]);
    s.resources.air = 999;
    s.resources.supplies = 999;
    s.resources.power = 999;
    const out = endPlan(s, C);
    expect(out.report!.eventId).toBe(s0.deck[0]);
    expect(validateStation(out, C)).toBeNull();
  });

  it('the tier is read at the start of the shift: upgrading mid-plan does not announce a gated event', () => {
    const seed = seedWithGatedAt(0);
    const s = createStation(seed, 'campaign', C);
    const mid = { ...s, tier: 2 as const };
    expect(mid.pendingResponse).toBeNull();
    expect(forecast(mid, C)).toBeNull();
    expect(endPlan(mid, C).report!.eventId).toBeNull();
    expect(validateStation(mid, C)).toBeNull();
  });

  it('the deck does not depend on player choices', () => {
    for (const seed of ['d1', 'd2', 'd3', 'd4']) {
      const a = simulateStation(seed, 'campaign', C, 'idle', ['evt-derelict']).state;
      const b = simulateStation(seed, 'campaign', C, 'steady', ['evt-derelict']).state;
      const c = simulateStation(seed, 'campaign', C, 'random', ['evt-derelict']).state;
      const fresh = createStation(seed, 'campaign', C, ['evt-derelict']);
      expect(a.deck).toEqual(fresh.deck);
      expect(b.deck).toEqual(fresh.deck);
      expect(c.deck).toEqual(fresh.deck);
    }
  });
});

describe('forecast phases', () => {
  it('plan shows the pending event of the current shift', () => {
    const s = createStation('fp1', 'daily', C);
    const f = forecast(s, C)!;
    expect(f.eventId).toBe(s.deck[0]);
    expect(Object.keys(f).sort()).toEqual(['category', 'eventId', 'severity']);
  });

  it('report shows the next shift event, gated by the current tier', () => {
    const seed = seedWithGatedAt(1);
    const s0 = createStation(seed, 'campaign', C);
    s0.resources.air = 999;
    s0.resources.supplies = 999;
    s0.resources.power = 999;
    const r = endPlan(s0, C);
    expect(r.phase).toBe('report');
    expect(r.shift).toBe(1);
    // deck[1] is gated and the tier is 1: nothing to announce.
    expect(forecast(r, C)).toBeNull();
    const up = forecast({ ...r, tier: 2 }, C)!;
    expect(up.eventId).toBe(r.deck[1]);
    // The forecast matches what the next shift announces.
    expect(advance(r, C).pendingResponse).toBeNull();
    expect(advance({ ...r, tier: 2 }, C).pendingResponse).toBe(r.deck[1]);
  });

  it('report shows deck[shift] for an ungated event', () => {
    const s = createStation('fp3', 'daily', C);
    const r = endPlan(s, C);
    expect(forecast(r, C)!.eventId).toBe(C.scenarios.daily.deck![1]);
  });

  it('is null when ended, and null in report on the last shift (past the deck)', () => {
    const s = createStation('fp4', 'daily', C);
    const lastReport = endPlan({ ...s, shift: 12, resources: { power: 999, air: 999, supplies: 999, credits: 0 } }, C);
    expect(lastReport.shift).toBe(12);
    expect(forecast(lastReport, C)).toBeNull();
    expect(forecast({ ...s, phase: 'ended', result: 'lost' }, C)).toBeNull();
    expect(forecast(beginShift({ ...s, shift: 13 }, C), C)).toBeNull();
  });
});
