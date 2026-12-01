import { describe, expect, it } from 'vitest';
import { entryFromSearch } from '../../src/view/entry';

describe('entryFromSearch', () => {
  it.each(['?game=kinfall', '?seed=ABC', '?mode=battle'])('%s opens Kinfall', (s) => {
    expect(entryFromSearch(s)).toBe('kinfall');
  });
  it('?game=simulator opens the station', () => {
    expect(entryFromSearch('?game=simulator')).toBe('station');
  });
  it.each(['', '?game=survival', '?game=nope'])('%s opens the hub', (s) => {
    expect(entryFromSearch(s)).toBe('hub');
  });
});
