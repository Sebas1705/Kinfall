// Sizes of the console station plan, as pure functions of the window and the text scale. Jest cannot measure a
// layout, so every size the plan depends on is bounded (one or two lines per text, a least cell height that holds
// two lines of a name at the least font scale, a pinned rail of fixed parts) and the views read these same
// constants; __tests__/station/planMetrics.test.ts proves by arithmetic that the worst saves fit.
//
// Compaction (the station budget is the console contract: 276 landscape and 492 portrait, see core's spec.ts):
// a cell shows only its name and a mark (level, health and crew are in its spoken name and the Details sheet);
// the bars show the name and the value in small type (one line each in portrait, name over value in landscape);
// the forecast is one line in landscape and the info band (two lines) in portrait.
import type { ResourceId } from '@kinfall/core/station/types';
import { t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';

import { hudPlan } from '../../ui/hudMetrics';
import { lineHeight } from '../battleMetrics';
import { scoreHeight } from '../endMetrics';
import { CHAR_EM, textLines, textWidth } from '../textFit';
import { buttonHeight } from '../titleMetrics';

/** Smallest touch target (dp), both ways. */
export const TOUCH_MIN = 48;

// ---- the primary region ----
export const MAIN_PAD = 2;
export const MAIN_GAP = 2;
export const GRID_COLUMNS = 5;
export const GRID_ROWS = 4;
export const GRID_GAP = 2;

/**
 * Largest size (dp) of one frame cell: 2 dp rounded to whole device pixels is at most 4 px at density 1.75,
 * 2.29 dp (any density of 1.5 or more stays under 2.3).
 */
export const FRAME_CELL_MAX = 2.3;
/** Extra horizontal padding (dp, each side) of a cell: negative, the text may use the frame's inner margin (its outline and light edge are 2 cells; the inset is 4). */
export const CELL_PAD_X = -3;
export const CELL_PAD_Y = 0;
/** Horizontal room the cell frame takes around the name (core's raised button: 4 cells each side). */
export const CELL_FRAME_X = 2 * (4 * FRAME_CELL_MAX + CELL_PAD_X);
/** Vertical room the cell frame takes around the name (3 cells on top, 4 below). */
export const CELL_FRAME_Y = 7 * FRAME_CELL_MAX + 2 * CELL_PAD_Y;
/** A cell's name: two lines that shrink to fit (down to NAME_MIN_SCALE), soft-hyphenated like the web's. */
export const NAME_SIZE = 11;
export const NAME_LINES = 2;
export const NAME_MIN_SCALE = 0.7;
/** The trouble mark in a cell's corner (×, !, ○); fixed size, one line of MARK_SIZE dp. */
export const MARK_SIZE = 10;
/** Where the mark's line starts, above the name (into the band below). */
export const MARK_TOP = -5;
/**
 * The mark's distance from the right of the name's box. The box reaches CELL_PAD_X into the frame's inset, so this
 * takes it back: the mark ends where the selected cell's plate body begins (its outline, two trim cells and the inner
 * line are 4 cells wide), not on the plate's dark border, where the emulator showed it hidden.
 */
export const MARK_RIGHT = -CELL_PAD_X;
/** Cells of the plate's border (outline, two trim cells, inner line), from core's plateFrame. */
export const PLATE_BORDER_CELLS = 4;
/**
 * The band the mark takes at the top of a cell's content: a marked cell centres its name below it (as the web pads a
 * marked cell's top), or a one-line name as wide as the cell runs into the mark.
 */
export const MARK_BAND = MARK_TOP + MARK_SIZE;

/** Height of one line of the name at `fontScale` of its size. */
export function nameLineHeight(scale: number, fontScale = 1): number {
  return lineHeight(NAME_SIZE * fontScale, scale);
}

/** Width of one cell (dp) on a primary region `primaryWidth` dp wide. */
export function cellWidth(primaryWidth: number): number {
  return Math.floor((primaryWidth - 2 * MAIN_PAD - (GRID_COLUMNS - 1) * GRID_GAP) / GRID_COLUMNS);
}

/** Width left for the name inside a cell's frame. */
export function cellInnerWidth(primaryWidth: number): number {
  return cellWidth(primaryWidth) - CELL_FRAME_X;
}

/** The least height of a cell: a touch target that holds the mark's band and two lines of the name at the least font scale. */
export function cellMinHeight(scale: number): number {
  return Math.max(TOUCH_MIN, Math.ceil(CELL_FRAME_Y + MARK_BAND + NAME_LINES * nameLineHeight(scale, NAME_MIN_SCALE)));
}

/** The least height of the 5x4 grid. */
export function gridMinHeight(scale: number): number {
  return GRID_ROWS * cellMinHeight(scale) + (GRID_ROWS - 1) * GRID_GAP;
}

// ---- the resource bars ----
export const BAR_SIZE = 10;
export const BAR_MIN_SCALE = 0.7;
export const BAR_TRACK = 5;
export const BAR_INNER_GAP = 1;
export const BAR_GAP_X = 6;
export const BAR_GAP_Y = 2;
/** At or under this a resource (other than credits) is low: it says so in text, and its track is dashed. */
export const LOW = 10;
/** Where a bar is full. The bars are a glance aid only: the text carries the value. */
export const BAR_MAX: Record<ResourceId, number> = { power: 100, air: 100, supplies: 100, credits: 200 };

/** Bars per row: one row of four in landscape, two by two in portrait. */
export function barColumns(landscape: boolean): number {
  return landscape ? 4 : 2;
}

/** Width of one bar (dp). */
export function barWidth(primaryWidth: number, landscape: boolean): number {
  const n = barColumns(landscape);
  return Math.floor((primaryWidth - 2 * MAIN_PAD - (n - 1) * BAR_GAP_X) / n);
}

export function isLow(r: { id: ResourceId; value: number }): boolean {
  return r.id !== 'credits' && r.value <= LOW;
}

/**
 * The visible lines of a bar: "Air 30 (+5) · low" in portrait, "Air · low" over "30 (+5)" in landscape. The bar's
 * spoken name is the model's full label instead (with the unit).
 */
export function barText(r: { id: ResourceId; value: number; delta: number | null }, landscape: boolean): string[] {
  const name = t(`station.resource.${r.id}` as StationStringKey);
  const delta = r.delta !== null && r.delta !== 0 ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : '';
  const low = isLow(r) ? ` · ${t('station.low')}` : '';
  return landscape ? [`${name}${low}`, `${r.value}${delta}`] : [`${name} ${r.value}${delta}${low}`];
}

/** Height of one bar: its lines of text, then the track, with BAR_INNER_GAP between each. */
export function barHeight(scale: number, landscape: boolean): number {
  const lines = landscape ? 2 : 1;
  return lines * (lineHeight(BAR_SIZE, scale) + BAR_INNER_GAP) + BAR_TRACK;
}

/** Height of all four bars. */
export function barsHeight(scale: number, landscape: boolean): number {
  const rows = 4 / barColumns(landscape);
  return rows * barHeight(scale, landscape) + (rows - 1) * BAR_GAP_Y;
}

// ---- the forecast ----
export const FORECAST_SIZE = 12;
export const FORECAST_MIN_SCALE = 0.7;
/** In portrait the forecast is the info band: two lines at most. */
export const INFO_LINES = 2;
export const INFO_PAD_X = 8;

/** Lines of the forecast in the portrait info band `bandWidth` dp wide. */
export function forecastLines(text: string, bandWidth: number, scale: number): number {
  return textLines(text, bandWidth - 2 * INFO_PAD_X, FORECAST_SIZE, scale);
}

/** Height the info band needs for its two lines. */
export function infoNeed(scale: number): number {
  return INFO_LINES * lineHeight(FORECAST_SIZE, scale);
}

/** What the primary region needs at the least: the bars, the forecast line in landscape, and the grid at its least. */
export function primaryNeed(landscape: boolean, scale: number): number {
  const forecast = landscape ? lineHeight(FORECAST_SIZE, scale) + MAIN_GAP : 0;
  return 2 * MAIN_PAD + barsHeight(scale, landscape) + MAIN_GAP + forecast + gridMinHeight(scale);
}

// ---- the rail ----
export const RAIL_PAD = 4;
export const RAIL_GAP = 4;
/** "Orders left: 3", one line. */
export const ORDERS_SIZE = 13;
export const ORDERS_MIN_SCALE = 0.7;
/** The live message: the latest announcement, two lines. */
export const MESSAGE_SIZE = 13;
export const MESSAGE_LINES = 2;
export const MESSAGE_MIN_SCALE = 0.7;
export const MESSAGE_BORDER = 1;
/** End shift, the main action: Button's primary text on one line, shrinking to fit. */
export const END_SIZE = 17;
export const END_MIN_SCALE = 0.7;
/** Button's frame and padding: 4 cells and 8 dp each side, 3 and 4 cells plus 4 dp above and below. */
export const END_FRAME_X = 2 * (4 * FRAME_CELL_MAX + 8);
export const END_FRAME_Y = 7 * FRAME_CELL_MAX + 2 * 4;
/**
 * End shift does nothing for this long after a plan arrives (opened, after a report, a new campaign): the second tap of
 * a double tap on Continue or New run may land on it, above all in the fallback, where footers differ in height.
 * Redraws of the same plan do not start the wait again.
 */
export const END_SHIFT_ARM_MS = 400;
/** The scrolling list under the pinned part keeps at least this much height. */
export const RAIL_LIST_MIN = 96;
/** The order list: a button's label and a disabled order's reason. */
export const ORDER_SIZE = 15;
export const REASON_SIZE = 13;
export const NOTE_SIZE = 14;
export const GROUP_SIZE = 14;

/** Height of End shift. */
export function endShiftHeight(scale: number): number {
  return Math.max(TOUCH_MIN, Math.ceil(lineHeight(END_SIZE, scale) + END_FRAME_Y));
}

/** Height of the message box with its two lines. */
export function messageBoxHeight(scale: number): number {
  return MESSAGE_BORDER + MESSAGE_LINES * lineHeight(MESSAGE_SIZE, scale);
}

/**
 * Height of everything in the rail but its list: the padding above and below, orders left, the message, End shift
 * and the gaps between them and before the list.
 */
export function railPinned(scale: number): number {
  return 2 * RAIL_PAD + lineHeight(ORDERS_SIZE, scale) + messageBoxHeight(scale) + endShiftHeight(scale) + 3 * RAIL_GAP;
}

/** Width inside the rail's padding. */
export function railInnerWidth(railWidth: number): number {
  return railWidth - 2 * RAIL_PAD;
}

// ---- the end screen (screen id `end`) ----
// The primary region holds the score on a plate (endMetrics' plate, like Kinfall's) and the cause under it, with
// the result written out above them when the HUD has to cut its heading (large text on a narrow window); the rail
// holds New run and Games. The score terms are in the Details sheet.
export const RESULT_PAD = 4;
export const RESULT_GAP = 8;
/** The plate's row: the word "Score" and the number, each one line that shrinks to fit. */
export const SCORE_GAP = 12;
export const SCORE_MIN_SCALE = 0.7;
/** Horizontal room the plate's frame and padding take (Plate's default: 4 cells and 4 dp each side). */
export const SCORE_FRAME_X = 2 * (4 * FRAME_CELL_MAX + 4);
export const CAUSE_SIZE = 15;
export const CAUSE_LINES = 3;
export const CAUSE_MIN_SCALE = 0.8;

export const RESULT_TITLE_SIZE = 16;
export const RESULT_TITLE_LINES = 2;

/** Whether the HUD (`height` undefined in the fallback) has to cut the result beside `buttons`. */
export function resultTitleCut(width: number, height: number | undefined, scale: number, title: string, buttons: string[]): boolean {
  return hudPlan({ width, ...(height === undefined ? {} : { height }), scale, title, chips: [], compact: '', buttons }).titleCut;
}

/** What the primary region needs: the result (when `titled`), the plate, the cause at its most lines and the padding. */
export function resultNeed(scale: number, titled: boolean): number {
  const title = titled ? RESULT_TITLE_LINES * lineHeight(RESULT_TITLE_SIZE, scale) + RESULT_GAP : 0;
  return 2 * RESULT_PAD + title + scoreHeight(scale) + RESULT_GAP + CAUSE_LINES * lineHeight(CAUSE_SIZE, scale);
}

/** The daily card: its four lines and two that wrap on a narrow window, in a bordered box. */
export const CARD_LINES = 6;
export const CARD_SIZE = 12;
export const CARD_PAD = 8;
/** Lines of the cause of a daily's loss, above the card. */
export const DAILY_CAUSE_LINES = 2;

/** What a daily's primary region needs: the cause of a loss at its most lines, and the card at its most lines. */
export function dailyResultNeed(scale: number): number {
  const card = 2 * (CARD_PAD + 1) + CARD_LINES * lineHeight(CARD_SIZE, scale);
  return 2 * RESULT_PAD + DAILY_CAUSE_LINES * lineHeight(CAUSE_SIZE, scale) + RESULT_GAP + card;
}

/**
 * Height of New run and of Games: a button, and never less than the report's Continue (End shift's plate), so that
 * where report and end screen are both consoles Continue's place is New run's. Elsewhere positions promise nothing:
 * both buttons wait END_ARM_MS after the screen arrives, and End shift waits END_SHIFT_ARM_MS after New run.
 */
export function resultButtonHeight(scale: number): number {
  return Math.max(buttonHeight(scale), endShiftHeight(scale));
}

/**
 * The end screen's rail of three buttons (New run, Daily challenge, Games; or Share, Try again, Back to campaign):
 * stacked beside the primary region, the last two side by side below it.
 */
export function resultRailHeight(scale: number, landscape: boolean): number {
  const rows = landscape ? 3 : 2;
  return 2 * RAIL_PAD + rows * resultButtonHeight(scale) + (rows - 1) * RAIL_GAP;
}

// ---- text estimates ----

/** Estimated width of `text` on one line at `minScale` of `size` (a text that shrinks to fit one line). */
export function oneLineWidth(text: string, size: number, scale: number, minScale: number): number {
  return textWidth(text.length, size * minScale, scale);
}

/**
 * Estimated lines of `text` in a column `width` dp wide, breaking at spaces and at soft hyphens (which then show a
 * hyphen), as Android does with hyphenation on; Infinity when a piece is wider than the column.
 */
export function wrapLines(text: string, width: number, size: number, scale: number): number {
  const max = Math.floor(width / (CHAR_EM * size * Math.max(1, scale)));
  if (max <= 0) return Infinity;
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter((w) => w.length > 0)) {
    let rest = word.split('­');
    while (rest.length > 0) {
      const sep = used > 0 ? 1 : 0;
      // The most pieces that fit on this line, with a hyphen when the word goes on.
      let k = rest.length;
      const len = (n: number) => rest.slice(0, n).join('').length + (n < rest.length ? 1 : 0);
      while (k > 0 && used + sep + len(k) > max) k--;
      if (k === 0) {
        if (used === 0) return Infinity;
        lines++;
        used = 0;
        continue;
      }
      used += sep + len(k);
      rest = rest.slice(k);
      if (rest.length > 0) {
        lines++;
        used = 0;
      }
    }
  }
  return lines;
}

/** Lines of a cell's (soft-hyphenated) name at the least font scale. */
export function nameLines(text: string, innerWidth: number, scale: number): number {
  return wrapLines(text, innerWidth, NAME_SIZE * NAME_MIN_SCALE, scale);
}
