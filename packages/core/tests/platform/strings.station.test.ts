import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STATION_CONTENT } from '../../src/station/content';
import { CREW_ROLES } from '../../src/station/orders';
import { configureI18n, t } from '../../src/platform/i18n';
import * as i18n from '../../src/platform/i18n';
import { registerStrings } from '../../src/platform/registerStrings';
import { STRINGS } from '../../src/platform/strings';
import { STATION_REJECT_KEYS, stationEn, stationEs } from '../../src/platform/strings.station';
import type { StationStringKey } from '../../src/platform/strings.station';

const keys = Object.keys(stationEn) as StationStringKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('station strings', () => {
  it('has the same keys in both languages and no empty value', () => {
    expect(Object.keys(stationEs).sort()).toEqual([...keys].sort());
    for (const k of keys) {
      expect(stationEn[k].trim(), `en ${k}`).not.toBe('');
      expect(stationEs[k].trim(), `es ${k}`).not.toBe('');
    }
  });

  it('keeps every {param} placeholder in the translation', () => {
    for (const k of keys) expect(placeholders(stationEs[k]), k).toEqual(placeholders(stationEn[k]));
  });

  it('names every module, event and response id of the content', () => {
    const has = (k: string) => (keys as string[]).includes(k);
    for (const id of Object.keys(STATION_CONTENT.modules)) {
      expect(has(`station.module.${id}.name`), id).toBe(true);
      expect(has(`station.module.${id}.desc`), id).toBe(true);
    }
    for (const ev of Object.values(STATION_CONTENT.events)) {
      expect(has(`station.event.${ev.id}.name`), ev.id).toBe(true);
      for (const r of ev.responses) expect(has(`station.event.${ev.id}.${r.id}`), `${ev.id}.${r.id}`).toBe(true);
    }
    for (const role of CREW_ROLES) expect(has(`station.role.${role}`), role).toBe(true);
    for (const m of Object.values(STATION_CONTENT.modules)) {
      for (const mode of m.modes ?? []) expect(has(`station.mode.${mode}`), `${m.id} mode ${mode}`).toBe(true);
    }
    for (const res of ['power', 'air', 'supplies', 'credits']) {
      expect(has(`station.resource.${res}`)).toBe(true);
      expect(has(`station.unit.${res}`)).toBe(true);
    }
    for (const verb of ['build', 'upgrade', 'repair', 'assign', 'mode', 'hull', 'recruit', 'respond']) {
      expect(has(`station.order.${verb}`), verb).toBe(true);
    }
  });

  it('has a localised reason for every error applyOrder can return', () => {
    const src = readFileSync(new URL('../../src/station/orders.ts', import.meta.url), 'utf8');
    const messages = new Set([...src.matchAll(/fail\('([^']+)'\)/g)].map((m) => m[1]!));
    messages.add('invalid order');
    expect(messages.size).toBeGreaterThan(25);
    for (const m of messages) {
      const key = STATION_REJECT_KEYS[m];
      expect(key, m).toBeDefined();
      expect(keys).toContain(key);
    }
    for (const k of Object.values(STATION_REJECT_KEYS)) expect(keys).toContain(k);
  });
});

describe('module descriptions', () => {
  it('claim only what the rules do', () => {
    expect(stationEn['station.module.greenhouse.desc']).toBe('Grows supplies, or air in oxygen mode.');
    expect(stationEs['station.module.greenhouse.desc']).toBe('Cultiva suministros, o aire en modo oxígeno.');
    // The workshop has no output and no rule reads it: its text must not promise anything.
    expect(STATION_CONTENT.modules.workshop.output.every((o) => Object.keys(o).length === 0)).toBe(true);
    expect(stationEn['station.module.workshop.desc']).toBe('A crew post with no effect yet.');
    expect(stationEs['station.module.workshop.desc']).toBe('Un puesto de tripulación, aún sin efecto.');
  });

  it('has no unused crew-lost list line', () => {
    expect(keys).not.toContain('station.report.crewLost');
  });
});

describe('registerStrings', () => {
  it('lives outside i18n.ts, so its body stays out of the initial bundle', () => {
    expect(Object.keys(i18n)).not.toContain('registerStrings');
  });

  beforeEach(() => {
    configureI18n({});
  });

  it('makes station keys resolve in the active language', () => {
    registerStrings(stationEn, stationEs);
    expect(t('station.role.medic')).toBe('Medic');
    const i18n = configureI18n({ detect: () => 'es' });
    expect(i18n.t('station.role.medic')).toBe('Médico');
    expect(t('station.shift', { n: 3, total: 30 })).toBe('Turno 3 de 30');
  });

  it('is idempotent and leaves existing keys alone', () => {
    registerStrings(stationEn, stationEs);
    const before = { en: Object.keys(STRINGS.en).length, es: Object.keys(STRINGS.es).length };
    registerStrings(stationEn, stationEs);
    expect({ en: Object.keys(STRINGS.en).length, es: Object.keys(STRINGS.es).length }).toEqual(before);
    expect(t('app.title')).toBe('Kinfall');
  });

  it('throws when a key already exists with a different text', () => {
    registerStrings(stationEn, stationEs);
    expect(() => registerStrings({ 'station.role.medic': 'Doctor' }, {})).toThrow(/station.role.medic/);
    expect(() => registerStrings({ 'app.title': 'Other' }, {})).toThrow(/app.title/);
    expect(t('station.role.medic')).toBe('Medic');
  });

  it('falls back to the key before the station strings are registered', async () => {
    vi.resetModules();
    const fresh = await import('../../src/platform/i18n');
    expect(fresh.t('station.role.medic')).toBe('station.role.medic');
    expect(fresh.t('station.shift', { n: 1 })).toBe('station.shift');
  });
});

describe('initial bundle isolation', () => {
  it('is not imported by strings.ts or i18n.ts at runtime', () => {
    for (const f of ['strings.ts', 'i18n.ts', 'registerStrings.ts']) {
      const src = readFileSync(new URL(`../../src/platform/${f}`, import.meta.url), 'utf8');
      const imports = src.split('\n').filter((l) => /strings\.station/.test(l));
      for (const l of imports) expect(l, f).toMatch(/^import type /);
    }
  });
});
