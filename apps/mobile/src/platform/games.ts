// The game registry as the mobile app presents it. The shared registry (core) marks the station
// ('simulator') playable because the web has its screens; this app has none yet, so here it stays
// "coming soon", with the name and tagline it had until then. The mobile sources read the list, the
// status and the focus from this module, never from core.
//
// TEMPORARY: REMOVE IN THE ANDROID STATION PHASE (S3). Delete this file and its test, and import
// GAMES, findGame and initialFocus from '@kinfall/core/games/registry' again.
import { GAMES as CORE_GAMES, type GameDef, type GameId } from '@kinfall/core/games/registry';
import { registerStrings } from '@kinfall/core/platform/registerStrings';
import type { StringKey } from '@kinfall/core/platform/strings';

const NAME_KEY = 'mobile.simulatorSoon.name';
const TAGLINE_KEY = 'mobile.simulatorSoon.tagline';

// Registered here, not in core's hub strings: the web's initial bundle must not carry them.
registerStrings(
  { [NAME_KEY]: 'Simulator', [TAGLINE_KEY]: 'Coming soon.' },
  { [NAME_KEY]: 'Simulador', [TAGLINE_KEY]: 'Próximamente.' },
);

export const GAMES: readonly GameDef[] = CORE_GAMES.map((game) =>
  game.id === 'simulator' ? { ...game, status: 'soon', nameKey: NAME_KEY as StringKey, taglineKey: TAGLINE_KEY as StringKey } : game,
);

export function findGame(id: GameId): GameDef {
  const game = GAMES.find((g) => g.id === id);
  if (!game) throw new Error(`Unknown game: ${id}`);
  return game;
}

/** The game the hub focuses first: `last` if it is a game playable here, else the first one that is. */
export function initialFocus(last: unknown): GameId {
  const playable = GAMES.filter((g) => g.status === 'playable');
  const game = playable.find((g) => g.id === last) ?? playable[0];
  if (!game) throw new Error('No playable game registered');
  return game.id;
}
