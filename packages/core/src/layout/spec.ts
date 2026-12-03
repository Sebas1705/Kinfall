// The console layout contract: pure functions of the window (size in dp or CSS px, plus the text
// scale) that say which size classes apply, whether the console (no-scroll) layout fits, and how
// the content box is split into regions. Web and mobile both consume this module, so it must stay
// platform-neutral (no DOM or React Native imports).

export type WidthClass = 'compact' | 'medium' | 'expanded';
export type HeightClass = 'compact' | 'medium' | 'expanded';
export type Orientation = 'landscape' | 'portrait';
export type LayoutMode = 'console' | 'fallback';
export type ScreenId = 'title' | 'map' | 'battle' | 'event' | 'end' | 'hub' | 'station' | 'shift';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The rects tile `content` exactly, with no overlap. `info` is null in landscape. */
export interface RegionPlan {
  content: Rect;
  hud: Rect;
  primary: Rect;
  actions: Rect;
  info: Rect | null;
}

export interface WindowInfo {
  width: number;
  height: number;
  /** Effective text scale (see effectiveTextScale); 1 = default. */
  textScale: number;
}

export interface LayoutSpec {
  orientation: Orientation;
  width: WidthClass;
  height: HeightClass;
  mode: LayoutMode;
  regions: RegionPlan;
}

export const WIDTH_MEDIUM = 600;
export const WIDTH_EXPANDED = 840;
export const HEIGHT_MEDIUM = 480;
export const HEIGHT_EXPANDED = 900;
export const CONTENT_MAX_LANDSCAPE = 1200;
export const CONTENT_MAX_PORTRAIT = 720;
/** Above this text scale the console layout gives way to the scrolling fallback. */
export const TEXT_SCALE_MAX = 2;
/** Below this window height (dp) the console layout never applies. */
export const MIN_HEIGHT_PX = 320;
/**
 * Minimum "text-sized" height (height / textScale) each screen needs to fit without scrolling, per
 * orientation: a portrait window stacks the primary area over the rail, so it needs far more height
 * (a map: 468 px at 360 wide, 272 px in landscape). Measured on the web screens in Task 6 as the
 * maximum of minimum-fitting-height / text scale over 1.0, 1.3 and 1.5 (landscape 640 and 914 wide,
 * portrait 360 and 320 wide), rounded up to 5. A phone at 200% text therefore falls back by design
 * (spec 7.5): a 640 px portrait window is 320 text-sized px, under the portrait budgets of the
 * title, map, battle and event.
 *
 * The hub was measured the same way on the web, in English and Spanish, with the budget and the 320 px
 * minimum height lifted: the largest minimum-fitting-height / text scale was 232.7 in landscape
 * (Spanish, 640 wide, 150%) and 360 in portrait (320 wide at 100%; 350 at 150%), which round up to
 * 235 and 360. The landscape value is the web measurement, and the Android proofs hold at it. The
 * portrait value is NOT the web one: it is set by the Android fit proofs (hub in runMetrics.test.ts).
 * The web grid sizes its primary area to its content (360 fits there), but Android takes the primary
 * region from the plan above (portrait: 41% of the height, clipped, with the 48 dp card floors that do not
 * grow with the text), so three cards plus their gaps and the spare room need about 194 dp, i.e. a window
 * about 473 dp tall at text 1.0 (the worst scale, since the floors do not scale). The proofs run over every
 * console row of the matrix plus short portrait windows (generated at the budget for 320, 360 and 411
 * wide at scales 1 to 1.5, and 360x380, 360x420, 411x440, 360x480): 470 fails (320x470, 360x470 and
 * 411x470 at 100%), 475 is the smallest value, rounded up to 5, for which every console row fits in English and
 * Spanish. The web hub still fits within it (a 360x640 phone at 130% is 492 text-sized px).
 *
 * The station and shift screens were measured the same way (apps/web/tests/e2e/station-layout.spec.ts runs the
 * proof; this is the measurement it was set from). "Fits" means the page does not scroll, nothing in the primary
 * region scrolls (the whole plan or report shows), the rail's fixed controls (orders left, forecast, End shift or
 * Continue) are inside the window and no box or button clips its text; the rail's lists of orders scroll by
 * design. Measured by bisecting the window height, with the budget and the 320 px minimum lifted, for a plan with
 * and without an incoming-event forecast, in English and Spanish, at text 1.0, 1.3 and 1.5, landscape 640 and
 * 914 wide, portrait 360 and 320 wide. The largest minimum-fitting-height / text scale was, for the station,
 * 419.3 in landscape (Spanish, 640 wide, 150%; English 400.0) and 746.0 in portrait (Spanish, 320 wide, 150%,
 * with a forecast) and, for the shift report, 334.7 in landscape (Spanish, 640 wide, 150%) and 648.7 in
 * portrait (Spanish, 320 wide, 150%), which round up to 420, 750, 335 and 650. The numbers grow faster than the
 * text because a larger text wraps more in a window that does not grow wider. The budget is one ratio for every
 * scale, so it is set by the 150% rows: a 640x360 phone is a console for the shift report at 100% and falls back
 * for the station (which needs 341 to 355 px at 100% but 629 at 150%), and a 360x640 phone falls back for both
 * in portrait (the station needs 593 to 629 px at 100%). Its fallback keeps the pinned rail compact, so the plan
 * still reads above it.
 *
 * The title and event portrait budgets (460), the title landscape budget (245) and the end portrait
 * budget (330) were raised after the mobile fit proofs (apps/mobile/__tests__/screens/runMetrics.test.ts,
 * run over every console row of the contract up to 200% text) showed the Android screens overflow
 * their regions at 360x640 @150%, 411x914 @200%, 600x800 @200% (title, event), 640x360 @150% (title)
 * and 360x640 @200% (end): those rows fall back instead (spec section 12).
 */
export interface ScreenBudget {
  landscape: number;
  portrait: number;
}
export const MIN_BUDGET: Record<ScreenId, ScreenBudget> = {
  title: { landscape: 245, portrait: 460 },
  map: { landscape: 275, portrait: 470 },
  battle: { landscape: 270, portrait: 480 },
  event: { landscape: 250, portrait: 460 },
  end: { landscape: 210, portrait: 330 },
  hub: { landscape: 235, portrait: 475 },
  // Station and shift: measured on the web screens (see the comment above).
  station: { landscape: 420, portrait: 750 },
  shift: { landscape: 335, portrait: 650 },
};

// Band heights (px at text scale 1). The HUD was measured on the web shell: 52 px, which is the
// 44 px touch targets plus half a rem of padding. Only the part above HUD_FIXED grows with the text
// scale, because the targets do not (spec 7.1). The info band is two lines of text and does grow.
export const HUD_FIXED = 44;
export const HUD_LINE = 52;
export const INFO_LINE = 18;
const PRIMARY_PORTRAIT_SHARE = 0.41;
const ACTIONS_SHARE = 0.32;
const ACTIONS_MIN = 200;
const ACTIONS_MAX = 360;

/** System font scale times the app's own text scale, capped at TEXT_SCALE_MAX. */
export function effectiveTextScale(system: number, app: number): number {
  return Math.min(TEXT_SCALE_MAX, system * app);
}

export function widthClass(width: number): WidthClass {
  return width < WIDTH_MEDIUM ? 'compact' : width < WIDTH_EXPANDED ? 'medium' : 'expanded';
}

export function heightClass(height: number): HeightClass {
  return height < HEIGHT_MEDIUM ? 'compact' : height < HEIGHT_EXPANDED ? 'medium' : 'expanded';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function planRegions(info: WindowInfo, landscape: boolean): RegionPlan {
  const { width, height } = info;
  const scale = Math.max(1, info.textScale);
  const cw = Math.min(width, landscape ? CONTENT_MAX_LANDSCAPE : CONTENT_MAX_PORTRAIT);
  const content: Rect = { x: Math.floor((width - cw) / 2), y: 0, width: cw, height };
  const hudH = Math.min(Math.round(HUD_FIXED + (HUD_LINE - HUD_FIXED) * scale), Math.floor(height / 3));
  const hud: Rect = { x: content.x, y: 0, width: cw, height: hudH };

  if (landscape) {
    const actionsW = Math.min(cw, Math.round(clamp(ACTIONS_SHARE * cw, ACTIONS_MIN, ACTIONS_MAX)));
    const bodyH = height - hudH;
    return {
      content,
      hud,
      primary: { x: content.x, y: hudH, width: cw - actionsW, height: bodyH },
      actions: { x: content.x + cw - actionsW, y: hudH, width: actionsW, height: bodyH },
      info: null,
    };
  }

  const primaryH = Math.min(Math.round(PRIMARY_PORTRAIT_SHARE * height), height - hudH);
  const infoH = Math.min(Math.round(2 * INFO_LINE * scale), height - hudH - primaryH);
  const actionsY = hudH + primaryH + infoH;
  return {
    content,
    hud,
    primary: { x: content.x, y: hudH, width: cw, height: primaryH },
    info: { x: content.x, y: hudH + primaryH, width: cw, height: infoH },
    actions: { x: content.x, y: actionsY, width: cw, height: height - actionsY },
  };
}

/** Non-finite or negative sizes become 0; fractions are floored so rect edges are integers. */
function sanitizeSize(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

export function layoutSpec(raw: WindowInfo, screen: ScreenId): LayoutSpec {
  const info: WindowInfo = {
    width: sanitizeSize(raw.width),
    height: sanitizeSize(raw.height),
    textScale: Number.isFinite(raw.textScale) && raw.textScale > 0 ? raw.textScale : 1,
  };
  const landscape = info.width > info.height;
  const fits =
    info.height >= MIN_HEIGHT_PX &&
    info.textScale <= TEXT_SCALE_MAX &&
    info.height / info.textScale >= MIN_BUDGET[screen][landscape ? 'landscape' : 'portrait'];
  return {
    orientation: landscape ? 'landscape' : 'portrait',
    width: widthClass(info.width),
    height: heightClass(info.height),
    mode: fits ? 'console' : 'fallback',
    regions: planRegions(info, landscape),
  };
}
