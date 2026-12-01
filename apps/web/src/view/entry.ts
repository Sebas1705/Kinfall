import { gameFromSearch } from '@kinfall/core/games/registry';

/**
 * The page a URL search string opens. Kinfall deep links skip the hub for Kinfall's title and
 * `?game=simulator` opens the station (loaded lazily); anything else opens the hub.
 */
export function entryFromSearch(search: string): 'hub' | 'kinfall' | 'station' {
  const game = gameFromSearch(search);
  return game === 'kinfall' ? 'kinfall' : game === 'simulator' ? 'station' : 'hub';
}
