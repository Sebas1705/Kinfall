// Jest cannot measure a layout, so the fit of the console shift report is proven by arithmetic on the bounded sizes
// its view uses (shiftMetrics) and on a conservative estimate of the real strings (textFit, wrapLines): for every
// (window, text scale) the contract calls a console for `shift`, plus a 320 dp wide phone and the budget-edge windows
// (640x360 and 360x640 at 100% and 130% text), in English and Spanish, for the reports of the worst-case saves of
// core's fixtures (`late`, `blackout`, `crewlost`) and a made-up tick at every cap: the six ticks fit the primary
// region in two columns (each tick's head on one line, its values in VALUE_LINES lines), Continue fits the rail with
// room left for the summary, and the HUD shows the whole heading of the last shift's report beside Settings.
import { describe, expect, it } from '@jest/globals';
import { effectiveTextScale, layoutSpec } from '@kinfall/core/layout/spec';
import { buildShiftModel, type ShiftModel } from '@kinfall/core/models/station';
import { setLang, t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { fixtureState, type Fixture } from '@kinfall/core/station/fixtures';
import { endPlan } from '@kinfall/core/station/game';
import { RESOURCE_CAP, TICKS_PER_SHIFT } from '@kinfall/core/station/resolve';
import { SLOT_COUNT } from '@kinfall/core/station/state';

// Importing the session registers the station strings.
import '../../src/station/session';
import { oneLineWidth, wrapLines } from '../../src/screens/station/planMetrics';
import * as shift from '../../src/screens/station/shiftMetrics';
import { hudPlan } from '../../src/ui/hudMetrics';
import { consoleRows, type ConsoleRow } from '../../test-utils/consoleRows';

const EDGES: ConsoleRow[] = [
  ['320x640 at 100%', 320, 640, 1],
  ['320x640 at 130%', 320, 640, 1.3],
  ['640x360 at 100%', 640, 360, 1],
  ['640x360 at 130%', 640, 360, 1.3],
  ['360x640 at 100%', 360, 640, 1],
  ['360x640 at 130%', 360, 640, 1.3],
];
const ROWS: ConsoleRow[] = [...consoleRows('shift'), ...EDGES].filter((row, i, all) => all.findIndex((r) => r[0] === row[0]) === i);
const langs = ['en', 'es'] as const;
const REPORTS: readonly Fixture[] = ['late', 'blackout', 'crewlost'];

function specOf(w: number, h: number, fs: number) {
  const scale = effectiveTextScale(fs, 1);
  return { scale, spec: layoutSpec({ width: w, height: h, textScale: scale }, 'shift') };
}
/** `need <= have`, printing both numbers and what was measured when it fails. */
const fits = (what: string, need: number, have: number) => expect([what, need, need <= have]).toEqual([what, need, true]);

/** The report each fixture's plan ends in, in the current language. */
function reports(): Array<[string, ShiftModel]> {
  return REPORTS.map((f) => [f, buildShiftModel(endPlan(fixtureState(f), STATION_CONTENT), STATION_CONTENT)]);
}

/** A tick no fixture holds but play can reach: every resource at the cap and every slot offline. */
function worstTick(n: number): ShiftModel['ticks'][number] {
  const values = (['power', 'air', 'supplies', 'credits'] as const).map((id) => `${t(`station.resource.${id}` as StationStringKey)} ${RESOURCE_CAP}`);
  return { n, lines: [values.join(', '), t('station.report.offlineCount', { n: SLOT_COUNT })] };
}

describe('the budget-edge windows', () => {
  it.each(EDGES)('%s is a console for the shift report', (_l, w, h, fs) => {
    expect(specOf(w, h, fs).spec.mode).toBe('console');
  });
});

describe('the fixtures', () => {
  it('end in reports with six ticks, offline modules and lost crew', () => {
    setLang('en');
    const all = Object.fromEntries(reports());
    for (const m of Object.values(all)) expect(m.ticks).toHaveLength(TICKS_PER_SHIFT);
    expect(all.blackout!.ticks.every((tk) => tk.lines.length === 2)).toBe(true);
    expect(all.blackout!.offlineLine).not.toBeNull();
    expect(all.crewlost!.lostLine).not.toBeNull();
  });
});

describe.each(langs)('shift report in %s', (lang) => {
  it.each(ROWS)('%s: six ticks fit the primary region, each head on one line and its values in VALUE_LINES', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    expect(spec.mode).toBe('console');
    fits('six ticks', shift.ticksNeed(scale), spec.regions.primary.height);
    const inner = shift.tickInnerWidth(spec.regions.primary.width);
    const ticks = [...reports().flatMap(([, m]) => m.ticks), worstTick(TICKS_PER_SHIFT)];
    for (const tk of ticks) {
      const head = shift.tickHead(tk);
      fits(`head "${head}"`, oneLineWidth(head, shift.HEAD_SIZE, scale, shift.HEAD_MIN_SCALE), inner);
      fits(`lines of "${tk.lines[0]}"`, wrapLines(tk.lines[0]!, inner, shift.VALUE_SIZE, scale), shift.VALUE_LINES);
    }
  });

  it.each(ROWS)('%s: the HUD heading is never cut', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    const title = t('station.report.title', { n: STATION_CONTENT.scenarios.campaign.shifts });
    const plan = hudPlan({ width: spec.regions.content.width, height: spec.regions.hud.height, scale, title, chips: [], compact: '', buttons: [t('hud.settings')] });
    expect([title, plan.titleCut, plan.need, plan.have]).toEqual([title, false, plan.need, plan.have]);
  });

  it.each(ROWS)('%s: Continue fits the rail and leaves the summary room', (_l, w, h, fs) => {
    setLang(lang);
    const { scale, spec } = specOf(w, h, fs);
    const landscape = spec.orientation === 'landscape';
    fits('rail pinned', shift.railPinned(scale), spec.regions.actions.height - shift.SUMMARY_MIN);
    const inner = shift.railInnerWidth(landscape ? spec.regions.actions.width : spec.regions.content.width);
    fits('Continue', oneLineWidth(t('station.continue'), shift.CONTINUE_SIZE, scale, shift.CONTINUE_MIN_SCALE) + shift.CONTINUE_FRAME_X, inner);
  });
});

describe('summaryParts', () => {
  it('lists the changes, the event, the offline modules, the crew lost and the next forecast, in that order', () => {
    setLang('en');
    const m = Object.fromEntries(reports()).crewlost!;
    const parts = shift.summaryParts(m).map((p) => p.text);
    expect(parts[0]).toBe(m.deltas.length > 0 ? m.deltas.map((d) => d.label).join(', ') : t('station.report.noChange'));
    expect(parts[1]).toBe(m.event ? m.event.outcome : t('station.report.noEvent'));
    expect(parts).toContain(m.offlineLine);
    expect(parts).toContain(m.lostLine);
    if (m.next) expect(parts[parts.length - 1]).toBe(`${t('station.report.next')}: ${m.next.text}`);
  });

  it('says nothing changed, a quiet shift and no crew lost for an empty report', () => {
    setLang('es');
    const empty: ShiftModel = { shift: 1, ticks: [], offlineLine: null, event: null, deltas: [], lostCrew: [], lostLine: null, next: null, ended: false };
    expect(shift.summaryParts(empty).map((p) => p.text)).toEqual([t('station.report.noChange'), t('station.report.noEvent'), t('station.report.noCrewLost')]);
    expect(shift.summaryText(empty)).toBe('Sin cambios en los recursos. Un turno tranquilo. No se ha perdido a nadie.');
    setLang('en');
  });
});
