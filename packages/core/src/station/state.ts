import { clone } from '../sim/clone';
import { createRng } from '../sim/rng';
import type { Rng } from '../sim/rng';
import type { CrewRole, ModuleId, Resources, StationContent } from './types';

export interface ModuleInst {
  moduleId: ModuleId;
  level: 1 | 2 | 3;
  /** 0-100; 0 means offline. */
  health: number;
  mode: string | null;
}

export interface CrewMember {
  /** `c1`, `c2`, ... */
  id: string;
  role: CrewRole;
  /** 0-100. */
  morale: number;
  /** Slot index of the module the member is assigned to, or null when unassigned. */
  slot: number | null;
}

export interface TickEntry {
  tick: number;
  resources: Resources;
  offline: ModuleId[];
}

export interface ShiftReport {
  shift: number;
  ticks: TickEntry[];
  eventId: string | null;
  responseId: string | null;
  lostCrew: string[];
  /** Resource change over the whole shift; entries may be negative. */
  delta: Resources;
}

export interface StationState {
  version: 1;
  seed: string;
  mode: 'campaign' | 'daily';
  /** Sorted, unique campaign unlock ids; always empty for the daily scenario. */
  unlocks: string[];
  shift: number;
  phase: 'plan' | 'report' | 'ended';
  resources: Resources;
  tier: 1 | 2 | 3;
  /** Always 20 entries (index `row * 5 + col`); `null` where empty. */
  slots: (ModuleInst | null)[];
  crew: CrewMember[];
  orders: number;
  /** Full ordered event ids, one per scenario shift. */
  deck: string[];
  /** The event id awaiting a response, or null. */
  pendingResponse: string | null;
  chosenResponse: string | null;
  noAirShifts: number;
  report: ShiftReport | null;
  result: 'won' | 'lost' | null;
  nextCrewId: number;
}

export const SLOT_COUNT = 20;
export const ORDERS_PER_SHIFT = 4;
export const START_MORALE = 70;

/** Fisher-Yates, in place. */
function shuffle(items: string[], rng: Rng): string[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = rng.nextInt(i + 1);
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

/**
 * The deck is drawn once at creation. A scenario with its own list (the daily) plays those events in an order set by the
 * seed; the campaign draws from the pool, which unlock-gated events join only when owned.
 */
export function buildDeck(seed: string, mode: 'campaign' | 'daily', content: StationContent, unlocks: string[]): string[] {
  const scenario = content.scenarios[mode];
  const rng = createRng(`${seed}|deck`);
  if (scenario.deck !== null) return shuffle([...scenario.deck], rng);
  const pool = Object.keys(content.events)
    .filter((id) => {
      const gate = content.events[id]!.unlock;
      return gate === undefined || unlocks.includes(gate);
    })
    .sort();
  const deck: string[] = [];
  if (pool.length === 0) return deck;
  if (pool.length >= scenario.shifts) {
    return shuffle(pool, rng).slice(0, scenario.shifts);
  }
  // Pool smaller than the scenario: draw with replacement from the same stream.
  for (let i = 0; i < scenario.shifts; i++) deck.push(pool[rng.nextInt(pool.length)]!);
  return deck;
}

/**
 * The event announced for `shift` when it starts at `tier`: `deck[shift - 1]`, or null when the deck is over or the
 * event needs a higher hull tier (a gated event does not fire; the deck itself never depends on choices).
 */
export function eventForShift(deck: string[], shift: number, tier: number, content: StationContent): string | null {
  const id = deck[shift - 1];
  if (id === undefined || !Object.prototype.hasOwnProperty.call(content.events, id)) return null;
  return content.events[id]!.minTier > tier ? null : id;
}

export function createStation(
  seed: string,
  mode: 'campaign' | 'daily',
  content: StationContent,
  unlocks: string[] = [],
): StationState {
  const scenario = content.scenarios[mode];
  const owned = mode === 'daily' ? [] : [...new Set(unlocks.filter((u) => u.length > 0))].sort();
  const slots: (ModuleInst | null)[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) slots.push(null);
  for (const sm of scenario.startModules) {
    const def = content.modules[sm.moduleId];
    slots[sm.slot] = {
      moduleId: sm.moduleId,
      level: sm.level as 1 | 2 | 3,
      health: 100,
      mode: def.modes?.[0] ?? null,
    };
  }
  const crew: CrewMember[] = scenario.startCrew.map((c, i) => ({
    id: `c${i + 1}`,
    role: c.role,
    morale: START_MORALE,
    slot: null,
  }));
  const deck = buildDeck(seed, mode, content, owned);
  const state: StationState = {
    version: 1,
    seed,
    mode,
    unlocks: owned,
    shift: 1,
    phase: 'plan',
    resources: { ...scenario.startResources },
    tier: 1,
    slots,
    crew,
    orders: ORDERS_PER_SHIFT,
    deck,
    pendingResponse: eventForShift(deck, 1, 1, content),
    chosenResponse: null,
    noAirShifts: 0,
    report: null,
    result: null,
    nextCrewId: crew.length + 1,
  };
  return clone(state);
}

export function slotUnlocked(state: StationState, slot: number, content: StationContent): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < content.tierSlots[state.tier - 1]!;
}
