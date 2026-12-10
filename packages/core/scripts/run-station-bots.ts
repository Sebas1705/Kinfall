// Plays N seeded station games per policy and mode and prints aggregate statistics.
// Usage: npm run bots:station -- 500   (tier2/tier3: share of runs ending at that hull tier)
import { simulateStation } from '../src/station/bot';
import type { BotPolicy } from '../src/station/bot';
import { STATION_CONTENT } from '../src/station/content';
import { stationScore } from '../src/station/score';

const n = Number.parseInt(process.argv[3] ?? '500', 10);
if (!Number.isInteger(n) || n <= 0) throw new Error(`usage: npm run bots:station -- <positive seed count>, got ${process.argv[3]}`);

const POLICIES: BotPolicy[] = ['idle', 'random', 'steady'];
const MODES = ['campaign', 'daily'] as const;

console.log(`seeds per row: ${n}`);
console.log('policy  mode      win rate   mean score   mean shifts    tier2    tier3');
for (const mode of MODES) {
  for (const policy of POLICIES) {
    let wins = 0;
    let score = 0;
    let shifts = 0;
    const tiers = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const { state } = simulateStation(`bot-${i}`, mode, STATION_CONTENT, policy);
      if (state.result === 'won') wins++;
      score += stationScore(state, STATION_CONTENT);
      shifts += state.shift;
      tiers[state.tier]!++;
    }
    // Floats are printed with toFixed here only; nothing is fed back into the simulation.
    console.log(
      `${policy.padEnd(7)} ${mode.padEnd(9)} ${((100 * wins) / n).toFixed(1).padStart(7)}%   ${(score / n).toFixed(1).padStart(10)}   ${(shifts / n).toFixed(1).padStart(11)}   ${((100 * tiers[2]!) / n).toFixed(1).padStart(5)}%   ${((100 * tiers[3]!) / n).toFixed(1).padStart(5)}%`,
    );
  }
}
