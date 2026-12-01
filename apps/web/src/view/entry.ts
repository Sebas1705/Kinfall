import { gameFromSearch } from '@kinfall/core/games/registry';

/**
 * The page a URL search string opens. Only Kinfall deep links skip the hub; `?game=simulator`
 * opens the hub until the lazy station is wired in.
 */
export function entryFromSearch(search: string): 'hub' | 'kinfall' {
  return gameFromSearch(search) === 'kinfall' ? 'kinfall' : 'hub';
}
