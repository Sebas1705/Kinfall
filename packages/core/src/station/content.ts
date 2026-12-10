import type { EventCategory, EventDef, ModuleDef, ModuleId, ScenarioDef, StationContent, Tier } from './types';

const MODULES: Record<ModuleId, ModuleDef> = {
  reactor: {
    id: 'reactor',
    powerUse: [-8, -12, -16],
    output: [{}, {}, {}],
    crewNeeded: 1,
    priority: 0,
    buildCost: 40,
    upgradeCost: [30, 50, 0],
    minTier: 1,
  },
  solar: {
    id: 'solar',
    powerUse: [-3, -5, -7],
    output: [{}, {}, {}],
    crewNeeded: 0,
    priority: 1,
    buildCost: 25,
    upgradeCost: [20, 35, 0],
    minTier: 1,
  },
  lifeSupport: {
    id: 'lifeSupport',
    powerUse: [3, 4, 5],
    output: [{ air: 5 }, { air: 7 }, { air: 9 }],
    crewNeeded: 1,
    priority: 1,
    buildCost: 30,
    upgradeCost: [25, 40, 0],
    minTier: 1,
  },
  greenhouse: {
    id: 'greenhouse',
    powerUse: [2, 3, 4],
    output: [{ supplies: 5 }, { supplies: 7 }, { supplies: 9 }],
    crewNeeded: 1,
    modes: ['food', 'oxygen'],
    priority: 2,
    buildCost: 30,
    upgradeCost: [25, 40, 0],
    minTier: 1,
  },
  cargo: {
    id: 'cargo',
    powerUse: [1, 1, 2],
    output: [{ supplies: 1 }, { supplies: 2 }, { supplies: 3 }],
    crewNeeded: 0,
    priority: 5,
    buildCost: 20,
    upgradeCost: [15, 30, 0],
    minTier: 1,
  },
  workshop: {
    id: 'workshop',
    powerUse: [2, 3, 3],
    output: [{}, {}, {}],
    crewNeeded: 1,
    priority: 3,
    buildCost: 35,
    upgradeCost: [25, 40, 0],
    minTier: 1,
  },
  habitat: {
    id: 'habitat',
    powerUse: [1, 2, 2],
    output: [{}, {}, {}],
    crewNeeded: 0,
    priority: 4,
    buildCost: 25,
    upgradeCost: [20, 35, 0],
    minTier: 1,
  },
  lab: {
    id: 'lab',
    powerUse: [3, 4, 5],
    output: [{ credits: 2 }, { credits: 3 }, { credits: 4 }],
    crewNeeded: 1,
    priority: 7,
    buildCost: 50,
    upgradeCost: [35, 55, 0],
    minTier: 2,
    unlock: 'mod-lab',
  },
  docking: {
    id: 'docking',
    powerUse: [2, 2, 3],
    output: [{ credits: 1 }, { credits: 2 }, { credits: 3 }],
    crewNeeded: 1,
    priority: 6,
    buildCost: 45,
    upgradeCost: [30, 50, 0],
    minTier: 1,
  },
  shield: {
    id: 'shield',
    powerUse: [3, 4, 5],
    output: [{}, {}, {}],
    crewNeeded: 0,
    priority: 6,
    buildCost: 60,
    upgradeCost: [40, 60, 0],
    minTier: 2,
    unlock: 'mod-shield',
  },
};

function ev(
  id: string,
  category: EventCategory,
  severity: 1 | 2 | 3,
  minTier: Tier,
  responses: [string, number][],
  unlock?: string,
): EventDef {
  const def: EventDef = {
    id,
    category,
    severity,
    minTier,
    responses: responses.map(([rid, costCredits]) => ({ id: rid, costCredits })),
  };
  if (unlock !== undefined) def.unlock = unlock;
  return def;
}

const EVENT_LIST: EventDef[] = [
  ev('meteorShower', 'hazard', 2, 1, [['ignore', 0], ['reinforce', 20]]),
  ev('solarFlare', 'hazard', 1, 1, [['ignore', 0], ['shelter', 10]]),
  ev('dustCloud', 'hazard', 1, 1, [['ignore', 0], ['filter', 10]]),
  ev('supplyDrop', 'trade', 1, 1, [['ignore', 0], ['claim', 0], ['bargain', 15]]),
  ev('visitorsTrade', 'trade', 1, 1, [['ignore', 0], ['trade', 10], ['barter', 0]]),
  ev('tradeConvoy', 'trade', 2, 1, [['ignore', 0], ['trade', 25]]),
  ev('illness', 'crew', 2, 1, [['ignore', 0], ['treat', 15], ['quarantine', 0]]),
  ev('crewQuarrel', 'crew', 1, 1, [['ignore', 0], ['mediate', 0]]),
  ev('stowaway', 'crew', 2, 1, [['ignore', 0], ['welcome', 10], ['turnAway', 0]]),
  ev('reactorFault', 'fault', 2, 1, [['ignore', 0], ['repair', 20], ['reboot', 0]]),
  ev('lifeSupportGlitch', 'fault', 1, 1, [['ignore', 0], ['patch', 10]]),
  ev('distressCall', 'distress', 2, 1, [['ignore', 0], ['rescue', 30]]),
  ev('microMeteors', 'hazard', 3, 2, [['ignore', 0], ['patch', 30], ['evacuate', 15]]),
  ev('airLeak', 'fault', 3, 2, [['ignore', 0], ['seal', 25], ['isolate', 10]]),
  ev('derelictShip', 'distress', 3, 2, [['ignore', 0], ['salvage', 20], ['board', 40]], 'evt-derelict'),
];

const EVENTS: Record<string, EventDef> = {};
for (const e of EVENT_LIST) EVENTS[e.id] = e;

const startModules = (): ScenarioDef['startModules'] => [
  { slot: 0, moduleId: 'reactor', level: 1 },
  { slot: 1, moduleId: 'solar', level: 1 },
  { slot: 2, moduleId: 'lifeSupport', level: 1 },
  { slot: 3, moduleId: 'greenhouse', level: 1 },
  { slot: 4, moduleId: 'habitat', level: 1 },
];
const startResources = () => ({ power: 20, air: 30, supplies: 30, credits: 60 });
const startCrew = (): ScenarioDef['startCrew'] => [{ role: 'engineer' }, { role: 'botanist' }, { role: 'medic' }];

/** 12 distinct, Tier 1, unlock-free events. */
const DAILY_DECK = [
  'solarFlare',
  'supplyDrop',
  'illness',
  'dustCloud',
  'reactorFault',
  'visitorsTrade',
  'meteorShower',
  'crewQuarrel',
  'lifeSupportGlitch',
  'tradeConvoy',
  'stowaway',
  'distressCall',
];

export const STATION_CONTENT: StationContent = {
  modules: MODULES,
  events: EVENTS,
  scenarios: {
    campaign: {
      id: 'campaign',
      shifts: 30,
      startResources: startResources(),
      startModules: startModules(),
      startCrew: startCrew(),
      deck: null,
    },
    daily: {
      id: 'daily',
      shifts: 12,
      startResources: startResources(),
      startModules: startModules(),
      startCrew: startCrew(),
      deck: DAILY_DECK,
    },
  },
  tierSlots: [8, 14, 20],
  tierCrew: [6, 7, 8],
  hullCost: [
    { credits: 60, supplies: 150 },
    { credits: 120, supplies: 300 },
  ],
};
