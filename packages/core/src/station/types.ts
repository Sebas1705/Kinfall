/** Station simulator content types (phase S1). Plain data, no behaviour. */

export type ResourceId = 'power' | 'air' | 'supplies' | 'credits';
export type Resources = Record<ResourceId, number>;

export type ModuleId =
  | 'reactor'
  | 'solar'
  | 'lifeSupport'
  | 'greenhouse'
  | 'cargo'
  | 'workshop'
  | 'habitat'
  | 'lab'
  | 'docking'
  | 'shield';

export type CrewRole = 'engineer' | 'botanist' | 'medic' | 'pilot';

export type Tier = 1 | 2 | 3;

export type EventCategory = 'hazard' | 'trade' | 'crew' | 'fault' | 'distress';

export interface ModuleDef {
  id: ModuleId;
  /** Indexed by level - 1 (length 3). Negative means the module produces power. */
  powerUse: number[];
  /** Per tick at full crew, indexed by level - 1 (length 3). */
  output: Partial<Resources>[];
  crewNeeded: number;
  modes?: string[];
  /** Lower loses power last. */
  priority: number;
  buildCost: number;
  /** Cost to upgrade from level (index + 1); the last entry is unused (max level). Length 3. */
  upgradeCost: number[];
  minTier: Tier;
  /** Campaign unlock id; the module exists only for campaigns that own it, never in the daily scenario. */
  unlock?: string;
}

export interface EventDef {
  id: string;
  category: EventCategory;
  severity: 1 | 2 | 3;
  /** Two or three responses; the outcome function lives with the resolver, keyed by event and response id. */
  responses: { id: string; costCredits: number }[];
  minTier: Tier;
  /** Campaign unlock id; the event is drawn only by campaigns that own it, never in the daily scenario. */
  unlock?: string;
}

export interface ScenarioDef {
  id: string;
  shifts: number;
  startResources: Resources;
  startModules: { slot: number; moduleId: ModuleId; level: number }[];
  startCrew: { role: CrewRole }[];
  /** Fixed event order, or null for a seeded shuffle. */
  deck: string[] | null;
}

/** What one hull expansion costs; both are paid together. */
export interface HullCost {
  credits: number;
  supplies: number;
}

export interface StationContent {
  modules: Record<ModuleId, ModuleDef>;
  events: Record<string, EventDef>;
  scenarios: { campaign: ScenarioDef; daily: ScenarioDef };
  tierSlots: [8, 14, 20];
  tierCrew: [6, 7, 8];
  /** The price of Tier 2 and of Tier 3. */
  hullCost: [HullCost, HullCost];
}
