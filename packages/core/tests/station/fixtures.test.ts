import { describe, expect, it } from 'vitest';
import { deserializeStation, serializeStation } from '../../src/station/codec';
import { STATION_CONTENT } from '../../src/station/content';
import { FIXTURES, fixtureState } from '../../src/station/fixtures';

describe('station fit fixtures', () => {
  it.each(FIXTURES)('%s is a valid save', (name) => {
    expect(deserializeStation(serializeStation(fixtureState(name)), STATION_CONTENT).ok).toBe(true);
  });

  it.each(FIXTURES)('%s is built the same way every time', (name) => {
    expect(serializeStation(fixtureState(name))).toBe(serializeStation(fixtureState(name)));
  });
});
