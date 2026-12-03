// The registry as the mobile app sees it: the station stays "coming soon" until its screens exist here.
// REMOVE IN THE ANDROID STATION PHASE (S3), together with src/platform/games.ts.
import { afterEach, describe, expect, it } from '@jest/globals';
import { GAMES as CORE_GAMES } from '@kinfall/core/games/registry';
import { setLang, t } from '@kinfall/core/platform/i18n';

import { GAMES, findGame, initialFocus } from '../../src/platform/games';

// The app's TypeScript config has no Node types: declare the little the source scan below uses.
declare const __dirname: string;
const { readdirSync, readFileSync } = require('node:fs') as {
  readdirSync(dir: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
};

afterEach(() => setLang('en'));

describe('mobile game registry', () => {
  it('lists the shared games in the shared order', () => {
    expect(GAMES.map((g) => g.id)).toEqual(CORE_GAMES.map((g) => g.id));
  });

  it('presents the simulator as soon and leaves the shared registry (the web) as it is', () => {
    expect(findGame('simulator').status).toBe('soon');
    expect(GAMES.find((g) => g.id === 'simulator')?.status).toBe('soon');
    expect(CORE_GAMES.find((g) => g.id === 'simulator')?.status).toBe('playable');
    for (const g of CORE_GAMES.filter((c) => c.id !== 'simulator')) expect(findGame(g.id)).toBe(g);
  });

  it.each([
    ['en', 'Simulator', 'Coming soon.'],
    ['es', 'Simulador', 'Próximamente.'],
  ] as const)('keeps the wording it had while it was soon (%s)', (lang, name, tagline) => {
    setLang(lang);
    const game = findGame('simulator');
    expect([t(game.nameKey), t(game.taglineKey)]).toEqual([name, tagline]);
  });

  it.each(['simulator', 'survival', 'kinfall', 'garbage', '', undefined, null, 7])('focuses Kinfall for the stored value %p', (last) => {
    expect(initialFocus(last)).toBe('kinfall');
  });

  it('throws for an unknown id, as the shared findGame does', () => {
    expect(() => findGame('nope' as never)).toThrow('Unknown game: nope');
  });

  // The shared registry's status is the web's: a mobile source that reads it directly would skip the override.
  it('is the only mobile source that reads the shared list or status', () => {
    const src = `${__dirname}/../../src`;
    const offenders = readdirSync(src, { recursive: true })
      .map((f) => f.replace(/\\/g, '/'))
      .filter((f) => /\.tsx?$/.test(f) && f !== 'platform/games.ts')
      .filter((f) =>
        [...readFileSync(`${src}/${f}`, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'@kinfall\/core\/games\/registry'/g)].some((m) =>
          /\b(GAMES|findGame|isPlayable|initialFocus|gameFromSearch)\b/.test(m[1]!),
        ),
      );
    expect(offenders).toEqual([]);
  });
});
