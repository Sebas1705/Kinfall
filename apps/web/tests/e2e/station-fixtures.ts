// Worst-case station states for the fit proofs, built from the real core (createStation, applyOrder,
// serializeStation) and accepted by deserializeStation, then seeded into storage as a save. A fresh first shift
// is the easiest plan to fit, so the proofs also load a built-up tier 1, a full tier 3 station with the longest
// module names, a total blackout and a shift that loses crew.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { deserializeStation, serializeStation } from '../../../../packages/core/src/station/codec';
import { STATION_CONTENT } from '../../../../packages/core/src/station/content';
import { applyOrder } from '../../../../packages/core/src/station/orders';
import { createStation, eventForShift } from '../../../../packages/core/src/station/state';
import type { CrewMember, ModuleInst, StationState } from '../../../../packages/core/src/station/state';
import type { ModuleId } from '../../../../packages/core/src/station/types';
import { STATION_SAVE_KEY } from './station-helpers';

export const FIXTURES = ['fresh', 't1one', 't1full', 'late', 'blackout', 'crewlost'] as const;
export type Fixture = (typeof FIXTURES)[number];

const UNLOCKS = ['mod-lab', 'mod-shield'];
const LATE_SHIFT = 10;

/** The first campaign (of a fixed seed series) whose shift `shift` announces an event with three responses at `tier`. */
function campaign(shift: number, tier: 1 | 3): StationState {
  for (let i = 1; i <= 500; i++) {
    const s = createStation(`fit-${i}`, 'campaign', STATION_CONTENT, UNLOCKS);
    const id = eventForShift(s.deck, shift, tier, STATION_CONTENT);
    if (id !== null && STATION_CONTENT.events[id]!.responses.length === 3) {
      s.shift = shift;
      s.pendingResponse = id;
      return s;
    }
  }
  throw new Error('no seed with a three-response event');
}

function build(state: StationState, slot: number, moduleId: ModuleId): StationState {
  const r = applyOrder(state, { type: 'build', slot, moduleId }, STATION_CONTENT);
  if (!r.ok) throw new Error(`build ${moduleId} in ${slot}: ${r.error}`);
  return r.state;
}

function tierOne(modules: ModuleId[]): StationState {
  let s = campaign(1, 1);
  s.resources.credits = 999;
  modules.forEach((m, i) => (s = build(s, 5 + i, m)));
  return s;
}

/** All 20 slots filled at tier 3, longest names repeated, some damaged and some offline, every number three digits. */
function lateGame(): StationState {
  const s = campaign(LATE_SHIFT, 3);
  const modules: ModuleId[] = [
    'reactor', 'solar', 'lifeSupport', 'greenhouse', 'habitat',
    'cargo', 'lifeSupport', 'cargo', 'greenhouse', 'solar',
    'lab', 'shield', 'docking', 'workshop', 'cargo',
    'lifeSupport', 'lab', 'cargo', 'shield', 'cargo',
  ];
  s.tier = 3;
  s.slots = modules.map((moduleId, i): ModuleInst => ({
    moduleId,
    level: 3,
    health: i >= 15 ? 0 : i >= 10 ? 45 : 100,
    mode: STATION_CONTENT.modules[moduleId].modes?.[0] ?? null,
  }));
  const roles = ['engineer', 'botanist', 'medic', 'pilot'] as const;
  s.crew = Array.from({ length: 8 }, (_, i): CrewMember => ({ id: `c${i + 1}`, role: roles[i % 4]!, morale: 70, slot: i < 5 ? [0, 2, 3, 10, 12][i]! : null }));
  s.nextCrewId = 9;
  s.resources = { power: 999, air: 999, supplies: 999, credits: 999 };
  return s;
}

/** The reactor and every solar array dead and no stored power: every powered module is offline in all six ticks. */
function blackout(): StationState {
  const s = lateGame();
  for (const m of s.slots) if (m && (m.moduleId === 'reactor' || m.moduleId === 'solar')) m.health = 0;
  s.resources.power = 0;
  return s;
}

/** A blackout with no air and a crew at breaking point: all but one leave during the shift. */
function crewLost(): StationState {
  const s = blackout();
  s.resources.air = 0;
  s.resources.supplies = 0;
  s.crew.forEach((c, i) => (c.morale = i === 0 ? 100 : 5));
  return s;
}

const MAKERS: Record<Fixture, () => StationState> = {
  fresh: () => campaign(1, 1),
  t1one: () => tierOne(['greenhouse']),
  t1full: () => tierOne(['greenhouse', 'cargo', 'lifeSupport']),
  late: lateGame,
  blackout,
  crewlost: crewLost,
};

export function fixtureState(name: Fixture): StationState {
  const state = MAKERS[name]();
  const back = deserializeStation(serializeStation(state), STATION_CONTENT);
  if (!back.ok) throw new Error(`fixture ${name} is not a valid save: ${back.error}`);
  return back.state;
}

/** Opens the station on the saved fixture (the plan of its shift). */
export async function openStationFixture(page: Page, name: Fixture): Promise<void> {
  await page.goto('/');
  await page.evaluate(([key, text]) => localStorage.setItem(key!, text!), [STATION_SAVE_KEY, serializeStation(fixtureState(name))]);
  await page.goto('/?game=simulator');
  await expect(page.locator('#screen-station [role="grid"]')).toBeVisible();
}
