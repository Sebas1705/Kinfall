// Station view-models: plain data (no functions) built from a StationState, so the web app and a future
// Android client render the same thing. Labels are localised through t; the station strings must be
// registered first (registerStrings). Every enabled flag comes from a dry run of applyOrder, never from
// copied rules.
import { t } from '../platform/i18n';
import { STATION_REJECT_KEYS } from '../platform/strings.station';
import type { StationStringKey } from '../platform/strings.station';
import { forecast } from '../station/events';
import { MAX_NO_AIR_SHIFTS } from '../station/game';
import { applyOrder, CREW_ROLES, moduleCrew, RECRUIT_COST } from '../station/orders';
import type { Order } from '../station/orders';
import { stationScore } from '../station/score';
import { slotUnlocked } from '../station/state';
import type { StationState } from '../station/state';
import type { CrewRole, ModuleDef, ModuleId, ResourceId, StationContent } from '../station/types';

const RESOURCE_ORDER: readonly ResourceId[] = ['power', 'air', 'supplies', 'credits'];

export interface SlotCell {
  slot: number;
  state: 'locked' | 'empty' | 'module';
  moduleId?: ModuleId;
  level?: 1 | 2 | 3;
  health?: number;
  offline?: boolean;
  crew?: number;
  crewNeeded?: number;
  mode?: string;
  /** True when the module produces nothing only because nobody is assigned to it. */
  idle?: boolean;
  /** Full spoken label, e.g. "Slot 3, Greenhouse level 2, health 80%, 1 of 2 crew". */
  label: string;
}

/** Set when the station on screen is a daily challenge. */
export interface DailyTag {
  date: string;
  heading: string;
}

export interface StationModel {
  daily?: DailyTag;
  resources: { id: ResourceId; value: number; delta: number | null; label: string }[];
  shift: number;
  shiftsTotal: number;
  orders: number;
  tier: 1 | 2 | 3;
  slots: SlotCell[];
  forecast: { text: string; category: string; severity: 1 | 2 | 3 } | null;
  /** The event waiting for a response this shift. `options` lists every response of the rules, `ignore` included. */
  response: {
    event: { name: string; severity: 1 | 2 | 3 };
    /** The label of what happens if the player does nothing (`ignore`, which is never offered as an order). */
    defaultOutcome: string | null;
    options: { id: string; label: string; costCredits: number; affordable: boolean }[];
    chosen: string | null;
  } | null;
  /** A one-line tip for the first plan of a campaign with nobody assigned, or null. */
  hint: string | null;
  crew: { id: string; role: CrewRole; morale: number; slot: number | null; label: string }[];
  canEndPlan: boolean;
}

export interface SlotAction {
  order: Order;
  label: string;
  enabled: boolean;
  reason: string | null;
}

export interface ShiftModel {
  daily?: DailyTag;
  shift: number;
  /** Per tick: the resource values, then how many modules were offline (only when some were). */
  ticks: { n: number; lines: string[] }[];
  /** Localised line naming every module that was offline at some tick, each once, or null when none was. */
  offlineLine: string | null;
  event: { text: string; outcome: string } | null;
  deltas: { id: ResourceId; delta: number; label: string }[];
  /** Ids of the crew lost during the shift (data); screens show `lostLine`. */
  lostCrew: string[];
  /** Localised "N crew lost" line, or null when nobody was lost. */
  lostLine: string | null;
  next: { text: string } | null;
  ended: boolean;
}

export interface StationEndModel {
  daily?: DailyTag;
  /** The text result card (daily only). */
  card?: string;
  result: 'won' | 'lost';
  title: string;
  cause: string;
  score: number;
  lines: { label: string; value: string }[];
}

// Content ids build their key at the call site; tests keep the content tables and the string tables in step.
const moduleName = (id: ModuleId): string => t(`station.module.${id}.name` as StationStringKey);
const roleName = (role: CrewRole): string => t(`station.role.${role}` as StationStringKey);
/** A crew member's name for the player: the role, plus a number when several crew share a role. The number is the id's own numeric suffix, so losing a crew member never renumbers the others (the id itself is never shown). */
function crewName(state: StationState, id: string): string {
  const c = state.crew.find((x) => x.id === id);
  if (!c) return '';
  const same = state.crew.filter((x) => x.role === c.role);
  return same.length > 1 ? `${roleName(c.role)} ${/\d+$/.exec(c.id)?.[0] ?? same.indexOf(c) + 1}` : roleName(c.role);
}
const resourceName = (id: ResourceId): string => t(`station.resource.${id}` as StationStringKey);
const modeName = (mode: string): string => t(`station.mode.${mode}` as StationStringKey);
const eventName = (id: string): string => t(`station.event.${id}.name` as StationStringKey);
const responseName = (eventId: string, responseId: string): string => t(`station.event.${eventId}.${responseId}` as StationStringKey);

function valueLabel(id: ResourceId, value: number): string {
  return t('station.report.delta', { resource: resourceName(id), amount: `${value} ${t(`station.unit.${id}` as StationStringKey)}` });
}

function lostLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? t('station.report.lostOne') : t('station.report.lostMany', { n });
}

function forecastText(category: string, severity: number): string {
  return t('station.forecast', { category: t(`station.category.${category}` as StationStringKey), n: severity });
}

/** A crew module with output whose assigned crew scales all of it down to nothing (the scaling of `resolveShift`). */
function unstaffed(def: ModuleDef, level: 1 | 2 | 3, crew: number): boolean {
  if (def.crewNeeded <= 0) return false;
  const output = Object.values(def.output[level - 1] ?? {}).filter((n) => n > 0);
  return output.length > 0 && output.every((n) => Math.floor((n * Math.min(crew, def.crewNeeded)) / def.crewNeeded) === 0);
}

function buildCell(state: StationState, slot: number, content: StationContent): SlotCell {
  const head = t('station.slot.head', { n: slot + 1 });
  if (!slotUnlocked(state, slot, content)) return { slot, state: 'locked', label: `${head}, ${t('station.grid.locked')}` };
  const m = state.slots[slot];
  if (!m) return { slot, state: 'empty', label: `${head}, ${t('station.grid.empty')}` };
  const def = content.modules[m.moduleId];
  const crew = moduleCrew(state, slot);
  const offline = m.health <= 0;
  const name = moduleName(m.moduleId);
  const idle = !offline && unstaffed(def, m.level, crew);
  // An offline module has no health to report, so its label says "offline" instead of "health 0%". An idle one says why
  // it produces nothing instead of its crew count, in a shorter form so the label stays short.
  const parts = [
    head,
    offline
      ? t('station.slot.moduleOff', { name, level: m.level })
      : t(idle ? 'station.slot.moduleIdle' : 'station.slot.module', { name, level: m.level, health: m.health }),
  ];
  if (!idle) {
    if (def.crewNeeded > 0) parts.push(t('station.slot.crew', { n: crew, needed: def.crewNeeded }));
    else if (crew > 0) parts.push(t('station.slot.crewExtra', { n: crew }));
  }
  const cell: SlotCell = {
    slot,
    state: 'module',
    moduleId: m.moduleId,
    level: m.level,
    health: m.health,
    offline,
    crew,
    crewNeeded: def.crewNeeded,
    label: parts.join(', '),
  };
  if (idle) cell.idle = true;
  if (m.mode !== null) cell.mode = m.mode;
  return cell;
}

/** The planning screen as plain data. */
export function buildStationModel(state: StationState, content: StationContent): StationModel {
  const f = forecast(state, content);
  const pending = state.phase === 'plan' && state.pendingResponse !== null ? content.events[state.pendingResponse] : undefined;
  return {
    resources: RESOURCE_ORDER.map((id) => ({
      id,
      value: state.resources[id],
      delta: state.report ? state.report.delta[id] : null,
      label: valueLabel(id, state.resources[id]),
    })),
    shift: state.shift,
    shiftsTotal: content.scenarios[state.mode].shifts,
    orders: state.orders,
    tier: state.tier,
    slots: state.slots.map((_, slot) => buildCell(state, slot, content)),
    forecast: f ? { text: forecastText(f.category, f.severity), category: f.category, severity: f.severity } : null,
    response: pending
      ? {
          event: { name: eventName(pending.id), severity: pending.severity },
          defaultOutcome: pending.responses.some((r) => r.id === 'ignore') ? responseName(pending.id, 'ignore') : null,
          options: pending.responses.map((r) => ({
            id: r.id,
            label: responseName(pending.id, r.id),
            costCredits: r.costCredits,
            affordable: state.resources.credits >= r.costCredits,
          })),
          chosen: state.chosenResponse,
        }
      : null,
    crew: state.crew.map((c) => ({
      id: c.id,
      role: c.role,
      morale: c.morale,
      slot: c.slot,
      label: t('station.crew.label', { role: crewName(state, c.id), morale: c.morale }),
    })),
    hint: state.phase === 'plan' && state.shift === 1 && state.crew.every((c) => c.slot === null) ? t('station.hint.assign') : null,
    canEndPlan: state.phase === 'plan',
  };
}

/** Dry-runs `order` (applyOrder works on a clone); the rejection text is mapped to its localised reason. */
function action(state: StationState, content: StationContent, order: Order, label: string): SlotAction {
  const r = applyOrder(state, order, content);
  if (r.ok) return { order, label, enabled: true, reason: null };
  const key = (r.error !== undefined ? STATION_REJECT_KEYS[r.error] : undefined) ?? 'station.reject.invalid';
  return { order, label, enabled: false, reason: t(key) };
}

const withCost = (label: string, credits: number): string => `${label} (${t('station.order.cost', { cost: credits })})`;

/** Orders that do not depend on a slot: hull, recruit and the pending event's responses. */
export function globalActions(state: StationState, content: StationContent): SlotAction[] {
  const out: SlotAction[] = [];
  if (state.tier < 3) {
    const label = `${t('station.order.hull')} (${t('station.order.hullCost', { ...content.hullCost[state.tier - 1]! })})`;
    out.push(action(state, content, { type: 'hull' }, label));
  }
  for (const role of CREW_ROLES) {
    out.push(action(state, content, { type: 'recruit', role }, withCost(`${t('station.order.recruit')} ${roleName(role)}`, RECRUIT_COST)));
  }
  const ev = state.pendingResponse !== null ? content.events[state.pendingResponse] : undefined;
  if (ev && state.chosenResponse === null) {
    for (const r of ev.responses) {
      // Doing nothing is the default and costs nothing: choosing `ignore` would only spend an order.
      if (r.id === 'ignore') continue;
      const label = `${t('station.order.respond')}: ${responseName(ev.id, r.id)}`;
      out.push(action(state, content, { type: 'respond', responseId: r.id }, r.costCredits > 0 ? withCost(label, r.costCredits) : label));
    }
  }
  return out;
}

/** Every order worth offering for `slot`, then the global ones; enabled and reason come from a dry run of applyOrder. */
export function slotActions(state: StationState, content: StationContent, slot: number): SlotAction[] {
  const out: SlotAction[] = [];
  if (slotUnlocked(state, slot, content)) {
    const m = state.slots[slot];
    if (!m) {
      for (const id of Object.keys(content.modules) as ModuleId[]) {
        const def = content.modules[id];
        if (def.minTier > state.tier) continue;
        if (def.unlock !== undefined && !state.unlocks.includes(def.unlock)) continue;
        out.push(action(state, content, { type: 'build', slot, moduleId: id }, withCost(`${t('station.order.build')} ${moduleName(id)}`, def.buildCost)));
      }
    } else {
      const def = content.modules[m.moduleId];
      if (m.level < 3) out.push(action(state, content, { type: 'upgrade', slot }, withCost(t('station.order.upgrade'), def.upgradeCost[m.level - 1]!)));
      if (m.health < 100) out.push(action(state, content, { type: 'repair', slot }, t('station.order.repair')));
      for (const c of state.crew) {
        if (c.slot === null) {
          out.push(action(state, content, { type: 'assign', crewId: c.id, slot }, `${t('station.order.assign')} ${crewName(state, c.id)}`));
        } else if (c.slot !== slot) {
          // S1 accepts moving a crew member straight from another slot, so offer it.
          out.push(action(state, content, { type: 'assign', crewId: c.id, slot }, `${t('station.order.assign')} ${crewName(state, c.id)}`));
        } else {
          out.push(action(state, content, { type: 'assign', crewId: c.id, slot: null }, `${t('station.order.unassign')} ${crewName(state, c.id)}`));
        }
      }
      for (const mode of def.modes ?? []) {
        if (mode === m.mode) continue;
        out.push(action(state, content, { type: 'mode', slot, mode }, `${t('station.order.mode')}: ${modeName(mode)}`));
      }
    }
  }
  out.push(...globalActions(state, content));
  return out;
}

/** The shift report as plain data, read from `state.report` (empty when there is none). The roll is never shown. */
export function buildShiftModel(state: StationState, content: StationContent): ShiftModel {
  const report = state.report;
  const ended = state.phase === 'ended';
  if (!report) return { shift: state.shift, ticks: [], offlineLine: null, event: null, deltas: [], lostCrew: [], lostLine: null, next: null, ended };
  const ticks = report.ticks.map((tk) => {
    // Name and number only: six of these have to fit a phone, and the units are the ones the plan already shows.
    const lines = [RESOURCE_ORDER.map((id) => `${resourceName(id)} ${tk.resources[id]}`).join(', ')];
    if (tk.offline.length > 0) lines.push(t('station.report.offlineCount', { n: tk.offline.length }));
    return { n: tk.tick, lines };
  });
  const dark = [...new Set(report.ticks.flatMap((tk) => tk.offline))];
  const ev = report.eventId !== null ? content.events[report.eventId] : undefined;
  // A shift with no chosen response means the player let the event run its course (every event has an 'ignore').
  const chosen = report.responseId ?? 'ignore';
  const f = state.phase === 'report' ? forecast(state, content) : null;
  return {
    shift: report.shift,
    ticks,
    offlineLine: dark.length > 0 ? t('station.report.offline', { names: dark.map(moduleName).join(', ') }) : null,
    event: ev
      ? { text: eventName(ev.id), outcome: t('station.report.event', { event: eventName(ev.id), response: responseName(ev.id, chosen) }) }
      : null,
    deltas: RESOURCE_ORDER.filter((id) => report.delta[id] !== 0).map((id) => {
      const d = report.delta[id];
      return { id, delta: d, label: t('station.report.delta', { resource: resourceName(id), amount: d > 0 ? `+${d}` : `${d}` }) };
    }),
    lostCrew: [...report.lostCrew],
    lostLine: lostLine(report.lostCrew.length),
    next: f ? { text: forecastText(f.category, f.severity) } : null,
    ended,
  };
}

/**
 * The end screen: the score formula term by term (the terms add up to `stationScore`, same numbers).
 * Throws when the run has no result yet: the end screen only exists for a finished run.
 */
export function buildStationEndModel(state: StationState, content: StationContent): StationEndModel {
  if (state.result === null) throw new Error('buildStationEndModel: the run has not ended');
  const won = state.result === 'won';
  const survived = state.result === 'lost' ? state.shift - 1 : state.shift;
  const crew = state.crew.length;
  const credits = state.resources.credits;
  let cause = t('station.end.cause.won');
  if (!won) {
    if (crew === 0) cause = t('station.end.cause.crew');
    else if (state.noAirShifts >= MAX_NO_AIR_SHIFTS) cause = t('station.end.cause.air');
    else cause = t('station.end.cause.tier');
  }
  const term = (key: StationStringKey, n: number, points: number): { label: string; value: string } => ({
    label: t(key, { n, points }),
    value: String(points),
  });
  return {
    result: won ? 'won' : 'lost',
    title: t(won ? 'station.end.won' : 'station.end.lost'),
    cause,
    score: stationScore(state, content),
    lines: [
      term('station.score.shifts', survived, survived * 100),
      term('station.score.crew', crew, crew * 50),
      term('station.score.tier', state.tier, state.tier * 200),
      term('station.score.credits', credits, Math.floor(credits / 10)),
    ],
  };
}
