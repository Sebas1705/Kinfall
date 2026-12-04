import { clone } from '../sim/clone';
import { hasOwn } from '../sim/guards';
import { createRng } from '../sim/rng';
import { STATION_CONTENT } from './content';
import { crewCapacity, RECRUIT_MORALE } from './orders';
import { RESOURCE_CAP } from './resolve';
import { eventForShift } from './state';
import type { StationState } from './state';
import type { EventDef, ResourceId, StationContent } from './types';

/** What the planning phase shows about the current shift's event: never the outcome. */
export interface Forecast {
  eventId: string;
  category: EventDef['category'];
  severity: 1 | 2 | 3;
}

/** One change an event makes. All fields are optional and independent. */
export interface EffectItem {
  resource?: ResourceId;
  /** Signed change of `resource`. */
  amount?: number;
  moduleSlot?: number;
  /** Signed change of the health of the module in `moduleSlot`. */
  healthDelta?: number;
  /** +1 adds a crew member (if there is room), -1 removes the last one. */
  crewDelta?: number;
  /** Signed morale change applied to every crew member. */
  moraleDelta?: number;
}

export type EventEffect = EffectItem[];

type Outcome = (responseId: string | null, roll: number, state: StationState, severity: number) => EventEffect;

/** The outcome roll for shift `shift`; depends only on the seed and the shift, never on player choices. */
export function rollFor(seed: string, shift: number): number {
  return createRng(`${seed}|outcome|${shift}`).nextInt(100);
}

const res = (resource: ResourceId, amount: number): EffectItem => ({ resource, amount });

/** Combined damage reduction from working shield modules (level * 10 each). */
function shieldReduction(state: StationState): number {
  let n = 0;
  for (const m of state.slots) if (m && m.moduleId === 'shield' && m.health > 0) n += m.level * 10;
  return n;
}

function occupiedSlots(state: StationState): number[] {
  const out: number[] = [];
  state.slots.forEach((m, i) => {
    if (m) out.push(i);
  });
  return out;
}

/** Damages `hits` distinct occupied slots, starting at a roll-derived position. */
function strike(state: StationState, roll: number, hits: number, damage: number): EventEffect {
  const slots = occupiedSlots(state);
  const n = Math.min(hits, slots.length);
  const dealt = Math.max(0, damage - shieldReduction(state));
  const out: EventEffect = [];
  if (slots.length === 0 || dealt <= 0) return out;
  for (let i = 0; i < n; i++) out.push({ moduleSlot: slots[(roll + i) % slots.length]!, healthDelta: -dealt });
  return out;
}

function slotsOf(state: StationState, moduleId: string): number[] {
  const out: number[] = [];
  state.slots.forEach((m, i) => {
    if (m && m.moduleId === moduleId) out.push(i);
  });
  return out;
}

const hasMedic = (state: StationState): boolean => state.crew.some((c) => c.role === 'medic');

const OUTCOMES: Record<string, Outcome> = {
  meteorShower: (r, roll, s, sev) => {
    const damage = 15 * sev;
    return strike(s, roll, 1 + (roll % 3), r === 'reinforce' ? Math.floor(damage / 2) : damage);
  },
  // Deviation from the "offline for the shift" design: the module's health is set to 0 and stays there until it is
  // repaired (no transient state field exists). Choosing `shelter` avoids the effect entirely.
  solarFlare: (r, _roll, s) => {
    if (r === 'shelter') return [];
    const out: EventEffect = [];
    s.slots.forEach((m, i) => {
      if (m && m.health > 0 && m.health < 50) out.push({ moduleSlot: i, healthDelta: -m.health });
    });
    return out;
  },
  dustCloud: (r, _roll, _s, sev) => [res('power', r === 'filter' ? -1 : -5 * sev)],
  supplyDrop: (r, roll) => {
    if (r === 'claim') return [res('supplies', 10)];
    if (r === 'bargain') return roll >= 40 ? [res('supplies', 10), res('credits', 30)] : [res('supplies', 4)];
    return [res('supplies', 6)];
  },
  visitorsTrade: (r, roll, s) => {
    if (r === 'trade') {
      const n = Math.min(10, s.resources.supplies);
      return n > 0 ? [res('supplies', -n), res('credits', n * 2)] : [];
    }
    if (r === 'barter') return roll >= 50 ? [res('credits', 10)] : [res('supplies', 5)];
    return [];
  },
  tradeConvoy: (r, roll) => {
    if (r === 'trade') return roll >= 30 ? [res('supplies', 20), res('credits', 20)] : [res('supplies', 10)];
    return [];
  },
  illness: (r, roll, s) => {
    if (hasMedic(s) || s.crew.length === 0) return [];
    if (r === 'treat') return [];
    if (r === 'quarantine') return roll < 20 ? [{ crewDelta: -1 }, { moraleDelta: -5 }] : [{ moraleDelta: -5 }];
    return roll < 40 ? [{ crewDelta: -1 }] : [];
  },
  crewQuarrel: (r, roll) => {
    if (r === 'mediate') return [{ moraleDelta: roll >= 50 ? 3 : -2 }];
    return [{ moraleDelta: -8 }];
  },
  stowaway: (r) => {
    if (r === 'welcome') return [{ crewDelta: 1 }, res('supplies', -2)];
    if (r === 'turnAway') return [{ moraleDelta: -5 }];
    return [res('supplies', -4), { moraleDelta: -3 }];
  },
  reactorFault: (r, roll, s) => {
    if (r === 'repair') return [];
    const damage = r === 'reboot' ? (roll >= 50 ? 10 : 40) : 40;
    return slotsOf(s, 'reactor').map((moduleSlot) => ({ moduleSlot, healthDelta: -damage }));
  },
  lifeSupportGlitch: (r, _roll, s, sev) => {
    if (r === 'patch') return [res('air', -2)];
    const out: EventEffect = [res('air', -8 * sev)];
    for (const moduleSlot of slotsOf(s, 'lifeSupport')) out.push({ moduleSlot, healthDelta: -20 });
    return out;
  },
  distressCall: (r, roll) => {
    if (r !== 'rescue') return [];
    return roll >= 50 ? [{ crewDelta: 1 }, res('credits', 20)] : [res('air', -20)];
  },
  microMeteors: (r, roll, s, sev) => {
    if (r === 'evacuate') return [{ moraleDelta: -5 }];
    const damage = 4 * sev;
    return strike(s, roll, 2 + (roll % 3), r === 'patch' ? Math.floor(damage / 2) : damage);
  },
  airLeak: (r, _roll, _s, sev) => {
    if (r === 'seal') return [res('air', -5)];
    if (r === 'isolate') return [res('air', -5 * sev)];
    return [res('air', -10 * sev)];
  },
  derelictShip: (r, roll) => {
    if (r === 'salvage') return roll >= 40 ? [res('supplies', 20), res('credits', 30)] : [res('power', -5)];
    if (r === 'board') return roll >= 50 ? [res('credits', 60), { crewDelta: 1 }] : [res('air', -10), { moraleDelta: -10 }];
    return [];
  },
};

/**
 * The effect of an event for a response (`null` and `ignore` are the default outcome).
 * Pure; severity comes from `content`. Unknown events have no effect.
 */
export function outcomeFor(
  eventId: string,
  responseId: string | null,
  roll: number,
  state: StationState,
  content: StationContent = STATION_CONTENT,
): EventEffect {
  if (!hasOwn(OUTCOMES, eventId) || !hasOwn(content.events, eventId)) return [];
  const resp = responseId === 'ignore' ? null : responseId;
  return OUTCOMES[eventId]!(resp, roll, state, content.events[eventId]!.severity);
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function applyItem(s: StationState, item: EffectItem, content: StationContent): void {
  if (item.resource !== undefined && item.amount !== undefined) {
    s.resources[item.resource] = clamp(s.resources[item.resource] + item.amount, 0, RESOURCE_CAP);
  }
  if (item.moduleSlot !== undefined && item.healthDelta !== undefined) {
    const m = s.slots[item.moduleSlot];
    if (m) m.health = clamp(m.health + item.healthDelta, 0, 100);
  }
  if (item.crewDelta !== undefined && item.crewDelta > 0) {
    for (let i = 0; i < item.crewDelta && s.crew.length < crewCapacity(s, content); i++) {
      s.crew.push({ id: `c${s.nextCrewId}`, role: 'pilot', morale: RECRUIT_MORALE, slot: null });
      s.nextCrewId += 1;
    }
  } else if (item.crewDelta !== undefined && item.crewDelta < 0) {
    for (let i = 0; i < -item.crewDelta && s.crew.length > 0; i++) s.crew.pop();
  }
  if (item.moraleDelta !== undefined) {
    for (const c of s.crew) c.morale = clamp(c.morale + item.moraleDelta, 0, 100);
  }
}

/** Applies an effect list to a copy of `state`; resources, health and morale are clamped, crew stays within capacity. */
export function applyEffect(state: StationState, effect: EventEffect, content: StationContent): StationState {
  const s = clone(state);
  for (const item of effect) applyItem(s, item, content);
  return s;
}

/** The hook for `resolveShift`: applies the pending event with this shift's roll and the chosen response. */
export function eventAtTick3(content: StationContent): (s: StationState) => StationState {
  return (state) => {
    const s = clone(state);
    if (s.pendingResponse === null) return s;
    const effect = outcomeFor(s.pendingResponse, s.chosenResponse, rollFor(s.seed, s.shift), s, content);
    return applyEffect(s, effect, content);
  };
}

/**
 * The event the player can see, never its outcome. In `plan` it is the pending event of the current shift
 * (`deck[shift - 1]`, or null when its `minTier` was above the hull tier when the shift began); in `report` it is
 * the next shift's event (`deck[shift]`, gated by the current tier). Null once ended or past the deck.
 */
export function forecast(state: StationState, content: StationContent): Forecast | null {
  let id: string | null;
  if (state.phase === 'plan') id = state.pendingResponse;
  else if (state.phase === 'report') id = eventForShift(state.deck, state.shift + 1, state.tier, content);
  else id = null;
  if (id === null || !hasOwn(content.events, id)) return null;
  const def = content.events[id]!;
  return { eventId: def.id, category: def.category, severity: def.severity };
}

/**
 * Announces the current shift's event and clears any earlier choice. An event whose `minTier` is above the current
 * hull tier at the start of the shift does not fire: `pendingResponse` stays null.
 */
export function beginShift(state: StationState, content: StationContent): StationState {
  const s = clone(state);
  s.pendingResponse = eventForShift(s.deck, s.shift, s.tier, content);
  s.chosenResponse = null;
  return s;
}
