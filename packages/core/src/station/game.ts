import { clone } from '../sim/clone';
import { beginShift, eventAtTick3 } from './events';
import { resolveShift } from './resolve';
import { ORDERS_PER_SHIFT } from './state';
import type { StationState } from './state';
import type { StationContent } from './types';

export const MAX_NO_AIR_SHIFTS = 2;

export function isEnded(state: StationState): boolean {
  return state.phase === 'ended';
}

/** Win or loss after shift `state.shift` has been resolved, or null while the run goes on. */
function decide(state: StationState, content: StationContent): 'won' | 'lost' | null {
  if (state.crew.length === 0 || state.noAirShifts >= MAX_NO_AIR_SHIFTS) return 'lost';
  const last = state.shift >= content.scenarios[state.mode].shifts;
  if (!last) return null;
  if (state.mode === 'daily') return 'won';
  return state.tier === 3 ? 'won' : 'lost';
}

/**
 * Ends the planning phase: resolves the shift (the event applies at tick 3), then checks win and loss.
 * Any phase other than `plan` returns the state unchanged. The input is never mutated.
 */
export function endPlan(state: StationState, content: StationContent): StationState {
  if (state.phase !== 'plan') return state;
  const before = new Set(state.crew.map((c) => c.id));
  const event = eventAtTick3(content);
  let afterEvent: Set<string> | null = null;
  const s = resolveShift(state, content, {
    eventAtTick3: (cur) => {
      const next = event(cur);
      afterEvent = new Set(next.crew.map((c) => c.id));
      return next;
    },
  });
  if (s.report !== null && afterEvent !== null) {
    const kept: Set<string> = afterEvent;
    const byEvent = [...before].filter((id) => !kept.has(id));
    // Crew removed by the event come first; morale losses were already listed by the resolver.
    s.report.lostCrew = [...byEvent, ...s.report.lostCrew];
  }
  const result = decide(s, content);
  if (result !== null) {
    s.phase = 'ended';
    s.result = result;
  }
  return s;
}

/** From `report`: next shift, fresh Orders, the next deck event announced. Otherwise unchanged. */
export function advance(state: StationState, content: StationContent): StationState {
  if (state.phase !== 'report') return state;
  if (state.shift >= content.scenarios[state.mode].shifts) return state;
  const s = clone(state);
  s.shift += 1;
  s.phase = 'plan';
  s.orders = ORDERS_PER_SHIFT;
  s.chosenResponse = null;
  return beginShift(s, content);
}
