// Regenerates packages/core/tests/golden/station.golden.json. Owner-run: npm run golden:station
// The golden test never rewrites that file; review the diff before committing it.
// Seeds are the fixed list golden-0 .. golden-199, tried in both modes with the steady and random policies,
// so the output is deterministic (running this twice yields a byte-identical file).
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulateStation, stationTags } from '../src/station/bot';
import type { BotPolicy, StationAction } from '../src/station/bot';
import { hashStation } from '../src/station/codec';
import { STATION_CONTENT } from '../src/station/content';
import { stationScore } from '../src/station/score';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'golden', 'station.golden.json');
const SEEDS = 200;
const MIN_ENTRIES = 6;
const POLICIES: BotPolicy[] = ['steady', 'random'];
const MODES = ['campaign', 'daily'] as const;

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

const candidates: StationGolden[] = [];
for (let i = 0; i < SEEDS; i++) {
  for (const mode of MODES) {
    for (const policy of POLICIES) {
      const seed = `golden-${i}`;
      const { state, actions } = simulateStation(seed, mode, STATION_CONTENT, policy);
      if (state.phase !== 'ended' || state.result === null) throw new Error(`run ${seed}/${mode}/${policy} did not end`);
      candidates.push({
        seed,
        mode,
        policy: policy === 'random' ? 'random' : 'steady',
        actions,
        finalHash: hashStation(state),
        result: state.result,
        score: stationScore(state, STATION_CONTENT),
        tags: stationTags(state, actions),
      });
    }
  }
}

const chosen: StationGolden[] = [];
const missing: string[] = [];
function take(label: string, match: (e: StationGolden) => boolean, required: boolean): void {
  const hit = candidates.find((e) => !chosen.some((c) => c.finalHash === e.finalHash) && match(e));
  if (hit) chosen.push(hit);
  else if (required) missing.push(label);
  else console.log(`note: no candidate for "${label}" within ${SEEDS} seeds`);
}

// Required coverage first (the generator fails loudly when any is missing), then optional extras and fillers.
take('a won daily run (steady)', (e) => e.mode === 'daily' && e.policy === 'steady' && e.result === 'won', true);
take('a won daily run (random)', (e) => e.mode === 'daily' && e.policy === 'random' && e.result === 'won', true);
take('a lost daily run', (e) => e.mode === 'daily' && e.result === 'lost', true);
take('a lost campaign run (steady, full length)', (e) => e.mode === 'campaign' && e.policy === 'steady' && e.result === 'lost', true);
take('a lost campaign run (random)', (e) => e.mode === 'campaign' && e.policy === 'random' && e.result === 'lost', true);
take('a won campaign run', (e) => e.mode === 'campaign' && e.result === 'won', false);
take('a run that reached tier 2 or more', (e) => !e.tags.includes('tier:1'), false);
take('a second lost campaign run (random)', (e) => e.mode === 'campaign' && e.policy === 'random' && e.result === 'lost', true);
take('a second lost daily run', (e) => e.mode === 'daily' && e.result === 'lost', true);

if (missing.length > 0) throw new Error(`required golden categories not found within ${SEEDS} seeds: ${missing.join('; ')}`);
if (chosen.length < MIN_ENTRIES) throw new Error(`only ${chosen.length} distinct golden runs found in ${SEEDS} seeds`);
if (!chosen.some((e) => e.result === 'won')) throw new Error('no won entry chosen');
if (!chosen.some((e) => e.result === 'lost')) throw new Error('no lost entry chosen');
if (!chosen.some((e) => e.mode === 'daily')) throw new Error('no daily entry chosen');

writeFileSync(OUT, `${JSON.stringify(chosen, null, 2)}\n`);
console.log(`wrote ${chosen.length} golden station entries to ${OUT}`);
for (const e of chosen) {
  console.log(`  ${e.seed}/${e.mode}/${e.policy}: actions=${e.actions.length} result=${e.result} score=${e.score} tags=${e.tags.join(',')} hash=${e.finalHash}`);
}
