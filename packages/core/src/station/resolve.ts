import { clone } from '../sim/clone';
import type { ModuleInst, StationState, TickEntry } from './state';
import type { ModuleId, ResourceId, Resources, StationContent } from './types';

export const TICKS_PER_SHIFT = 6;
export const RESOURCE_CAP = 999;
export const AIR_PENALTY = 5;
export const SUPPLIES_PENALTY = 3;
const RESOURCE_IDS: readonly ResourceId[] = ['power', 'air', 'supplies', 'credits'];

export interface ResolveHooks {
  /** Called once, at the start of tick 3, with the current state; the returned state carries forward. */
  eventAtTick3?: (state: StationState) => StationState;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function crewAt(state: StationState, slot: number): number {
  let n = 0;
  for (const c of state.crew) if (c.slot === slot) n++;
  return n;
}

function levelIndex(m: ModuleInst): number {
  return m.level - 1;
}

/** Power: switches off the least important consumers until demand fits, then updates the pool. */
function powerPhase(state: StationState, content: StationContent): { online: Set<number>; offline: ModuleId[] } {
  const online = new Set<number>();
  const offline: ModuleId[] = [];
  let production = 0;
  let demand = 0;
  const consumers: { slot: number; priority: number; use: number }[] = [];
  state.slots.forEach((m, slot) => {
    if (!m) return;
    if (m.health <= 0) {
      offline.push(m.moduleId);
      return;
    }
    const def = content.modules[m.moduleId];
    const use = def.powerUse[levelIndex(m)] ?? 0;
    online.add(slot);
    if (use < 0) {
      production += -use;
    } else {
      demand += use;
      consumers.push({ slot, priority: def.priority, use });
    }
  });
  const available = state.resources.power + production;
  consumers.sort((a, b) => b.priority - a.priority || b.slot - a.slot);
  for (const c of consumers) {
    if (demand <= available) break;
    online.delete(c.slot);
    demand -= c.use;
    offline.push(state.slots[c.slot]!.moduleId);
  }
  state.resources.power = clamp(available - demand, 0, RESOURCE_CAP);
  return { online, offline };
}

/** Production: online modules add their output scaled by assigned crew. */
function productionPhase(state: StationState, content: StationContent, online: Set<number>): void {
  state.slots.forEach((m, slot) => {
    if (!m || !online.has(slot)) return;
    const def = content.modules[m.moduleId];
    const out: Partial<Resources> = { ...(def.output[levelIndex(m)] ?? {}) };
    if (m.moduleId === 'greenhouse' && m.mode === 'oxygen') {
      out.air = out.supplies ?? 0;
      delete out.supplies;
    }
    const needed = def.crewNeeded;
    const assigned = Math.min(crewAt(state, slot), needed);
    for (const id of RESOURCE_IDS) {
      const base = out[id];
      if (!base) continue;
      const amount = needed === 0 ? base : Math.floor((base * assigned) / needed);
      state.resources[id] = clamp(state.resources[id] + amount, 0, RESOURCE_CAP);
    }
  });
}

/** Crew: consume air and supplies, apply morale penalties, then habitat comfort. */
function crewPhase(state: StationState, online: Set<number>): void {
  const n = state.crew.length;
  const airNeed = n;
  const suppliesNeed = Math.floor((n + 1) / 2);
  const airShort = state.resources.air < airNeed;
  const suppliesShort = state.resources.supplies < suppliesNeed;
  state.resources.air = Math.max(0, state.resources.air - airNeed);
  state.resources.supplies = Math.max(0, state.resources.supplies - suppliesNeed);
  let comfort = 0;
  state.slots.forEach((m, slot) => {
    if (m && m.moduleId === 'habitat' && online.has(slot)) comfort += m.level;
  });
  // Comfort only helps while air and supplies are sufficient, so a starving station keeps losing morale.
  const comfortNow = airShort || suppliesShort ? 0 : comfort;
  for (const c of state.crew) {
    let morale = c.morale;
    if (airShort) morale -= AIR_PENALTY;
    if (suppliesShort) morale -= SUPPLIES_PENALTY;
    c.morale = clamp(morale + comfortNow, 0, 100);
  }
}

/** Resolves one shift (six ticks). Only the `plan` phase resolves; any other phase returns an unchanged copy. */
export function resolveShift(state: StationState, content: StationContent, hooks: ResolveHooks = {}): StationState {
  if (state.phase !== 'plan') return clone(state);
  let s = clone(state);
  const start: Resources = { ...s.resources };
  const ticks: TickEntry[] = [];
  for (let tick = 1; tick <= TICKS_PER_SHIFT; tick++) {
    if (tick === 3 && hooks.eventAtTick3) s = clone(hooks.eventAtTick3(s));
    const { online, offline } = powerPhase(s, content);
    productionPhase(s, content, online);
    crewPhase(s, online);
    ticks.push({ tick, resources: { ...s.resources }, offline });
  }
  const lostCrew = s.crew.filter((c) => c.morale <= 0).map((c) => c.id);
  s.crew = s.crew.filter((c) => c.morale > 0);
  s.orders = 0;
  s.noAirShifts = s.resources.air === 0 ? s.noAirShifts + 1 : 0;
  const delta = {} as Resources;
  for (const id of RESOURCE_IDS) delta[id] = s.resources[id] - start[id];
  s.report = {
    shift: s.shift,
    ticks,
    eventId: s.pendingResponse,
    responseId: s.chosenResponse,
    lostCrew,
    delta,
  };
  s.phase = 'report';
  return s;
}
