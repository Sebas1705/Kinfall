import { RESOURCE_CAP } from './resolve';
import type { StationContent } from './types';

type Obj = Record<string, unknown>;

const RESOURCE_IDS = ['power', 'air', 'supplies', 'credits'];
const ROLES = ['engineer', 'botanist', 'medic', 'pilot'];
const CATEGORIES = ['hazard', 'trade', 'crew', 'fault', 'distress'];
const MODULE_IDS = [
  'reactor',
  'solar',
  'lifeSupport',
  'greenhouse',
  'cargo',
  'workshop',
  'habitat',
  'lab',
  'docking',
  'shield',
];

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function obj(v: unknown): Obj {
  return isObj(v) ? v : {};
}
function list(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function num(v: unknown): number {
  return typeof v === 'number' ? v : Number.NaN;
}
function isInt(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v);
}
function nonNegInt(v: unknown): boolean {
  return isInt(v) && num(v) >= 0;
}
function isTier(v: unknown): boolean {
  return v === 1 || v === 2 || v === 3;
}
function nonEmptyString(v: unknown): boolean {
  return typeof v === 'string' && v.length > 0;
}

/**
 * Returns one message per problem; an empty array means the content is valid.
 * Total: never throws, whatever shape `c` has (malformed data yields messages).
 */
export function validateStationContent(c: StationContent): string[] {
  const errs: string[] = [];
  const root = obj(c);

  if (list(root.tierSlots).join(',') !== '8,14,20') errs.push('tierSlots must be [8, 14, 20]');
  if (list(root.tierCrew).join(',') !== '6,7,8') errs.push('tierCrew must be [6, 7, 8]');
  const hull = list(root.hullCost).map(obj);
  const payable = (n: unknown): boolean => isInt(n) && num(n) > 0 && num(n) <= RESOURCE_CAP;
  if (hull.length !== 2 || !hull.every((h) => payable(h.credits) && payable(h.supplies))) {
    errs.push(`hullCost must be two { credits, supplies } pairs of integers from 1 to ${RESOURCE_CAP}`);
  } else if (num(hull[1]!.credits) <= num(hull[0]!.credits) || num(hull[1]!.supplies) <= num(hull[0]!.supplies)) {
    errs.push('hullCost[1] (Tier 3) must be greater than hullCost[0] (Tier 2) in credits and supplies');
  }

  const modules = obj(root.modules);
  const moduleKeys = Object.keys(modules);
  if ([...moduleKeys].sort().join(',') !== [...MODULE_IDS].sort().join(',')) {
    errs.push(`modules must be exactly: ${MODULE_IDS.join(', ')}`);
  }
  const moduleById = new Map<string, Obj>();
  for (const key of moduleKeys) {
    const m = obj(modules[key]);
    moduleById.set(key, m);
    if (m.id !== key) errs.push(`module ${key}: id does not match its key`);
    for (const f of ['powerUse', 'output', 'upgradeCost']) {
      if (list(m[f]).length !== 3) errs.push(`module ${key}: ${f} must have 3 entries`);
    }
    if (!list(m.powerUse).every(isInt)) errs.push(`module ${key}: powerUse must be integers`);
    list(m.output).forEach((o, i) => {
      if (!isObj(o)) {
        errs.push(`module ${key}: output[${i}] is not an object`);
        return;
      }
      for (const [rk, rv] of Object.entries(o)) {
        if (!RESOURCE_IDS.includes(rk)) errs.push(`module ${key}: output[${i}] has unknown resource ${rk}`);
        else if (!nonNegInt(rv)) errs.push(`module ${key}: output[${i}].${rk} must be a non-negative integer`);
      }
    });
    if (!nonNegInt(m.crewNeeded)) errs.push(`module ${key}: crewNeeded must be a non-negative integer`);
    if (!nonNegInt(m.priority)) errs.push(`module ${key}: priority must be a non-negative integer`);
    if (!(isInt(m.buildCost) && num(m.buildCost) > 0)) errs.push(`module ${key}: buildCost must be a positive integer`);
    if (!list(m.upgradeCost).every(nonNegInt)) errs.push(`module ${key}: upgradeCost must be non-negative integers`);
    if (!isTier(m.minTier)) errs.push(`module ${key}: minTier must be 1, 2 or 3`);
    if (m.modes !== undefined && !(Array.isArray(m.modes) && m.modes.length > 0 && m.modes.every(nonEmptyString))) {
      errs.push(`module ${key}: modes must be a non-empty list of names`);
    }
    if (m.unlock !== undefined && !nonEmptyString(m.unlock)) errs.push(`module ${key}: unlock must be a non-empty string`);
  }
  for (const g of ['lab', 'shield']) {
    if (moduleById.has(g) && !nonEmptyString(moduleById.get(g)?.unlock)) errs.push(`module ${g}: must be unlock-gated`);
  }

  const events = obj(root.events);
  const eventKeys = Object.keys(events);
  const eventById = new Map<string, Obj>();
  if (eventKeys.length < 8) errs.push('at least 8 events are required');
  const seenCategories = new Set<string>();
  for (const key of eventKeys) {
    const e = obj(events[key]);
    eventById.set(key, e);
    if (e.id !== key) errs.push(`event ${key}: id does not match its key`);
    if (!CATEGORIES.includes(String(e.category))) errs.push(`event ${key}: unknown category`);
    else seenCategories.add(String(e.category));
    if (!(e.severity === 1 || e.severity === 2 || e.severity === 3)) errs.push(`event ${key}: severity must be 1, 2 or 3`);
    if (!isTier(e.minTier)) errs.push(`event ${key}: minTier must be 1, 2 or 3`);
    const responses = list(e.responses);
    if (responses.length < 2 || responses.length > 3) errs.push(`event ${key}: needs 2 or 3 responses`);
    const rids = new Set<string>();
    responses.forEach((r, i) => {
      const ro = obj(r);
      const rid = typeof ro.id === 'string' ? ro.id : '';
      if (rid.length === 0) errs.push(`event ${key}: response ${i} has no id`);
      else if (rids.has(rid)) errs.push(`event ${key}: duplicate response id ${rid}`);
      rids.add(rid);
      if (!nonNegInt(ro.costCredits)) errs.push(`event ${key}: response ${rid || i} costCredits must be a non-negative integer`);
    });
    if (e.unlock !== undefined && !nonEmptyString(e.unlock)) errs.push(`event ${key}: unlock must be a non-empty string`);
  }
  for (const cat of CATEGORIES) if (!seenCategories.has(cat)) errs.push(`no event in category ${cat}`);
  if (!eventKeys.some((k) => nonEmptyString(eventById.get(k)?.unlock))) errs.push('at least one event must be unlock-gated');

  const scenarios = obj(root.scenarios);
  for (const sk of ['campaign', 'daily']) {
    const s = obj(scenarios[sk]);
    const p = `scenario ${sk}`;
    if (s.id !== sk) errs.push(`${p}: id must be ${sk}`);
    if (!(isInt(s.shifts) && num(s.shifts) > 0)) errs.push(`${p}: shifts must be a positive integer`);
    const res = obj(s.startResources);
    for (const rk of RESOURCE_IDS) {
      if (!nonNegInt(res[rk])) errs.push(`${p}: start resource ${rk} must be a non-negative integer`);
    }
    for (const rk of Object.keys(res)) if (!RESOURCE_IDS.includes(rk)) errs.push(`${p}: unknown start resource ${rk}`);

    const usedSlots = new Set<number>();
    list(s.startModules).forEach((raw, i) => {
      const sm = obj(raw);
      const mid = String(sm.moduleId);
      const mdef = moduleById.get(mid);
      if (!mdef) errs.push(`${p}: startModules[${i}] has unknown module id ${mid}`);
      else {
        if (mdef.minTier !== 1) errs.push(`${p}: startModules[${i}] module ${mid} is not legal at Tier 1`);
        if (nonEmptyString(mdef.unlock)) errs.push(`${p}: startModules[${i}] module ${mid} is unlock-gated`);
      }
      const slot = sm.slot;
      if (!isInt(slot) || num(slot) < 0 || num(slot) >= 8) {
        errs.push(`${p}: startModules[${i}] slot must be an integer 0..7 (Tier 1 slots)`);
      } else if (usedSlots.has(num(slot))) errs.push(`${p}: duplicate start slot ${num(slot)}`);
      else usedSlots.add(num(slot));
      if (!(isInt(sm.level) && num(sm.level) >= 1 && num(sm.level) <= 3)) errs.push(`${p}: startModules[${i}] level must be 1..3`);
    });

    const crew = list(s.startCrew);
    if (crew.length < 1 || crew.length > 6) errs.push(`${p}: startCrew must have 1..6 members`);
    crew.forEach((raw, i) => {
      if (!ROLES.includes(String(obj(raw).role))) errs.push(`${p}: startCrew[${i}] has unknown role`);
    });

    if (s.deck === null) {
      if (sk === 'daily') errs.push(`${p}: deck must be a fixed list`);
    } else if (!Array.isArray(s.deck)) {
      errs.push(`${p}: deck must be a list or null`);
    } else {
      if (s.deck.length !== s.shifts) errs.push(`${p}: deck length must equal shifts`);
      s.deck.forEach((id, i) => {
        const e = eventById.get(String(id));
        if (!e) errs.push(`${p}: deck[${i}] unknown event id ${String(id)}`);
        else {
          if (e.minTier !== 1) errs.push(`${p}: deck[${i}] event ${String(id)} is not legal at Tier 1`);
          if (nonEmptyString(e.unlock)) errs.push(`${p}: deck[${i}] event ${String(id)} is unlock-gated`);
        }
      });
    }
  }
  if (num(obj(scenarios.daily).shifts) !== 12) errs.push('scenario daily: shifts must be 12');
  if (num(obj(scenarios.campaign).shifts) !== 30) errs.push('scenario campaign: shifts must be 30');

  return errs;
}
