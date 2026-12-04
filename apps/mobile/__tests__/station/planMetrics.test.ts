// Jest cannot measure a layout, so the fit of the console station plan is proven by arithmetic on the bounded
// sizes its views use (planMetrics) and on a conservative estimate of the real strings (textFit, wrapLines): for
// every (window, text scale) the contract calls a console for `station`, plus a 320 dp wide phone and the
// budget-edge windows (640x360 and 360x640 at 100% and 130% text), in English and Spanish and for every worst-case
// save of core's fixtures, the primary region holds the bars, the forecast and the 5x4 grid at its least size,
// every cell is a 48 dp target whose name fits two lines at the least font scale, the rail's pinned part leaves the
// order list at least 96 dp, and the forecast keeps to two lines in the portrait info band.
import { describe, expect, it } from '@jest/globals';
import { effectiveTextScale, layoutSpec } from '@kinfall/core/layout/spec';
import { softBreaks } from '@kinfall/core/models/softBreaks';
import { buildStationModel, type StationModel } from '@kinfall/core/models/station';
import { setLang, t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { FIXTURES, fixtureState } from '@kinfall/core/station/fixtures';
import type { ModuleId, ResourceId } from '@kinfall/core/station/types';

// Importing the session registers the station strings.
import '../../src/station/session';
import * as plan from '../../src/screens/station/planMetrics';
import { consoleRows, type ConsoleRow } from '../../test-utils/consoleRows';

const EDGES: ConsoleRow[] = [
  ['320x640 at 100%', 320, 640, 1],
  ['320x640 at 130%', 320, 640, 1.3],
  ['640x360 at 100%', 640, 360, 1],
  ['640x360 at 130%', 640, 360, 1.3],
  ['360x640 at 100%', 360, 640, 1],
  ['360x640 at 130%', 360, 640, 1.3],
];
const ROWS: ConsoleRow[] = [...consoleRows('station'), ...EDGES].filter((row, i, all) => all.findIndex((r) => r[0] === row[0]) === i);
const langs = ['en', 'es'] as const;
const STATES = FIXTURES.map((f) => [f, fixtureState(f)] as const);
const RESOURCES: readonly ResourceId[] = ['power', 'air', 'supplies', 'credits'];

function specOf(w: number, h: number, fs: number) {
  const scale = effectiveTextScale(fs, 1);
  return { scale, spec: layoutSpec({ width: w, height: h, textScale: scale }, 'station') };
}
/** `need <= have`, printing both numbers and what was measured when it fails. */
const fits = (what: string, need: number, have: number) => expect([what, need, need <= have]).toEqual([what, need, true]);

function models(): Array<[string, StationModel]> {
  return STATES.map(([f, s]) => [f, buildStationModel(s, STATION_CONTENT)]);
}

/** Bar values no fixture holds but play can reach: the cap with the largest swing, and a low value after one. */
function worstBars(): Array<{ id: ResourceId; value: number; delta: number | null }> {
  return RESOURCES.flatMap((id) => [
    { id, value: 999, delta: -999 },
    { id, value: plan.LOW, delta: -989 },
  ]);
}

describe('the budget-edge windows', () => {
  it.each(EDGES)('%s is a console for the station', (_l, w, h, fs) => {
    expect(specOf(w, h, fs).spec.mode).toBe('console');
  });
});

describe.each(langs)('station plan in %s', (lang) => {
  it.each(ROWS)('%s: the bars, the forecast and the grid fit the primary region', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    expect(spec.mode).toBe('console');
    const landscape = spec.orientation === 'landscape';
    fits('primary', plan.primaryNeed(landscape, scale), spec.regions.primary.height);
    // Every bar's visible lines fit its width at the least font scale.
    const width = plan.barWidth(spec.regions.primary.width, landscape);
    const bars = [...models().flatMap(([, m]) => m.resources), ...worstBars()];
    for (const r of bars) {
      for (const line of plan.barText(r, landscape)) fits(`bar "${line}"`, plan.oneLineWidth(line, plan.BAR_SIZE, scale, plan.BAR_MIN_SCALE), width);
    }
  });

  it.each(ROWS)('%s: every cell is a 48 dp target and every module name fits two lines at the least font scale', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    const width = plan.cellWidth(spec.regions.primary.width);
    fits('48 <= cell width', plan.TOUCH_MIN, width);
    fits('48 <= cell height', plan.TOUCH_MIN, plan.cellMinHeight(scale));
    // Two lines of the name at the least scale fit the cell's least height inside its frame.
    fits('two name lines', plan.CELL_FRAME_Y + plan.NAME_LINES * plan.nameLineHeight(scale, plan.NAME_MIN_SCALE), plan.cellMinHeight(scale));
    const names = [
      ...(Object.keys(STATION_CONTENT.modules) as ModuleId[]).map((id) => t(`station.module.${id}.name` as StationStringKey)),
      t('station.grid.empty'),
      t('station.grid.locked'),
    ];
    for (const name of names) {
      const lines = plan.nameLines(softBreaks(name), plan.cellInnerWidth(spec.regions.primary.width), scale);
      fits(`lines of "${name}"`, lines, plan.NAME_LINES);
    }
  });

  it.each(ROWS)('%s: the rail pins orders left, the message and End shift, and leaves the list 96 dp', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    const landscape = spec.orientation === 'landscape';
    fits('rail pinned', plan.railPinned(scale), spec.regions.actions.height - plan.RAIL_LIST_MIN);
    const inner = plan.railInnerWidth(landscape ? spec.regions.actions.width : spec.regions.content.width);
    for (const [f, m] of models()) {
      fits(`orders left of ${f}`, plan.oneLineWidth(t('station.orders', { n: m.orders }), plan.ORDERS_SIZE, scale, plan.ORDERS_MIN_SCALE), inner);
    }
    fits('End shift', plan.oneLineWidth(t('station.order.endPlan'), plan.END_SIZE, scale, plan.END_MIN_SCALE) + plan.END_FRAME_X, inner);
  });

  it.each(ROWS)('%s: the forecast keeps to two lines in the portrait info band, one line in landscape', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    const landscape = spec.orientation === 'landscape';
    // Every fixture's forecast, and the longest of every category at the worst severity.
    const texts = [
      ...models().flatMap(([, m]) => (m.forecast ? [m.forecast.text] : [])),
      ...['hazard', 'trade', 'crew', 'fault', 'distress'].map((c) => t('station.forecast', { category: t(`station.category.${c}` as StationStringKey), n: 3 })),
    ];
    expect(texts.length).toBeGreaterThan(5);
    for (const text of texts) {
      if (landscape) {
        fits(`forecast "${text}"`, plan.oneLineWidth(text, plan.FORECAST_SIZE, scale, plan.FORECAST_MIN_SCALE), spec.regions.primary.width - 2 * plan.MAIN_PAD);
      } else {
        const info = spec.regions.info!;
        fits(`lines of "${text}"`, plan.forecastLines(text, info.width, scale), plan.INFO_LINES);
        fits('info band', plan.infoNeed(scale), info.height);
      }
    }
  });
});

describe('wrapLines', () => {
  it('breaks at spaces and at soft hyphens (adding a hyphen), never inside a piece', () => {
    // 10 dp per character at size 10 / 0.6 em and scale 1.
    const w = (chars: number) => chars * 6;
    expect(plan.wrapLines('Bodega de carga', w(8), 10, 1)).toBe(2);
    expect(plan.wrapLines('Bodega de carga', w(7), 10, 1)).toBe(3);
    expect(plan.wrapLines(softBreaks('Invernadero'), w(8), 10, 1)).toBe(2);
    expect(plan.wrapLines(softBreaks('Invernadero'), w(11), 10, 1)).toBe(1);
    expect(plan.wrapLines('Invernadero', w(8), 10, 1)).toBe(Infinity);
    expect(plan.wrapLines('', w(8), 10, 1)).toBe(1);
  });
});
