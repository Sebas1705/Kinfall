import { describe, expect, it } from 'vitest';
import { validateStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { createStation, slotUnlocked } from '../../src/station/state';

const C = STATION_CONTENT;

describe('createStation', () => {
  it('builds a fresh campaign state', () => {
    const s = createStation('s1', 'campaign', C);
    expect(s.slots.length).toBe(20);
    expect(s.orders).toBe(4);
    expect(s.shift).toBe(1);
    expect(s.phase).toBe('plan');
    expect(s.tier).toBe(1);
    expect(s.deck.length).toBe(30);
    expect(s.pendingResponse).toBe(C.events[s.deck[0]!]!.minTier > 1 ? null : s.deck[0]);
    expect(s.chosenResponse).toBeNull();
    expect(s.crew.map((c) => c.id)).toEqual(['c1', 'c2', 'c3']);
    expect(s.crew.every((c) => c.morale === 70 && c.slot === null)).toBe(true);
    expect(s.nextCrewId).toBe(4);
    expect(validateStation(s, C)).toBeNull();
  });

  it('places the scenario modules in slots 0-4 and leaves the rest empty', () => {
    const s = createStation('s1', 'campaign', C);
    expect(s.slots.slice(0, 5).every((m) => m !== null && m.health === 100)).toBe(true);
    expect(s.slots.slice(5).every((m) => m === null)).toBe(true);
    expect(s.slots[3]?.mode).toBe('food');
  });

  it('is deterministic per seed and varies across seeds', () => {
    expect(createStation('s1', 'campaign', C)).toEqual(createStation('s1', 'campaign', C));
    expect(createStation('s1', 'campaign', C).deck).not.toEqual(createStation('s2', 'campaign', C).deck);
  });

  it('only draws events the unlock set allows', () => {
    expect(createStation('s1', 'campaign', C, []).deck).not.toContain('derelictShip');
    let found = false;
    for (let i = 0; i < 20 && !found; i++) {
      found = createStation(`u${i}`, 'campaign', C, ['evt-derelict']).deck.includes('derelictShip');
    }
    expect(found).toBe(true);
  });

  it('the daily deck is the same events in an order set by the seed', () => {
    const decks = Array.from({ length: 20 }, (_, i) => createStation(`daily-2026-12-${i + 1}`, 'daily', C).deck);
    for (const d of decks) expect([...d].sort()).toEqual([...C.scenarios.daily.deck!].sort());
    expect(new Set(decks.map((d) => d.join())).size).toBeGreaterThanOrEqual(15);
  });

  it('daily uses the scenario events and ignores unlocks', () => {
    const a = createStation('d', 'daily', C, ['x', 'evt-derelict']);
    const b = createStation('d', 'daily', C);
    expect([...a.deck].sort()).toEqual([...C.scenarios.daily.deck!].sort());
    expect(a.deck).toEqual(b.deck);
    expect(a.deck.length).toBe(12);
    expect(a.unlocks).toEqual([]);
    expect(a).toEqual(b);
    expect(validateStation(a, C)).toBeNull();
  });

  it('validates with any unlock set', () => {
    expect(validateStation(createStation('s', 'campaign', C, ['x']), C)).toBeNull();
    expect(validateStation(createStation('s', 'campaign', C, []), C)).toBeNull();
    expect(validateStation(createStation('s', 'campaign', C, ['mod-lab', 'evt-derelict']), C)).toBeNull();
  });

  it('drops empty unlock ids, dedupes and sorts, and every built state validates', () => {
    const s = createStation('s', 'campaign', C, ['', 'mod-lab', 'a', 'a', '']);
    expect(s.unlocks).toEqual(['a', 'mod-lab']);
    for (const unlocks of [[], [''], ['', ''], ['b', 'a', ''], ['mod-lab', 'mod-shield', 'evt-derelict']]) {
      for (const mode of ['campaign', 'daily'] as const) {
        expect(validateStation(createStation('s', mode, C, unlocks), C), `${mode} ${unlocks.join(',')}`).toBeNull();
      }
    }
  });

  it('does not alias the content', () => {
    const s = createStation('s1', 'campaign', C);
    s.resources.power = 999;
    expect(C.scenarios.campaign.startResources.power).toBe(20);
  });
});

describe('slotUnlocked', () => {
  it('follows the tier slot counts', () => {
    const s = createStation('s1', 'campaign', C);
    expect(slotUnlocked(s, 0, C)).toBe(true);
    expect(slotUnlocked(s, 7, C)).toBe(true);
    expect(slotUnlocked(s, 8, C)).toBe(false);
    expect(slotUnlocked(s, -1, C)).toBe(false);
    expect(slotUnlocked(s, 1.5, C)).toBe(false);
    expect(slotUnlocked({ ...s, tier: 2 }, 13, C)).toBe(true);
    expect(slotUnlocked({ ...s, tier: 2 }, 14, C)).toBe(false);
    expect(slotUnlocked({ ...s, tier: 3 }, 19, C)).toBe(true);
    expect(slotUnlocked({ ...s, tier: 3 }, 20, C)).toBe(false);
  });
});
