import { canonicalize, fnv1a64 } from '../sim/codec';
import { isInt, isRecord, unknownKey } from '../sim/guards';
import { ORDERS_PER_SHIFT, SLOT_COUNT } from './state';
import type { StationState } from './state';
import type { StationContent } from './types';

const STATE_KEYS = [
  'version',
  'seed',
  'mode',
  'unlocks',
  'shift',
  'phase',
  'resources',
  'tier',
  'slots',
  'crew',
  'orders',
  'deck',
  'pendingResponse',
  'chosenResponse',
  'noAirShifts',
  'report',
  'result',
  'nextCrewId',
] as const;
const RESOURCE_KEYS = ['power', 'air', 'supplies', 'credits'] as const;
const MODULE_KEYS = ['moduleId', 'level', 'health', 'mode'] as const;
const CREW_KEYS = ['id', 'role', 'morale', 'slot'] as const;
const REPORT_KEYS = ['shift', 'ticks', 'eventId', 'responseId', 'lostCrew', 'delta'] as const;
const TICK_KEYS = ['tick', 'resources', 'offline'] as const;
const ROLES = ['engineer', 'botanist', 'medic', 'pilot'];
const CREW_ID = /^c([1-9][0-9]*)$/;

function has(o: object, k: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, k);
}

export function hashStation(s: StationState): string {
  return fnv1a64(canonicalize(s));
}

/** Canonical JSON `{ version: 1, checksum, state }`, the same envelope as `serializeState`. */
export function serializeStation(s: StationState): string {
  return canonicalize({ version: 1, checksum: hashStation(s), state: s });
}

function validateResources(r: unknown, where: string, allowNegative: boolean): string | null {
  if (!isRecord(r)) return `${where} must be an object`;
  const extra = unknownKey(r, RESOURCE_KEYS, where);
  if (extra) return extra;
  for (const k of RESOURCE_KEYS) {
    const v = r[k];
    if (!isInt(v)) return `${where}.${k} must be an integer`;
    if (!allowNegative && v < 0) return `${where}.${k} must not be negative`;
  }
  return null;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function validateReport(r: unknown, content: StationContent): string | null {
  if (!isRecord(r)) return 'state.report must be null or an object';
  const extra = unknownKey(r, REPORT_KEYS, 'state.report');
  if (extra) return extra;
  if (!isInt(r.shift) || r.shift < 1) return 'state.report.shift must be a positive integer';
  if (!Array.isArray(r.ticks)) return 'state.report.ticks must be an array';
  for (let i = 0; i < r.ticks.length; i++) {
    const t: unknown = r.ticks[i];
    const where = `state.report.ticks[${i}]`;
    if (!isRecord(t)) return `${where} must be an object`;
    const tExtra = unknownKey(t, TICK_KEYS, where);
    if (tExtra) return tExtra;
    if (!isInt(t.tick) || t.tick < 1) return `${where}.tick must be a positive integer`;
    const res = validateResources(t.resources, `${where}.resources`, false);
    if (res) return res;
    if (!isStringArray(t.offline) || t.offline.some((m) => !has(content.modules, m))) {
      return `${where}.offline must list known module ids`;
    }
  }
  for (const k of ['eventId', 'responseId'] as const) {
    const v = r[k];
    if (v !== null && typeof v !== 'string') return `state.report.${k} must be null or a string`;
  }
  if (typeof r.eventId === 'string' && !has(content.events, r.eventId)) {
    return `state.report.eventId has unknown event id ${JSON.stringify(r.eventId)}`;
  }
  if (!isStringArray(r.lostCrew)) return 'state.report.lostCrew must be an array of strings';
  return validateResources(r.delta, 'state.report.delta', true);
}

function check(s: unknown, content: StationContent): string | null {
  if (!isRecord(s)) return 'state must be an object';
  const extra = unknownKey(s, STATE_KEYS, 'state');
  if (extra) return extra;
  for (const k of STATE_KEYS) if (!has(s, k)) return `state.${k} is missing`;
  if (s.version !== 1) return 'state.version must be 1';
  if (typeof s.seed !== 'string') return 'state.seed must be a string';
  if (s.mode !== 'campaign' && s.mode !== 'daily') return 'state.mode must be "campaign" or "daily"';
  const scenario = content.scenarios[s.mode];

  if (!isStringArray(s.unlocks)) return 'state.unlocks must be an array of strings';
  for (let i = 0; i < s.unlocks.length; i++) {
    if (s.unlocks[i]!.length === 0) return 'state.unlocks must not contain empty ids';
    if (i > 0 && s.unlocks[i - 1]! >= s.unlocks[i]!) return 'state.unlocks must be sorted and unique';
  }
  if (s.mode === 'daily' && s.unlocks.length > 0) return 'state.unlocks must be empty for the daily scenario';
  const unlocks = s.unlocks;

  if (!isInt(s.shift) || s.shift < 1 || s.shift > scenario.shifts) return 'state.shift is out of range';
  if (s.phase !== 'plan' && s.phase !== 'report' && s.phase !== 'ended') return 'state.phase is invalid';
  const res = validateResources(s.resources, 'state.resources', false);
  if (res) return res;
  if (s.tier !== 1 && s.tier !== 2 && s.tier !== 3) return 'state.tier must be 1, 2 or 3';
  const tier = s.tier;

  if (!Array.isArray(s.slots) || s.slots.length !== SLOT_COUNT) return `state.slots must have ${SLOT_COUNT} entries`;
  const unlockedSlots = content.tierSlots[tier - 1]!;
  for (let i = 0; i < s.slots.length; i++) {
    const m: unknown = s.slots[i];
    if (m === null) continue;
    const where = `state.slots[${i}]`;
    if (!isRecord(m)) return `${where} must be null or an object`;
    const mExtra = unknownKey(m, MODULE_KEYS, where);
    if (mExtra) return mExtra;
    if (i >= unlockedSlots) return `${where} is occupied but locked at tier ${tier}`;
    if (typeof m.moduleId !== 'string' || !has(content.modules, m.moduleId)) return `${where} has unknown module id`;
    const def = content.modules[m.moduleId as keyof typeof content.modules];
    if (def.minTier > tier) return `${where} module is not legal at tier ${tier}`;
    if (def.unlock !== undefined && !unlocks.includes(def.unlock)) return `${where} module is not unlocked`;
    if (m.level !== 1 && m.level !== 2 && m.level !== 3) return `${where}.level must be 1, 2 or 3`;
    if (!isInt(m.health) || m.health < 0 || m.health > 100) return `${where}.health must be an integer between 0 and 100`;
    if (def.modes) {
      if (typeof m.mode !== 'string' || !def.modes.includes(m.mode)) return `${where}.mode must be one of the module modes`;
    } else if (m.mode !== null) return `${where}.mode must be null`;
  }

  if (!Array.isArray(s.crew) || s.crew.length > content.tierCrew[tier - 1]!) return 'state.crew exceeds the tier crew limit';
  const seen = new Set<string>();
  let maxId = 0;
  for (let i = 0; i < s.crew.length; i++) {
    const c: unknown = s.crew[i];
    const where = `state.crew[${i}]`;
    if (!isRecord(c)) return `${where} must be an object`;
    const cExtra = unknownKey(c, CREW_KEYS, where);
    if (cExtra) return cExtra;
    const id = c.id;
    const m = typeof id === 'string' ? CREW_ID.exec(id) : null;
    if (typeof id !== 'string' || !m) return `${where}.id must look like "c1"`;
    if (seen.has(id)) return `${where}.id is duplicated`;
    seen.add(id);
    maxId = Math.max(maxId, Number(m[1]));
    if (typeof c.role !== 'string' || !ROLES.includes(c.role)) return `${where}.role is unknown`;
    if (!isInt(c.morale) || c.morale < 0 || c.morale > 100) return `${where}.morale must be an integer between 0 and 100`;
    if (c.slot !== null) {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= SLOT_COUNT || s.slots[c.slot] === null) {
        return `${where}.slot must be null or an occupied slot`;
      }
    }
  }
  if (!isInt(s.nextCrewId) || s.nextCrewId <= maxId) return 'state.nextCrewId must exceed every crew id';

  if (!isInt(s.orders) || s.orders < 0 || s.orders > ORDERS_PER_SHIFT) return `state.orders must be 0..${ORDERS_PER_SHIFT}`;

  if (!isStringArray(s.deck) || s.deck.length !== scenario.shifts) return 'state.deck must have one id per scenario shift';
  for (let i = 0; i < s.deck.length; i++) {
    const id = s.deck[i]!;
    if (!has(content.events, id)) return `state.deck[${i}] has unknown event id ${JSON.stringify(id)}`;
    const gate = content.events[id]!.unlock;
    if (gate !== undefined && !unlocks.includes(gate)) return `state.deck[${i}] event is not unlocked`;
  }
  if (scenario.deck !== null && s.deck.join('|') !== scenario.deck.join('|')) {
    return 'state.deck does not match the scenario deck';
  }

  const pending = s.pendingResponse;
  if (pending !== null && (typeof pending !== 'string' || !has(content.events, pending))) {
    return 'state.pendingResponse must be null or a known event id';
  }
  if (s.chosenResponse !== null) {
    if (typeof s.chosenResponse !== 'string' || typeof pending !== 'string') return 'state.chosenResponse requires a pending event';
    const ev = content.events[pending]!;
    if (!ev.responses.some((r) => r.id === s.chosenResponse)) return 'state.chosenResponse is not a response of the pending event';
  }
  if (!isInt(s.noAirShifts) || s.noAirShifts < 0 || s.noAirShifts > 2) return 'state.noAirShifts must be 0..2';

  if (s.report !== null) {
    const rp = validateReport(s.report, content);
    if (rp) return rp;
  } else if (s.phase === 'report') return 'state.report must not be null in the report phase';

  if (s.result !== null && s.result !== 'won' && s.result !== 'lost') return 'state.result is invalid';
  if (s.phase === 'ended' && s.result === null) return 'state.result must be set when the run has ended';
  if (s.phase !== 'ended' && s.result !== null) return 'state.result must be null while the run is live';
  return null;
}

/**
 * Structural and consistency checks for a station state from untrusted data (a save).
 * Returns a message for the first problem, or null when the state is valid. Never throws.
 */
export function validateStation(s: unknown, content: StationContent): string | null {
  try {
    return check(s, content);
  } catch (e) {
    return `state could not be checked: ${e instanceof Error ? e.message : 'unknown error'}`;
  }
}

export type DeserializeStationResult = { ok: true; state: StationState } | { ok: false; error: string };

/** Never throws; any parse, version, checksum or structure failure returns `{ ok: false }`. */
export function deserializeStation(text: string, content: StationContent): DeserializeStationResult {
  try {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: 'Station save is not valid JSON.' };
    }
    if (!isRecord(parsed)) return { ok: false, error: 'Station save has an unexpected shape.' };
    if (parsed.version !== 1) return { ok: false, error: `Unsupported station save version: ${canonicalize(parsed.version)}.` };
    const extra = unknownKey(parsed, ['version', 'checksum', 'state'], 'save');
    if (extra) return { ok: false, error: `Station save is invalid: ${extra}.` };
    if (typeof parsed.checksum !== 'string') return { ok: false, error: 'Station save has no checksum.' };
    if (fnv1a64(canonicalize(parsed.state)) !== parsed.checksum) {
      return { ok: false, error: 'Station save checksum does not match (the data is corrupted).' };
    }
    const problem = validateStation(parsed.state, content);
    if (problem) return { ok: false, error: `Station save is invalid: ${problem}.` };
    return { ok: true, state: parsed.state as StationState };
  } catch (e) {
    return { ok: false, error: `Station save could not be read: ${e instanceof Error ? e.message : 'unknown error'}.` };
  }
}
