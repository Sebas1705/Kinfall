import { describe, expect, it } from 'vitest';
import { STATION_CONTENT } from '../../src/station/content';
import { stationScore } from '../../src/station/score';
import { createStation } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

const C = STATION_CONTENT;

function base(): StationState {
  const s = createStation('sc', 'campaign', C);
  s.shift = 10;
  s.tier = 2;
  s.resources.credits = 95;
  return s;
}

describe('stationScore', () => {
  it('matches the formula for a live state (shifts survived = shift)', () => {
    const s = base();
    expect(stationScore(s, C)).toBe(10 * 100 + s.crew.length * 50 + 2 * 200 + 9);
  });

  it('counts one shift fewer when the run was lost at that shift', () => {
    const s = base();
    s.phase = 'ended';
    s.result = 'lost';
    expect(stationScore(s, C)).toBe(9 * 100 + s.crew.length * 50 + 2 * 200 + 9);
  });

  it('counts the full shift for a win', () => {
    const s = base();
    s.phase = 'ended';
    s.result = 'won';
    expect(stationScore(s, C)).toBe(10 * 100 + s.crew.length * 50 + 2 * 200 + 9);
  });

  it('floors credits / 10 and returns an integer', () => {
    const s = base();
    s.resources.credits = 9;
    const lo = stationScore(s, C);
    s.resources.credits = 10;
    expect(stationScore(s, C) - lo).toBe(1);
    expect(Number.isInteger(lo)).toBe(true);
  });

  it('is never lowered by more crew alive', () => {
    const s = base();
    const full = s.crew.slice();
    let prev = -1;
    for (let n = 0; n <= full.length; n++) {
      const score = stationScore({ ...s, crew: full.slice(0, n) }, C);
      expect(score).toBeGreaterThanOrEqual(prev);
      prev = score;
    }
  });

  it('scores a run lost at shift 1 with nothing left by tier alone', () => {
    const s = createStation('sc0', 'campaign', C);
    s.crew = [];
    s.resources.credits = 0;
    s.phase = 'ended';
    s.result = 'lost';
    expect(stationScore(s, C)).toBe(200);
  });
});
