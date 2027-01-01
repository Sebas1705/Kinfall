// Jest cannot measure a layout, so the fit of the console station plan is proven by arithmetic on the bounded
// sizes its views use (planMetrics) and on a conservative estimate of the real strings (textFit, wrapLines): for
// every (window, text scale) the contract calls a console for `station`, plus a 320 dp wide phone and the
// budget-edge windows (640x360 and 360x640 at 100% and 130% text), in English and Spanish and for every worst-case
// save of core's fixtures, the primary region holds the bars, the forecast and the 5x4 grid at its least size,
// every cell is a 48 dp target whose name fits two lines at the least font scale, the rail's pinned part leaves the
// order list at least 96 dp, and the forecast keeps to two lines in the portrait info band.
import { describe, expect, it } from '@jest/globals';
import { buttonFrame, plateFrame } from '@kinfall/core/art/scene';
import { effectiveTextScale, layoutSpec, type ScreenId } from '@kinfall/core/layout/spec';
import { softBreaks } from '@kinfall/core/models/softBreaks';
import { resultCard } from '@kinfall/core/models/stationDaily';
import { buildStationEndModel, buildStationModel, type StationModel } from '@kinfall/core/models/station';
import { setLang, t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { FIXTURES, fixtureState } from '@kinfall/core/station/fixtures';
import type { ModuleId, ResourceId } from '@kinfall/core/station/types';

// Importing the session registers the station strings.
import '../../src/station/session';
import { lineHeight } from '../../src/screens/battleMetrics';
import { SCORE_LABEL_SIZE, SCORE_VALUE_SIZE } from '../../src/screens/endMetrics';
import * as plan from '../../src/screens/station/planMetrics';
import { continueHeight } from '../../src/screens/station/shiftMetrics';
import { endedState, ENDINGS } from '../../test-support/stationFixtures';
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

describe('the trouble mark', () => {
  it("sits on the selected cell's plate body, not on its border (the emulator showed it hidden there)", () => {
    // The plate's border: the cells from its outer edge to its body, along the middle of its right side.
    const { grid } = plateFrame({ theme: 'parchment' });
    const mid = Math.floor(grid.height / 2);
    const at = (x: number) => grid.pixels[mid * grid.width + x];
    const body = at(Math.floor(grid.width / 2));
    let border = 0;
    while (at(grid.width - 1 - border) !== body) border++;
    expect(border).toBe(plan.PLATE_BORDER_CELLS);
    // The name's box ends the button's content inset (plus CELL_PAD_X) from the cell's right edge; the mark ends
    // MARK_RIGHT inside that. Every frame cell size the app uses (1.5 to 2.3 dp).
    const inset = buttonFrame('normal', { theme: 'parchment' }).content.right;
    for (const cell of [1.5, 2, plan.FRAME_CELL_MAX]) {
      fits(`plate border at a ${cell} dp cell`, border * cell, inset * cell + plan.CELL_PAD_X + plan.MARK_RIGHT);
    }
  });
});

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
    // The mark's band and two lines of the name at the least scale fit the cell's least height inside its frame.
    fits('mark band and two name lines', plan.CELL_FRAME_Y + plan.MARK_BAND + plan.NAME_LINES * plan.nameLineHeight(scale, plan.NAME_MIN_SCALE), plan.cellMinHeight(scale));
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

const END_ROWS: ConsoleRow[] = [...consoleRows('end'), ...EDGES].filter((row, i, all) => all.findIndex((r) => r[0] === row[0]) === i);

function endSpecOf(w: number, h: number, fs: number) {
  const scale = effectiveTextScale(fs, 1);
  return { scale, spec: layoutSpec({ width: w, height: h, textScale: scale }, 'end') };
}

/** Whether the end screen's HUD has to cut the heading `title`. */
function resultCut(spec: ReturnType<typeof layoutSpec>, scale: number, title: string): boolean {
  const consoleMode = spec.mode === 'console';
  return plan.resultTitleCut(spec.regions.content.width, consoleMode ? spec.regions.hud.height : undefined, scale, title, [t('station.detail.open'), t('hud.settings')]);
}

/**
 * The end rows where `other` is a console too. Only there do both rails sit where the region plan says, so only there
 * can two taps be compared by arithmetic. Elsewhere `other` is in the fallback (its footer is as tall as its content),
 * and the guards alone protect: END_ARM_MS on New run and Games, END_SHIFT_ARM_MS on End shift.
 */
const bothConsoles = (other: ScreenId): ConsoleRow[] =>
  END_ROWS.filter(([, w, h, fs]) => layoutSpec({ width: w, height: h, textScale: effectiveTextScale(fs, 1) }, other).mode === 'console');

describe('where a second tap lands when both screens are consoles', () => {
  it('leaves rows where only the end screen is a console, which no arithmetic covers', () => {
    for (const other of ['shift', 'station'] as const) {
      const labels = bothConsoles(other).map(([l]) => l);
      expect(labels).toContain('360x640 at 100%');
      expect(labels).not.toContain('360x640 at 150%');
      expect(END_ROWS.map(([l]) => l)).toContain('360x640 at 150%');
    }
  });

  it.each(bothConsoles('shift'))('%s: Continue sat where New run is, not Games', (_l, w, h, fs) => {
    const { scale } = endSpecOf(w, h, fs);
    const newRunBottom = plan.RAIL_PAD + plan.resultButtonHeight(scale);
    fits('Continue above Games', plan.RAIL_PAD + continueHeight(scale), newRunBottom);
  });

  it.each(bothConsoles('station'))('%s: New run is clear of End shift', (_l, w, h, fs) => {
    const { scale } = endSpecOf(w, h, fs);
    const endShiftTop = plan.RAIL_PAD + lineHeight(plan.ORDERS_SIZE, scale) + plan.messageBoxHeight(scale) + 2 * plan.RAIL_GAP;
    fits('New run above End shift', plan.RAIL_PAD + plan.resultButtonHeight(scale), endShiftTop);
  });
});

describe('the endings', () => {
  it('are a win and the three ways to lose, each with its own cause', () => {
    setLang('en');
    const all = ENDINGS.map((e) => buildStationEndModel(endedState(e), STATION_CONTENT));
    expect(all.map((m) => m.result)).toEqual(['won', 'lost', 'lost', 'lost']);
    expect(all.map((m) => m.cause)).toEqual(['won', 'crew', 'air', 'tier'].map((c) => t(`station.end.cause.${c}` as StationStringKey)));
  });
});

describe.each(langs)('station end screen in %s', (lang) => {
  it.each(END_ROWS)('%s: the score and the cause fit the primary region', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = endSpecOf(w, h, fs);
    expect(spec.mode).toBe('console');
    const inner = spec.regions.primary.width - 2 * plan.RESULT_PAD;
    const label = t('station.score.title');
    for (const e of ENDINGS) {
      const m = buildStationEndModel(endedState(e), STATION_CONTENT);
      // A result the HUD has to cut is written out in the primary region too, and takes its room.
      const cut = resultCut(spec, scale, m.title);
      fits(`primary of ${e}`, plan.resultNeed(scale, cut), spec.regions.primary.height);
      if (cut) fits(`lines of "${m.title}"`, plan.wrapLines(m.title, inner, plan.RESULT_TITLE_SIZE, scale), plan.RESULT_TITLE_LINES);
      fits(`lines of "${m.cause}"`, plan.wrapLines(m.cause, inner, plan.CAUSE_SIZE * plan.CAUSE_MIN_SCALE, scale), plan.CAUSE_LINES);
      // The plate's one row: the word and the number.
      fits(
        `score row of ${e}`,
        plan.oneLineWidth(label, SCORE_LABEL_SIZE, scale, plan.SCORE_MIN_SCALE) +
          plan.SCORE_GAP +
          plan.oneLineWidth(String(m.score), SCORE_VALUE_SIZE, scale, plan.SCORE_MIN_SCALE),
        inner - plan.SCORE_FRAME_X,
      );
    }
  });

  it.each(END_ROWS)('%s: the three buttons fit the rail on one line each', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = endSpecOf(w, h, fs);
    const landscape = spec.orientation === 'landscape';
    fits('rail', plan.resultRailHeight(scale, landscape), spec.regions.actions.height);
    fits('48 <= button', plan.TOUCH_MIN, plan.resultButtonHeight(scale));
    const inner = plan.railInnerWidth(landscape ? spec.regions.actions.width : spec.regions.content.width);
    const whole = ['station.end.again', 'station.daily.share'] as const;
    const paired = ['station.daily.title', 'hub.games', 'station.daily.retry', 'station.daily.backShort'] as const;
    for (const key of whole) fits(t(key), plan.oneLineWidth(t(key), plan.END_SIZE, scale, plan.END_MIN_SCALE) + plan.END_FRAME_X, inner);
    // Beside the primary region each has the rail; below it the last two share a row and may take two lines.
    for (const key of paired) {
      const width = landscape ? inner : (inner - plan.RAIL_GAP) / 2;
      fits(`lines of ${t(key)}`, plan.wrapLines(t(key), width - plan.END_FRAME_X, plan.END_SIZE * plan.END_MIN_SCALE, scale), landscape ? 1 : 2);
    }
  });

  // The 320 dp wide phone at 130% has no room for it: there the primary region writes it out (see above).
  it.each(EDGES.filter(([, w, , fs]) => w > 320 || fs === 1))('%s: the HUD shows the whole result beside Details and Settings', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = endSpecOf(w, h, fs);
    for (const title of [t('station.end.won'), t('station.end.lost')]) expect([title, resultCut(spec, scale, title)]).toEqual([title, false]);
  });
});

describe.each(langs)('daily end screen in %s', (lang) => {
  it.each(END_ROWS)('%s: the card and the cause fit the primary region', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = endSpecOf(w, h, fs);
    fits('primary', plan.dailyResultNeed(scale), spec.regions.primary.height);
    const inner = spec.regions.primary.width - 2 * (plan.RESULT_PAD + plan.CARD_PAD + 1);
    for (const result of ['won', 'lost'] as const) {
      const state = { ...endedState('crew'), mode: 'daily' as const, seed: 'daily-2026-12-10', result };
      const lines = resultCard(state, STATION_CONTENT, 99)
        .split('\n')
        .reduce((sum, line) => sum + plan.wrapLines(line, inner, plan.CARD_SIZE * plan.CAUSE_MIN_SCALE, scale), 0);
      fits(`card lines (${result})`, lines, plan.CARD_LINES);
    }
    // A daily is won by surviving its shifts, so it never ends for want of hull tiers.
    for (const e of ENDINGS.filter((x) => x !== 'tier')) {
      const { cause } = buildStationEndModel(endedState(e), STATION_CONTENT);
      fits(`lines of "${cause}"`, plan.wrapLines(cause, spec.regions.primary.width - 2 * plan.RESULT_PAD, plan.CAUSE_SIZE * plan.CAUSE_MIN_SCALE, scale), plan.DAILY_CAUSE_LINES);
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
