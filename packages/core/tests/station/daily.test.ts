import { describe, expect, it } from 'vitest';
import { dailySeed, parseShareCode, seedDate, shareCode, utcDate } from '../../src/station/daily';

describe('utcDate', () => {
  it('changes at midnight UTC, not local time', () => {
    expect(utcDate(Date.UTC(2026, 11, 9, 23, 59, 59, 999))).toBe('2026-12-09');
    expect(utcDate(Date.UTC(2026, 11, 10))).toBe('2026-12-10');
  });

  it('agrees with the platform calendar for every day of thirty years, leap days included', () => {
    for (let day = 0; day < 365 * 30; day++) {
      const ms = Date.UTC(2020, 0, 1) + day * 86_400_000;
      expect(utcDate(ms)).toBe(new Date(ms).toISOString().slice(0, 10));
    }
  });
});

describe('seeds and codes', () => {
  it('round-trips a date through the seed and the code', () => {
    expect(dailySeed('2026-12-10')).toBe('daily-2026-12-10');
    expect(seedDate('daily-2026-12-10')).toBe('2026-12-10');
    expect(seedDate('abc')).toBeNull();
    expect(seedDate('daily-2026-02-30')).toBeNull();
    expect(shareCode('2026-12-10')).toBe('KF-S1-20261210');
    expect(parseShareCode(shareCode('2026-12-10'), '2026-12-10')).toEqual({ ok: true, date: '2026-12-10' });
  });

  it('ignores case and outer spaces', () => {
    expect(parseShareCode('  kf-s1-20261205 \n', '2026-12-10')).toEqual({ ok: true, date: '2026-12-05' });
  });

  it('names why a code is refused', () => {
    const cases = [
      ['', 'format'],
      ['hello', 'format'],
      ['Code: KF-S1-20261210', 'format'],
      ['KF-S1-2026121', 'format'],
      ['KF-S1-20260230', 'date'],
      ['KF-S1-20261301', 'date'],
      ['KF-S1-20261130', 'early'],
      ['KF-S1-20261211', 'future'],
      ['KF-S2-20261210', 'version'],
    ] as const;
    for (const [text, error] of cases) expect(parseShareCode(text, '2026-12-10'), text).toEqual({ ok: false, error });
  });
});
