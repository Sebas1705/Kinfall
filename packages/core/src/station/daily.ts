// The daily challenge's identity: which day it is, the seed that day plays and the code that names it. Pure: the
// apps read the clock and pass the time in.

/** Version of the station rules and numbers; raise it whenever a change makes the same day play differently. */
export const STATION_RULES = 1;
/** The first day a code is accepted for. */
export const FIRST_DAILY = '2026-12-01';

export type CodeError = 'format' | 'date' | 'early' | 'future' | 'version';

const SEED_PREFIX = 'daily-';
const CODE = /^KF-S(\d{1,4})-(\d{4})(\d{2})(\d{2})$/;

const two = (n: number): string => (n < 10 ? `0${n}` : `${n}`);

/**
 * The UTC date of `epochMs` (not before 1970) as `YYYY-MM-DD`. Calendar arithmetic on integers, so the core needs no
 * clock type: days are counted from 1 March of year 0, which puts the leap day at the end of a year.
 */
export function utcDate(epochMs: number): string {
  const days = Math.floor(epochMs / 86_400_000) + 719_468;
  const era = Math.floor(days / 146_097);
  const dayOfEra = days - era * 146_097;
  const yearOfEra = Math.floor(
    (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365,
  );
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const march = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * march + 2) / 5) + 1;
  const month = march < 10 ? march + 3 : march - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${year}-${two(month)}-${two(day)}`;
}

/** A `YYYY-MM-DD` that names a day of the calendar. */
function isDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const length = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return length !== undefined && day >= 1 && day <= length;
}

export function dailySeed(date: string): string {
  return `${SEED_PREFIX}${date}`;
}

/** The day a daily seed was made for, or null for any other seed. */
export function seedDate(seed: string): string | null {
  const date = seed.startsWith(SEED_PREFIX) ? seed.slice(SEED_PREFIX.length) : '';
  return isDate(date) ? date : null;
}

export function shareCode(date: string): string {
  return `KF-S${STATION_RULES}-${date.replaceAll('-', '')}`;
}

/** Reads a typed or pasted code; `today` is the current UTC date. Dates compare as text. */
export function parseShareCode(text: string, today: string): { ok: true; date: string } | { ok: false; error: CodeError } {
  const m = CODE.exec(text.trim().toUpperCase());
  if (!m) return { ok: false, error: 'format' };
  if (Number(m[1]) !== STATION_RULES) return { ok: false, error: 'version' };
  const date = `${m[2]}-${m[3]}-${m[4]}`;
  if (!isDate(date)) return { ok: false, error: 'date' };
  if (date < FIRST_DAILY) return { ok: false, error: 'early' };
  if (date > today) return { ok: false, error: 'future' };
  return { ok: true, date };
}
