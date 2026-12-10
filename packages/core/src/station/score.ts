import type { StationState } from './state';
import type { StationContent } from './types';

/**
 * Final or running score: shifts survived * 100 + crew alive * 50 + tier * 200 + floor(credits / 10).
 * A run lost at shift n survived n - 1 shifts; every other state counts the current shift.
 */
export function stationScore(state: StationState, _content: StationContent): number {
  const survived = state.result === 'lost' ? state.shift - 1 : state.shift;
  return survived * 100 + state.crew.length * 50 + state.tier * 200 + Math.floor(state.resources.credits / 10);
}
