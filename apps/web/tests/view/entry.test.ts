import { describe, expect, it } from 'vitest';
import { entryFromSearch } from '../../src/view/entry';

describe('entryFromSearch', () => {
  it.each(['?game=kinfall', '?seed=ABC', '?mode=battle'])('%s opens Kinfall', (s) => {
    expect(entryFromSearch(s)).toBe('kinfall');
  });
  it.each(['', '?game=simulator', '?game=survival', '?game=nope'])('%s opens the hub', (s) => {
    expect(entryFromSearch(s)).toBe('hub');
  });
});
