import { validateStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { eventForShift } from '../../src/station/state';
import type { StationState } from '../../src/station/state';

/**
 * `validateStation` for states a test built by hand: tests often force `pendingResponse` to a chosen event or empty the
 * crew without ending the run, which a real game never does. This swaps in the announcement the engine would have
 * made (and drops a response that belongs to another event), so everything else is still checked strictly.
 */
export function validateSound(s: StationState): string | null {
  const due = eventForShift(s.deck, s.shift, s.tier, STATION_CONTENT);
  const swapped = s.pendingResponse !== due;
  const ended = s.crew.length === 0 && s.phase !== 'ended';
  return validateStation(
    {
      ...s,
      pendingResponse: swapped ? due : s.pendingResponse,
      chosenResponse: swapped ? null : s.chosenResponse,
      phase: ended ? 'ended' : s.phase,
      result: ended ? 'lost' : s.result,
    },
    STATION_CONTENT,
  );
}
