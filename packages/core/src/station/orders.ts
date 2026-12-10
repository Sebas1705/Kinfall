import { clone } from '../sim/clone';
import { hasOwn, isRecord } from '../sim/guards';
import { slotUnlocked } from './state';
import type { CrewMember, ModuleInst, StationState } from './state';
import type { CrewRole, ModuleId, StationContent } from './types';

export type Order =
  | { type: 'build'; slot: number; moduleId: ModuleId }
  | { type: 'upgrade'; slot: number }
  | { type: 'repair'; slot: number }
  | { type: 'assign'; crewId: string; slot: number | null }
  | { type: 'mode'; slot: number; mode: string }
  | { type: 'hull' }
  | { type: 'recruit'; role: CrewRole }
  | { type: 'respond'; responseId: string };

export interface OrderResult {
  state: StationState;
  ok: boolean;
  error?: string;
}

export const REPAIR_SUPPLIES = 2;
export const RECRUIT_COST = 30;
export const RECRUIT_MORALE = 60;
export const CREW_ROLES: readonly CrewRole[] = ['engineer', 'botanist', 'medic', 'pilot'];

/**
 * Maximum crew the station can hold at its current tier. Capacity is tier-based (6/7/8); in S1 the Habitat module
 * has no effect on it (it only adds morale comfort during crew resolution).
 */
export function crewCapacity(state: StationState, content: StationContent): number {
  return content.tierCrew[state.tier - 1]!;
}

/** Number of crew members assigned to `slot`. */
export function moduleCrew(state: StationState, slot: number): number {
  let n = 0;
  for (const c of state.crew) if (c.slot === slot) n++;
  return n;
}

class Reject extends Error {}

function fail(message: string): never {
  throw new Reject(message);
}

function slotArg(state: StationState, content: StationContent, slot: unknown): number {
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= state.slots.length) fail('slot out of range');
  if (!slotUnlocked(state, slot, content)) fail('slot locked');
  return slot;
}

function occupied(state: StationState, slot: number): ModuleInst {
  const m = state.slots[slot];
  if (!m) fail('slot is empty');
  return m;
}

function spend(state: StationState, credits: number): void {
  if (state.resources.credits < credits) fail('not enough credits');
  state.resources.credits -= credits;
}

function levelTwoPlus(state: StationState): number {
  let n = 0;
  for (const m of state.slots) if (m && m.level >= 2) n++;
  return n;
}

function apply(s: StationState, order: Record<string, unknown>, content: StationContent): void {
  switch (order.type) {
    case 'build': {
      const slot = slotArg(s, content, order.slot);
      if (typeof order.moduleId !== 'string' || !hasOwn(content.modules, order.moduleId)) fail('unknown module');
      const def = content.modules[order.moduleId as ModuleId];
      if (s.slots[slot]) fail('slot occupied');
      if (def.minTier > s.tier) fail('module needs a higher tier');
      if (def.unlock !== undefined && !s.unlocks.includes(def.unlock)) fail('module locked');
      spend(s, def.buildCost);
      s.slots[slot] = { moduleId: def.id, level: 1, health: 100, mode: def.modes?.[0] ?? null };
      return;
    }
    case 'upgrade': {
      const slot = slotArg(s, content, order.slot);
      const m = occupied(s, slot);
      if (m.level >= 3) fail('already at max level');
      spend(s, content.modules[m.moduleId].upgradeCost[m.level - 1]!);
      m.level = (m.level + 1) as 2 | 3;
      return;
    }
    case 'repair': {
      const slot = slotArg(s, content, order.slot);
      const m = occupied(s, slot);
      if (m.health >= 100) fail('module is not damaged');
      if (s.resources.supplies < REPAIR_SUPPLIES) fail('not enough supplies');
      s.resources.supplies -= REPAIR_SUPPLIES;
      m.health = 100;
      return;
    }
    case 'assign': {
      if (typeof order.crewId !== 'string') fail('unknown crew');
      const member: CrewMember | undefined = s.crew.find((c) => c.id === order.crewId);
      if (!member) fail('unknown crew');
      if (order.slot === null) {
        if (member.slot === null) fail('crew already unassigned');
        member.slot = null;
        return;
      }
      const slot = slotArg(s, content, order.slot);
      const m = occupied(s, slot);
      if (member.slot === slot) fail('crew already assigned there');
      if (moduleCrew(s, slot) >= content.modules[m.moduleId].crewNeeded + 1) fail('module crew is full');
      member.slot = slot;
      return;
    }
    case 'mode': {
      const slot = slotArg(s, content, order.slot);
      const m = occupied(s, slot);
      if (typeof order.mode !== 'string') fail('unknown mode');
      if (!(content.modules[m.moduleId].modes ?? []).includes(order.mode)) fail('unknown mode');
      if (m.mode === order.mode) fail('mode already set');
      m.mode = order.mode;
      return;
    }
    case 'hull': {
      if (s.tier >= 3) fail('already at max tier');
      const target = s.tier + 1;
      if (levelTwoPlus(s) < target) fail('needs more upgraded modules');
      if (s.crew.length < 3 + target) fail('needs more crew');
      const cost = content.hullCost[s.tier - 1]!;
      spend(s, cost.credits);
      if (s.resources.supplies < cost.supplies) fail('not enough supplies');
      s.resources.supplies -= cost.supplies;
      s.tier = target as 2 | 3;
      return;
    }
    case 'recruit': {
      if (typeof order.role !== 'string' || !(CREW_ROLES as readonly string[]).includes(order.role)) fail('unknown role');
      if (!s.slots.some((m) => m !== null && m.moduleId === 'docking' && m.health > 0)) fail('needs a working docking bay');
      if (s.crew.length >= crewCapacity(s, content)) fail('no room for more crew');
      spend(s, RECRUIT_COST);
      s.crew.push({ id: `c${s.nextCrewId}`, role: order.role as CrewRole, morale: RECRUIT_MORALE, slot: null });
      s.nextCrewId += 1;
      return;
    }
    case 'respond': {
      if (s.pendingResponse === null) fail('no event awaiting a response');
      if (s.chosenResponse !== null) fail('response already chosen');
      const ev = hasOwn(content.events, s.pendingResponse) ? content.events[s.pendingResponse] : undefined;
      const resp = ev?.responses.find((r) => r.id === order.responseId);
      if (!resp) fail('unknown response');
      spend(s, resp.costCredits);
      s.chosenResponse = resp.id;
      return;
    }
    default:
      fail('unknown order');
  }
}

/** Applies one order. Pure: rejected orders return an unchanged copy with `ok: false`, never throw. */
export function applyOrder(state: StationState, order: Order, content: StationContent): OrderResult {
  const next = clone(state);
  try {
    if (next.phase !== 'plan') fail('not in the plan phase');
    if (next.orders <= 0) fail('no orders left');
    if (!isRecord(order)) fail('malformed order');
    apply(next, order as unknown as Record<string, unknown>, content);
    next.orders -= 1;
    return { state: next, ok: true };
  } catch (e) {
    if (e instanceof Reject) return { state: clone(state), ok: false, error: e.message };
    return { state: clone(state), ok: false, error: 'invalid order' };
  }
}
