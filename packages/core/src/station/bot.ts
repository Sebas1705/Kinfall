import { createRng } from '../sim/rng';
import type { Rng } from '../sim/rng';
import { forecast } from './events';
import { advance, endPlan } from './game';
import { applyOrder, crewCapacity, moduleCrew, RECRUIT_COST, REPAIR_SUPPLIES } from './orders';
import type { Order } from './orders';
import { createStation, ORDERS_PER_SHIFT } from './state';
import type { StationState } from './state';
import type { ModuleId, StationContent } from './types';

export type StationAction = { type: 'order'; order: Order } | { type: 'endPlan' } | { type: 'continue' };

export type BotPolicy = 'idle' | 'random' | 'steady';

/** Hard stop for the play loop; no scenario runs longer (campaign is 30 shifts). */
const MAX_SHIFTS = 40;
/** Attempts the random policy makes to find a valid order before it gives up on the shift. */
const RANDOM_ATTEMPTS = 24;

/** Credits kept in hand for event responses. */
const RESERVE = 15;
/** Docking Bays worth having in a campaign: the bay is the only income, and a third one never pays back. */
const BAYS = 2;

const ROLES = ['engineer', 'botanist', 'medic', 'pilot'] as const;
const RANDOM_KINDS = ['build', 'upgrade', 'repair', 'assign', 'mode', 'hull', 'recruit', 'respond'] as const;

/**
 * Modules whose output depends on crew, most important first; they get crew before anything else. The reactor is not
 * here: its power does not depend on crew.
 */
const STAFF_ORDER: ModuleId[] = ['lifeSupport', 'greenhouse', 'docking', 'lab', 'workshop'];
const CRITICAL: ModuleId[] = ['reactor', 'lifeSupport', 'greenhouse'];

function sortedModuleIds(content: StationContent): ModuleId[] {
  return (Object.keys(content.modules) as ModuleId[]).sort();
}

// ---------------------------------------------------------------------------------------------
// Random policy
// ---------------------------------------------------------------------------------------------

function randomOrder(state: StationState, content: StationContent, rng: Rng): Order {
  const kind = RANDOM_KINDS[rng.nextInt(RANDOM_KINDS.length)]!;
  const slots = content.tierSlots[state.tier - 1]!;
  switch (kind) {
    case 'build': {
      const ids = sortedModuleIds(content);
      return { type: 'build', slot: rng.nextInt(slots), moduleId: ids[rng.nextInt(ids.length)]! };
    }
    case 'upgrade':
      return { type: 'upgrade', slot: rng.nextInt(slots) };
    case 'repair':
      return { type: 'repair', slot: rng.nextInt(slots) };
    case 'assign': {
      const crew = state.crew[rng.nextInt(Math.max(1, state.crew.length))];
      const target = rng.nextInt(slots + 1);
      return { type: 'assign', crewId: crew ? crew.id : 'c0', slot: target === slots ? null : target };
    }
    case 'mode': {
      const modes = ['food', 'oxygen'];
      return { type: 'mode', slot: rng.nextInt(slots), mode: modes[rng.nextInt(modes.length)]! };
    }
    case 'hull':
      return { type: 'hull' };
    case 'recruit':
      return { type: 'recruit', role: ROLES[rng.nextInt(ROLES.length)]! };
    default: {
      const ev = state.pendingResponse !== null ? content.events[state.pendingResponse] : undefined;
      const responses = ev ? ev.responses : [];
      const r = responses[rng.nextInt(Math.max(1, responses.length))];
      return { type: 'respond', responseId: r ? r.id : 'ignore' };
    }
  }
}

/** One valid random order and the state after it, or null when no attempt hit a valid one. */
function pickRandom(state: StationState, content: StationContent, rng: Rng): { order: Order; state: StationState } | null {
  for (let i = 0; i < RANDOM_ATTEMPTS; i++) {
    const order = randomOrder(state, content, rng);
    const r = applyOrder(state, order, content);
    if (r.ok) return { order, state: r.state };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Steady policy: a simple, readable heuristic that only uses the public orders
// ---------------------------------------------------------------------------------------------

interface Rates {
  power: number;
  air: number;
  supplies: number;
  credits: number;
}

/** Expected change per tick when every healthy module is online (what the planner can see). */
function rates(state: StationState, content: StationContent): Rates {
  const r: Rates = { power: 0, air: 0, supplies: 0, credits: 0 };
  state.slots.forEach((m, slot) => {
    if (!m || m.health <= 0) return;
    const def = content.modules[m.moduleId];
    const i = m.level - 1;
    r.power -= def.powerUse[i] ?? 0;
    const out = { ...(def.output[i] ?? {}) };
    if (m.moduleId === 'greenhouse' && m.mode === 'oxygen') {
      out.air = out.supplies ?? 0;
      delete out.supplies;
    }
    const assigned = Math.min(moduleCrew(state, slot), def.crewNeeded);
    const scale = (base: number | undefined): number =>
      base === undefined ? 0 : def.crewNeeded === 0 ? base : Math.floor((base * assigned) / def.crewNeeded);
    r.air += scale(out.air);
    r.supplies += scale(out.supplies);
    r.credits += scale(out.credits);
  });
  r.air -= state.crew.length;
  r.supplies -= Math.floor((state.crew.length + 1) / 2);
  return r;
}

function slotsOf(state: StationState, id: ModuleId): number[] {
  const out: number[] = [];
  state.slots.forEach((m, i) => {
    if (m && m.moduleId === id) out.push(i);
  });
  return out;
}

function freeSlot(state: StationState, content: StationContent): number | null {
  const open = content.tierSlots[state.tier - 1]!;
  for (let i = 0; i < open; i++) if (!state.slots[i]) return i;
  return null;
}

function levelTwoPlus(state: StationState): number {
  let n = 0;
  for (const m of state.slots) if (m && m.level >= 2) n++;
  return n;
}

function owned(state: StationState, content: StationContent, id: ModuleId): boolean {
  const def = content.modules[id];
  return def.minTier <= state.tier && (def.unlock === undefined || state.unlocks.includes(def.unlock));
}

/** Option for the cheapest-per-point choice: cost per unit of gain, compared by cross-multiplication. */
interface Option {
  order: Order;
  cost: number;
  gain: number;
}

function bestOptions(options: Option[]): Order[] {
  return options
    .filter((o) => o.gain > 0)
    .sort((a, b) => a.cost * b.gain - b.cost * a.gain)
    .map((o) => o.order);
}

function outputOf(content: StationContent, id: ModuleId, level: number, key: 'air' | 'supplies' | 'credits'): number {
  return content.modules[id].output[level - 1]?.[key] ?? 0;
}

/** Orders that raise net power by building or upgrading producers, best value first. */
function powerOptions(state: StationState, content: StationContent): Order[] {
  const options: Option[] = [];
  for (const id of ['reactor', 'solar'] as const) {
    const def = content.modules[id];
    for (const slot of slotsOf(state, id)) {
      const m = state.slots[slot]!;
      if (m.level >= 3 || m.health <= 0) continue;
      const gain = (def.powerUse[m.level - 1] ?? 0) - (def.powerUse[m.level] ?? 0);
      options.push({ order: { type: 'upgrade', slot }, cost: def.upgradeCost[m.level - 1]!, gain });
    }
    const free = freeSlot(state, content);
    if (free !== null) options.push({ order: { type: 'build', slot: free, moduleId: id }, cost: def.buildCost, gain: -(def.powerUse[0] ?? 0) });
  }
  return bestOptions(options);
}

/** Chosen response for the announced event, or null to take the default outcome. */
function chooseResponse(state: StationState, content: StationContent, rate: Rates): string | null {
  const id = state.pendingResponse;
  const pick = responseFor(state, content, rate);
  if (id === null || pick === null || state.tier >= 3) return pick;
  // While saving for the next hull, credits only go to what keeps the station alive; otherwise a free answer is taken.
  const responses = content.events[id]?.responses ?? [];
  const cost = responses.find((r) => r.id === pick)?.costCredits ?? 0;
  const essential = id === 'reactorFault' || id === 'airLeak';
  const cheapCrew = pick === 'welcome' && state.crew.length < 3 + state.tier + 1;
  const rich = state.resources.credits - cost >= content.hullCost[state.tier - 1]!.credits + RESERVE;
  if (cost === 0 || essential || cheapCrew || rich) return pick;
  return responses.find((r) => r.id !== 'ignore' && r.costCredits === 0)?.id ?? null;
}

function responseFor(state: StationState, content: StationContent, rate: Rates): string | null {
  const id = state.pendingResponse;
  if (id === null || state.chosenResponse !== null) return null;
  const f = forecast(state, content);
  if (!f) return null;
  const credits = state.resources.credits;
  const damaged = state.slots.some((m) => m !== null && m.health > 0 && m.health < 50);
  const hasMedic = state.crew.some((c) => c.role === 'medic');
  const room = state.crew.length < crewCapacity(state, content);
  switch (id) {
    case 'meteorShower':
      return credits >= 20 + RESERVE ? 'reinforce' : null;
    case 'solarFlare':
      return damaged && credits >= 10 ? 'shelter' : null;
    case 'dustCloud':
      return state.resources.power < 12 && credits >= 10 ? 'filter' : null;
    case 'supplyDrop':
      return 'claim';
    case 'visitorsTrade':
      return state.resources.supplies >= 25 && credits >= 10 ? 'trade' : 'barter';
    case 'tradeConvoy':
      return credits >= 25 + RESERVE ? 'trade' : null;
    case 'illness':
      if (hasMedic) return null;
      return credits >= 15 ? 'treat' : 'quarantine';
    case 'crewQuarrel':
      return 'mediate';
    case 'stowaway':
      return room && state.resources.supplies >= 15 && rate.air >= 1 && credits >= 10 ? 'welcome' : 'turnAway';
    case 'reactorFault':
      if (slotsOf(state, 'reactor').length === 0) return null;
      return credits >= 20 ? 'repair' : 'reboot';
    case 'lifeSupportGlitch':
      return credits >= 10 ? 'patch' : null;
    case 'distressCall':
      return credits >= 30 + RESERVE && state.resources.air >= 40 ? 'rescue' : null;
    case 'microMeteors':
      if (credits >= 30 + 2 * RESERVE) return 'patch';
      return credits >= 15 + RESERVE ? 'evacuate' : null;
    case 'airLeak':
      if (credits >= 25) return 'seal';
      return credits >= 10 ? 'isolate' : null;
    case 'derelictShip':
      return credits >= 20 + RESERVE && state.resources.power >= 10 ? 'salvage' : null;
    default:
      return null;
  }
}

/**
 * The upgrade that adds the next level-2 module for the hull: the Docking Bay first (it also raises income), then the
 * cheapest one the power budget can carry.
 */
function hullUpgrade(state: StationState, content: StationContent, rate: Rates): Order | null {
  let best: { slot: number; cost: number } | null = null;
  for (let slot = 0; slot < state.slots.length; slot++) {
    const m = state.slots[slot];
    if (!m || m.level !== 1 || m.health <= 0) continue;
    const def = content.modules[m.moduleId];
    const use = (def.powerUse[1] ?? 0) - (def.powerUse[0] ?? 0);
    if (use > 0 && rate.power - use < 1) continue;
    const cost = def.upgradeCost[0]!;
    if (m.moduleId === 'docking') return { type: 'upgrade', slot };
    if (best === null || cost < best.cost) best = { slot, cost };
  }
  return best ? { type: 'upgrade', slot: best.slot } : null;
}

/** Orders to try, in priority order; the first one the game accepts is played. */
function steadyCandidates(state: StationState, content: StationContent): Order[] {
  const out: Order[] = [];
  const rate = rates(state, content);
  const res = state.resources;
  const credits = res.credits;
  const remaining = content.scenarios[state.mode].shifts - state.shift;

  // 1. Staff the important modules first, pulling crew from less important ones if needed.
  for (let i = 0; i < STAFF_ORDER.length; i++) {
    const id = STAFF_ORDER[i]!;
    const need = content.modules[id].crewNeeded;
    for (const slot of slotsOf(state, id)) {
      const m = state.slots[slot]!;
      if (m.health <= 0 || moduleCrew(state, slot) >= need) continue;
      const idle = state.crew.find((c) => c.slot === null);
      if (idle) {
        out.push({ type: 'assign', crewId: idle.id, slot });
        continue;
      }
      for (const c of state.crew) {
        if (c.slot === null) continue;
        const from = state.slots[c.slot];
        const rank = from ? STAFF_ORDER.indexOf(from.moduleId) : -1;
        if (from && (rank === -1 || rank > i) && moduleCrew(state, c.slot) > 0) {
          out.push({ type: 'assign', crewId: c.id, slot });
          break;
        }
      }
    }
  }

  // The Docking Bay is the only way to earn credits and to recruit, so it comes before any other spending.
  if (state.mode === 'campaign' && remaining > 6 && slotsOf(state, 'docking').length === 0) {
    const free = freeSlot(state, content);
    if (free !== null && rate.power - content.modules.docking.powerUse[0]! >= 1) out.push({ type: 'build', slot: free, moduleId: 'docking' });
  }

  // A second bay doubles the income. It needs a spare pair of hands, and the bot saves for it before other spending.
  let savingForBay = false;
  const bays = slotsOf(state, 'docking').length;
  const busy = state.slots.reduce((n, m) => n + (m && STAFF_ORDER.includes(m.moduleId) ? content.modules[m.moduleId].crewNeeded : 0), 0);
  if (state.mode === 'campaign' && bays >= 1 && bays < BAYS && remaining >= 12 && state.crew.length > busy) {
    const free = freeSlot(state, content);
    if (free !== null && rate.power - content.modules.docking.powerUse[0]! >= 1) {
      out.push({ type: 'build', slot: free, moduleId: 'docking' });
      savingForBay = credits < content.modules.docking.buildCost;
    }
  }

  // 2. Repairs: anything knocked out, and the critical modules once they are clearly hurt.
  if (res.supplies >= REPAIR_SUPPLIES + 2) {
    state.slots.forEach((m, slot) => {
      if (!m || m.health >= 100) return;
      const critical = CRITICAL.includes(m.moduleId);
      if (m.health <= 0 || (critical && m.health < 70) || m.health < 40) out.push({ type: 'repair', slot });
    });
  }

  // 3. Survival: power and air stay positive, supplies never run dry.
  if (rate.power < 2 || res.power < 6) out.push(...powerOptions(state, content));

  if (rate.air < 1 || res.air < 12) {
    const options: Option[] = [];
    for (const slot of slotsOf(state, 'lifeSupport')) {
      const m = state.slots[slot]!;
      if (m.level >= 3) continue;
      const def = content.modules.lifeSupport;
      const gain = outputOf(content, 'lifeSupport', m.level + 1, 'air') - outputOf(content, 'lifeSupport', m.level, 'air');
      const use = (def.powerUse[m.level] ?? 0) - (def.powerUse[m.level - 1] ?? 0);
      if (rate.power - use >= 1) options.push({ order: { type: 'upgrade', slot }, cost: def.upgradeCost[m.level - 1]!, gain });
    }
    const free = freeSlot(state, content);
    if (free !== null && rate.power - content.modules.lifeSupport.powerUse[0]! >= 1) {
      options.push({ order: { type: 'build', slot: free, moduleId: 'lifeSupport' }, cost: content.modules.lifeSupport.buildCost, gain: 5 });
    }
    out.push(...bestOptions(options));
    // The greenhouse can breathe for the station when supplies are plentiful.
    for (const slot of slotsOf(state, 'greenhouse')) {
      if (state.slots[slot]!.mode !== 'oxygen' && res.air < 15 && res.supplies > 25) out.push({ type: 'mode', slot, mode: 'oxygen' });
    }
    if (rate.power < 2 + content.modules.lifeSupport.powerUse[0]!) out.push(...powerOptions(state, content));
  }
  for (const slot of slotsOf(state, 'greenhouse')) {
    if (state.slots[slot]!.mode === 'oxygen' && res.air > 45) out.push({ type: 'mode', slot, mode: 'food' });
  }

  if (rate.supplies < 1 || res.supplies < 12) {
    const options: Option[] = [];
    for (const slot of slotsOf(state, 'greenhouse')) {
      const m = state.slots[slot]!;
      if (m.level >= 3) continue;
      const def = content.modules.greenhouse;
      const gain = outputOf(content, 'greenhouse', m.level + 1, 'supplies') - outputOf(content, 'greenhouse', m.level, 'supplies');
      const use = (def.powerUse[m.level] ?? 0) - (def.powerUse[m.level - 1] ?? 0);
      if (rate.power - use >= 1) options.push({ order: { type: 'upgrade', slot }, cost: def.upgradeCost[m.level - 1]!, gain });
    }
    const free = freeSlot(state, content);
    if (free !== null && rate.power - content.modules.cargo.powerUse[0]! >= 1) {
      options.push({ order: { type: 'build', slot: free, moduleId: 'cargo' }, cost: content.modules.cargo.buildCost, gain: 1 });
    }
    out.push(...bestOptions(options));
  }

  // 4. Answer the announced event when a response is worth its price.
  const response = chooseResponse(state, content, rate);
  if (response !== null) out.push({ type: 'respond', responseId: response });

  // 5. Crew: staff the modules, and enough crew for the next hull.
  const staffed = state.slots.reduce((n, m) => n + (m && STAFF_ORDER.includes(m.moduleId) ? content.modules[m.moduleId].crewNeeded : 0), 0);
  const forHull = state.tier < 3 ? 3 + state.tier + 1 : 0;
  const wantCrew = Math.min(crewCapacity(state, content), Math.max(staffed, forHull));
  if (!savingForBay && state.crew.length < wantCrew && rate.air >= 1 && (rate.supplies >= 1 || res.supplies >= 20) && credits >= RECRUIT_COST) {
    const role = state.crew.some((c) => c.role === 'medic') ? 'engineer' : 'medic';
    out.push({ type: 'recruit', role });
  }

  // 6. A bigger hull as soon as it is allowed and affordable, keeping one shift of food in the stores.
  const hull = state.tier < 3 ? content.hullCost[state.tier - 1]! : null;
  const shiftFood = 6 * Math.floor((state.crew.length + 1) / 2);
  if (hull && credits >= hull.credits && res.supplies >= hull.supplies + shiftFood) out.push({ type: 'hull' });
  // The upgrades the hull asks for come before any other spending.
  if (!savingForBay && hull && levelTwoPlus(state) < state.tier + 1 && slotsOf(state, 'docking').length > 0) {
    const up = hullUpgrade(state, content, rate);
    if (up) out.push(up);
  }

  // 7. Earn credits: only investments that pay back before the scenario ends.
  const growth: Option[] = [];
  const earners = ['docking', 'lab'] as const;
  for (const id of earners) {
    if (!owned(state, content, id)) continue;
    const def = content.modules[id];
    const present = slotsOf(state, id);
    if (present.length === 0) {
      const free = freeSlot(state, content);
      // A new earner needs power and a free pair of hands to pay anything back.
      const idle = state.crew.filter((c) => c.slot === null).length;
      if (free !== null && rate.power - def.powerUse[0]! >= 1 && (idle > 0 || state.crew.length > staffed) && def.buildCost + RESERVE <= credits) {
        const yieldPerShift = outputOf(content, id, 1, 'credits') * 6;
        if (yieldPerShift * remaining >= def.buildCost) growth.push({ order: { type: 'build', slot: free, moduleId: id }, cost: def.buildCost, gain: yieldPerShift });
      }
      continue;
    }
    for (const slot of present) {
      const m = state.slots[slot]!;
      if (m.level >= 3 || moduleCrew(state, slot) < def.crewNeeded) continue;
      const cost = def.upgradeCost[m.level - 1]!;
      const use = (def.powerUse[m.level] ?? 0) - (def.powerUse[m.level - 1] ?? 0);
      const gainPerShift = (outputOf(content, id, m.level + 1, 'credits') - outputOf(content, id, m.level, 'credits')) * 6;
      if (rate.power - use >= 1 && cost + RESERVE <= credits && gainPerShift * remaining >= cost) {
        growth.push({ order: { type: 'upgrade', slot }, cost, gain: gainPerShift });
      }
    }
  }
  out.push(...bestOptions(growth));
  // Spare power to grow into: keep a little ahead of the next purchase.
  if (credits >= 80 + RESERVE && rate.power < 4) out.push(...powerOptions(state, content));
  return out;
}

function pickSteady(state: StationState, content: StationContent): { order: Order; state: StationState } | null {
  for (const order of steadyCandidates(state, content)) {
    const r = applyOrder(state, order, content);
    if (r.ok) return { order, state: r.state };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/**
 * Plays a whole game and returns the final state and the actions taken.
 * `idle` only ends shifts, `random` plays valid random orders, `steady` follows a simple survival-and-growth heuristic.
 */
export function simulateStation(
  seed: string,
  mode: 'campaign' | 'daily',
  content: StationContent,
  policy: BotPolicy,
  unlocks: string[] = [],
): { state: StationState; actions: StationAction[] } {
  const rng = createRng(`${seed}|bot`);
  let state = createStation(seed, mode, content, unlocks);
  const actions: StationAction[] = [];
  let shifts = 0;
  while (state.phase !== 'ended') {
    if (state.phase === 'plan') {
      if (++shifts > MAX_SHIFTS) throw new Error(`station run ${seed}/${mode}/${policy} exceeded ${MAX_SHIFTS} shifts`);
      if (policy !== 'idle') {
        const budget = policy === 'random' ? rng.nextInt(ORDERS_PER_SHIFT + 1) : ORDERS_PER_SHIFT;
        for (let i = 0; i < budget; i++) {
          const pick = policy === 'random' ? pickRandom(state, content, rng) : pickSteady(state, content);
          if (!pick) break;
          state = pick.state;
          actions.push({ type: 'order', order: pick.order });
        }
      }
      state = endPlan(state, content);
      actions.push({ type: 'endPlan' });
    } else {
      state = advance(state, content);
      actions.push({ type: 'continue' });
    }
  }
  return { state, actions };
}

/** Replays recorded actions on a fresh game. A rejected order (or out-of-phase step) is counted and skipped. */
export function replayStation(
  seed: string,
  mode: 'campaign' | 'daily',
  actions: StationAction[],
  content: StationContent,
  unlocks: string[] = [],
): { state: StationState; rejected: number } {
  let state = createStation(seed, mode, content, unlocks);
  let rejected = 0;
  for (const a of actions) {
    if (a.type === 'order') {
      const r = applyOrder(state, a.order, content);
      if (r.ok) state = r.state;
      else rejected++;
    } else if (a.type === 'endPlan') {
      if (state.phase !== 'plan') {
        rejected++;
        continue;
      }
      state = endPlan(state, content);
    } else {
      const next = advance(state, content);
      if (next === state) rejected++;
      state = next;
    }
  }
  return { state, rejected };
}

/** Result, tier and mode tags of a finished game. */
export function stationTags(state: StationState, _actions: StationAction[]): string[] {
  return [`result:${state.result ?? 'none'}`, `tier:${state.tier}`, `mode:${state.mode}`];
}
