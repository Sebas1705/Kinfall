import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { replayStation, stationTags } from '../../src/station/bot';
import type { StationAction } from '../../src/station/bot';
import { hashStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { stationScore } from '../../src/station/score';

interface StationGolden {
  seed: string;
  mode: 'campaign' | 'daily';
  policy: 'random' | 'steady';
  actions: StationAction[];
  finalHash: string;
  result: 'won' | 'lost';
  score: number;
  tags: string[];
}

const FILE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'golden', 'station.golden.json');
const entries = JSON.parse(readFileSync(FILE, 'utf8')) as StationGolden[];

describe('golden station runs', () => {
  it('has at least 6 distinct entries covering a win, a loss and a daily run', () => {
    expect(entries.length).toBeGreaterThanOrEqual(6);
    expect(new Set(entries.map((e) => e.finalHash)).size).toBe(entries.length);
    expect(entries.some((e) => e.result === 'won')).toBe(true);
    expect(entries.some((e) => e.result === 'lost')).toBe(true);
    expect(entries.some((e) => e.mode === 'daily')).toBe(true);
    for (const e of entries) {
      expect(e.actions.length, `${e.seed}/${e.mode}`).toBeGreaterThan(0);
      expect(e.tags).toContain(`result:${e.result}`);
    }
  });

  for (const e of entries) {
    it(`replays ${e.seed}/${e.mode}/${e.policy} to the recorded hash, result, score and tags`, () => {
      const r = replayStation(e.seed, e.mode, e.actions, STATION_CONTENT);
      expect(r.rejected).toBe(0);
      expect(hashStation(r.state)).toBe(e.finalHash);
      expect(r.state.phase).toBe('ended');
      expect(r.state.result).toBe(e.result);
      expect(stationScore(r.state, STATION_CONTENT)).toBe(e.score);
      expect(stationTags(r.state, e.actions)).toEqual(e.tags);
    });
  }
});
