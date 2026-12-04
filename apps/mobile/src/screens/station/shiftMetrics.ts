// Sizes and texts of the console shift report, as pure functions of the window and the text scale. Jest cannot
// measure a layout, so every size the report depends on is bounded (a tick is a head line and VALUE_LINES lines of
// values, Continue is End shift's plate) and ShiftView reads these same constants;
// __tests__/station/shiftMetrics.test.ts proves by arithmetic that the worst reports fit the `shift` budget.
//
// Compaction (the shift budget is the console contract, 276 landscape and 492 portrait, see core's spec.ts): the
// heading lives in the HUD, the six ticks share the primary region in two columns of three, a tick's offline count
// sits beside its number on the head line, and the summary goes to the rail under Continue, scrolling there.
import type { ShiftModel } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';

import { lineHeight } from '../battleMetrics';
import { END_FRAME_X, END_MIN_SCALE, END_SIZE, RAIL_GAP, RAIL_LIST_MIN, RAIL_PAD, endShiftHeight, railInnerWidth } from './planMetrics';

/** Time between two ticks appearing (the web's). */
export const TICK_MS = 350;
/**
 * Continue (and Android back) does nothing for this long after the report arrives, and again after a press showed
 * the rest of it: the second tap of a double tap on End shift (or on Continue) must not skip the report.
 */
export const CONTINUE_ARM_MS = 400;
/**
 * The summary's live region is mounted empty and the summary only enters it this long after the report arrives, at the
 * earliest (the web's ANNOUNCE_MS): Android reads changes to a live region, not what it holds when inserted, which a
 * report shown at once (reduced motion) would otherwise be.
 */
export const ANNOUNCE_MS = 100;

// ---- the primary region: six ticks in two columns ----
export const SHIFT_PAD = 2;
export const TICK_COLUMNS = 2;
export const TICK_ROWS = 3;
export const TICK_GAP = 2;
export const TICK_BORDER = 1;
export const TICK_PAD_X = 3;
export const TICK_PAD_Y = 1;
/** The head line: "Tick 3 · Offline: 4", one line that shrinks to fit. */
export const HEAD_SIZE = 10;
export const HEAD_MIN_SCALE = 0.7;
/** The values: "Power 12, Air 30, Supplies 8, Credits 40", at most VALUE_LINES lines. */
export const VALUE_SIZE = 11;
export const VALUE_LINES = 3;
export const VALUE_MIN_SCALE = 0.8;

/** Width of one tick (dp) on a primary region `primaryWidth` dp wide. */
export function tickWidth(primaryWidth: number): number {
  return Math.floor((primaryWidth - 2 * SHIFT_PAD - (TICK_COLUMNS - 1) * TICK_GAP) / TICK_COLUMNS);
}

/** Width left for the text inside a tick's border and padding. */
export function tickInnerWidth(primaryWidth: number): number {
  return tickWidth(primaryWidth) - 2 * (TICK_BORDER + TICK_PAD_X);
}

/** Height of one tick: its border and padding, the head line and VALUE_LINES lines of values. */
export function tickHeight(scale: number): number {
  return 2 * (TICK_BORDER + TICK_PAD_Y) + lineHeight(HEAD_SIZE, scale) + VALUE_LINES * lineHeight(VALUE_SIZE, scale);
}

/** What the primary region needs: three rows of ticks with their gaps, and the padding. */
export function ticksNeed(scale: number): number {
  return 2 * SHIFT_PAD + TICK_ROWS * tickHeight(scale) + (TICK_ROWS - 1) * TICK_GAP;
}

/** The head line of a tick: its number, then (when some modules were dark) the offline count. */
export function tickHead(tick: ShiftModel['ticks'][number]): string {
  const n = t('station.tick', { n: tick.n });
  return tick.lines[1] ? `${n} · ${tick.lines[1]}` : n;
}

// ---- the rail: Continue pinned, the summary scrolling under it ----
export const CONTINUE_SIZE = END_SIZE;
export const CONTINUE_MIN_SCALE = END_MIN_SCALE;
export const CONTINUE_FRAME_X = END_FRAME_X;
export const SUMMARY_SIZE = 14;
export const SUMMARY_GAP = 6;
/** The summary's scroll area keeps at least this much height under Continue. */
export const SUMMARY_MIN = RAIL_LIST_MIN;
export { RAIL_GAP, RAIL_PAD, railInnerWidth };

/** Height of Continue (End shift's plate, one line). */
export function continueHeight(scale: number): number {
  return endShiftHeight(scale);
}

/** Height of the rail's pinned part: its padding above and below, Continue and the gap before the summary. */
export function railPinned(scale: number): number {
  return 2 * RAIL_PAD + continueHeight(scale) + RAIL_GAP;
}

// ---- the summary ----
export interface SummaryPart {
  text: string;
  forecast?: boolean;
}

/** The summary, as the web shows it: resource changes, the event, the offline modules, the crew lost, the next forecast. */
export function summaryParts(model: ShiftModel): SummaryPart[] {
  const out: SummaryPart[] = [];
  out.push({ text: model.deltas.length > 0 ? model.deltas.map((d) => d.label).join(', ') : t('station.report.noChange') });
  out.push({ text: model.event ? model.event.outcome : t('station.report.noEvent') });
  if (model.offlineLine) out.push({ text: model.offlineLine });
  out.push({ text: model.lostLine ?? t('station.report.noCrewLost') });
  if (model.next) out.push({ text: `${t('station.report.next')}: ${model.next.text}`, forecast: true });
  return out;
}

/** The whole summary as one sentence per part (a screen reader pauses between them): its spoken name and its announcement. */
export function summaryText(model: ShiftModel): string {
  return `${summaryParts(model)
    .map((p) => p.text.replace(/[.\s]+$/, ''))
    .join('. ')}.`;
}
