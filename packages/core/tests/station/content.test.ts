import { describe, expect, it } from 'vitest';
import { STATION_CONTENT } from '../../src/station/content';
import type { ModuleId, StationContent } from '../../src/station/types';
import { validateStationContent } from '../../src/station/validate';

const C = STATION_CONTENT;
const copy = (): StationContent => JSON.parse(JSON.stringify(C)) as StationContent;

describe('station content', () => {
  it('is valid', () => {
    expect(validateStationContent(C)).toEqual([]);
  });

  it('has 10 modules with 3-level arrays', () => {
    expect(Object.keys(C.modules).length).toBe(10);
    for (const m of Object.values(C.modules)) {
      expect(m.powerUse.length, m.id).toBe(3);
      expect(m.output.length, m.id).toBe(3);
      expect(m.upgradeCost.length, m.id).toBe(3);
    }
  });

  it('fixes tiers and scenario lengths', () => {
    expect(C.tierSlots).toEqual([8, 14, 20]);
    expect(C.tierCrew).toEqual([6, 7, 8]);
    expect(C.scenarios.daily.shifts).toBe(12);
    expect(C.scenarios.campaign.shifts).toBe(30);
  });

  it('has 8+ events over all five categories, each with 2-3 responses', () => {
    const events = Object.values(C.events);
    expect(events.length).toBeGreaterThanOrEqual(8);
    expect(new Set(events.map((e) => e.category))).toEqual(new Set(['hazard', 'trade', 'crew', 'fault', 'distress']));
    for (const e of events) {
      expect(e.responses.length, e.id).toBeGreaterThanOrEqual(2);
      expect(e.responses.length, e.id).toBeLessThanOrEqual(3);
    }
  });

  it('gates lab, shield and at least one event behind unlocks', () => {
    expect(C.modules.lab.unlock).toBe('mod-lab');
    expect(C.modules.shield.unlock).toBe('mod-shield');
    expect(Object.values(C.events).some((e) => e.unlock !== undefined)).toBe(true);
  });

  it('daily deck is a fixed list of 12 existing, Tier 1, unlock-free events', () => {
    const deck = C.scenarios.daily.deck;
    expect(deck).not.toBeNull();
    expect(deck!.length).toBe(12);
    for (const id of deck!) {
      const e = C.events[id];
      expect(e, id).toBeDefined();
      expect(e!.minTier, id).toBe(1);
      expect(e!.unlock, id).toBeUndefined();
    }
  });

  it('start state is legal and unlock-free', () => {
    for (const s of [C.scenarios.campaign, C.scenarios.daily]) {
      expect(s.startModules.length).toBe(5);
      expect(s.startCrew.length).toBe(3);
      for (const m of s.startModules) expect(C.modules[m.moduleId].unlock).toBeUndefined();
    }
  });

  describe('validator rejects', () => {
    it('an unknown module id in startModules', () => {
      const c = copy();
      c.scenarios.daily.startModules[0]!.moduleId = 'nope' as ModuleId;
      expect(validateStationContent(c).join('\n')).toContain('unknown module id nope');
    });
    it('a start slot >= 8', () => {
      const c = copy();
      c.scenarios.campaign.startModules[0]!.slot = 8;
      expect(validateStationContent(c).join('\n')).toContain('slot');
    });
    it('a duplicate start slot', () => {
      const c = copy();
      c.scenarios.campaign.startModules[1]!.slot = c.scenarios.campaign.startModules[0]!.slot;
      expect(validateStationContent(c).join('\n')).toContain('duplicate start slot');
    });
    it('a negative resource', () => {
      const c = copy();
      c.scenarios.daily.startResources.air = -1;
      expect(validateStationContent(c).join('\n')).toContain('start resource air');
    });
    it('an unlock-gated event in the daily deck', () => {
      const c = copy();
      c.scenarios.daily.deck![0] = 'derelictShip';
      expect(validateStationContent(c).join('\n')).toContain('unlock-gated');
    });
    it('an unlock-gated start module', () => {
      const c = copy();
      c.scenarios.campaign.startModules[0]!.moduleId = 'lab';
      expect(validateStationContent(c).join('\n')).toContain('lab');
    });
    it('a missing or short response list', () => {
      const c = copy();
      c.events.solarFlare!.responses = [{ id: 'ignore', costCredits: 0 }];
      expect(validateStationContent(c).join('\n')).toContain('needs 2 or 3 responses');
    });
    it('a hull cost that is not two payable { credits, supplies } pairs, tier 3 dearer in both', () => {
      const ok = { credits: 60, supplies: 150 };
      const dear = { credits: 120, supplies: 300 };
      const bad: unknown[] = [
        [ok, { credits: 60, supplies: 300 }],
        [ok, { credits: 120, supplies: 150 }],
        [{ credits: 0, supplies: 150 }, dear],
        [{ credits: 60, supplies: 1.5 }, dear],
        [ok, { credits: 120, supplies: 1000 }],
        [ok, { credits: 1000, supplies: 300 }],
        [120, 240],
        [ok],
      ];
      for (const hull of bad) {
        const c = copy();
        c.hullCost = hull as StationContent['hullCost'];
        expect(validateStationContent(c).join(' '), JSON.stringify(hull)).toContain('hullCost');
      }
    });
    it('garbage without throwing', () => {
      for (const g of [null, 5, 'x', [], {}]) {
        expect(validateStationContent(g as unknown as StationContent).length).toBeGreaterThan(0);
      }
    });
  });
});
