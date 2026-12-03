import { describe, expect, it } from 'vitest';
import {
  effectiveTextScale,
  heightClass,
  HUD_FIXED,
  HUD_LINE,
  INFO_LINE,
  layoutSpec,
  MIN_BUDGET,
  widthClass,
  type LayoutMode,
  type Orientation,
  type Rect,
  type ScreenId,
} from '../../src/layout/spec';

const SCREENS: ScreenId[] = ['title', 'map', 'battle', 'event', 'end', 'hub', 'station', 'shift'];

const MATRIX: [string, number, number, number, Orientation][] = [
  ['320x640 @1.0', 320, 640, 1, 'portrait'],
  ['320x640 @1.3', 320, 640, 1.3, 'portrait'],
  ['360x640 @1.0', 360, 640, 1, 'portrait'],
  ['360x640 @1.3', 360, 640, 1.3, 'portrait'],
  ['360x640 @2.0', 360, 640, 2, 'portrait'],
  ['640x360 @1.0', 640, 360, 1, 'landscape'],
  ['640x360 @1.3', 640, 360, 1.3, 'landscape'],
  ['640x360 @2.0', 640, 360, 2, 'landscape'],
  ['914x411 @1.0', 914, 411, 1, 'landscape'],
  ['914x411 @2.0', 914, 411, 2, 'landscape'],
  ['560x300 @1.0', 560, 300, 1, 'landscape'],
  ['600x800 @1.0', 600, 800, 1, 'portrait'],
  ['600x800 @2.0', 600, 800, 2, 'portrait'],
  ['800x1280 @1.0', 800, 1280, 1, 'portrait'],
  ['800x1280 @2.0', 800, 1280, 2, 'portrait'],
  ['1280x800 @1.0', 1280, 800, 1, 'landscape'],
  ['1280x800 @2.0', 1280, 800, 2, 'landscape'],
  ['1366x768 @1.0', 1366, 768, 1, 'landscape'],
  ['1366x768 @2.0', 1366, 768, 2, 'landscape'],
  ['1920x1080 @1.0', 1920, 1080, 1, 'landscape'],
  ['1920x1080 @2.0', 1920, 1080, 2, 'landscape'],
];

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

describe('effectiveTextScale', () => {
  it('caps at 2', () => {
    expect(effectiveTextScale(1.5, 1.5)).toBe(2);
    expect(effectiveTextScale(1, 0.8)).toBeCloseTo(0.8);
    expect(effectiveTextScale(1.3, 1)).toBeCloseTo(1.3);
  });
});

describe('class boundaries', () => {
  it('splits width at 600 and 840', () => {
    expect(widthClass(599)).toBe('compact');
    expect(widthClass(600)).toBe('medium');
    expect(widthClass(840)).toBe('expanded');
  });
  it('splits height at 480 and 900', () => {
    expect(heightClass(479)).toBe('compact');
    expect(heightClass(480)).toBe('medium');
    expect(heightClass(900)).toBe('expanded');
  });
});

describe('device matrix', () => {
  it.each(MATRIX)('%s', (_name, w, h, textScale, orientation) => {
    for (const screen of SCREENS) {
      const spec = layoutSpec({ width: w, height: h, textScale }, screen);
      expect(spec.orientation).toBe(orientation);
      expect(spec.width).toBe(widthClass(w));
      expect(spec.height).toBe(heightClass(h));
    }
  });
});

type Regions = ReturnType<typeof layoutSpec>['regions'];

function rectsOf(regions: Regions): Rect[] {
  const rects = [regions.hud, regions.primary, regions.actions];
  if (regions.info) rects.push(regions.info);
  return rects;
}

function expectTiling(regions: Regions, strict: boolean): void {
  const rects = rectsOf(regions);
  const area = rects.reduce((sum, r) => sum + r.width * r.height, 0);
  expect(area).toBe(regions.content.width * regions.content.height);
  for (const r of rects) {
    for (const v of [r.x, r.y, r.width, r.height]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
    if (strict) {
      expect(r.width).toBeGreaterThan(0);
      expect(r.height).toBeGreaterThan(0);
    }
    expect(r.x).toBeGreaterThanOrEqual(regions.content.x);
    expect(r.y).toBeGreaterThanOrEqual(regions.content.y);
    expect(r.x + r.width).toBeLessThanOrEqual(regions.content.x + regions.content.width);
    expect(r.y + r.height).toBeLessThanOrEqual(regions.content.y + regions.content.height);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      expect(overlaps(rects[i]!, rects[j]!)).toBe(false);
    }
  }
}

describe('regions tile the content box', () => {
  it.each(MATRIX)('%s', (_name, w, h, textScale) => {
    for (const screen of SCREENS) {
      const { regions, mode } = layoutSpec({ width: w, height: h, textScale }, screen);
      expectTiling(regions, mode === 'console');
    }
  });
});

describe('degenerate input', () => {
  it.each([
    [100, 80, 1],
    [100, 80, 2],
    [150, 100, 1],
    [150, 100, 2],
    [0, 0, 1],
    [0, 100, 1],
    [100, 0, 2],
  ])('tiny window %ix%i @%f', (w, h, textScale) => {
    for (const screen of SCREENS) {
      const spec = layoutSpec({ width: w, height: h, textScale }, screen);
      expect(spec.mode).toBe('fallback');
      expectTiling(spec.regions, false);
    }
  });
  it.each([NaN, -1, 0, Infinity])('text scale %f is treated as 1', (textScale) => {
    const spec = layoutSpec({ width: 360, height: 640, textScale }, 'battle');
    expect(spec.mode).toBe('console');
    expectTiling(spec.regions, true);
  });
  it('non-finite sizes become 0', () => {
    const spec = layoutSpec({ width: NaN, height: Infinity, textScale: 1 }, 'map');
    expectTiling(spec.regions, false);
  });
  it('floors fractional windows to integer edges', () => {
    const spec = layoutSpec({ width: 640.5, height: 360.5, textScale: 1 }, 'map');
    for (const r of rectsOf(spec.regions)) {
      for (const v of [r.x, r.y, r.width, r.height]) expect(Number.isInteger(v)).toBe(true);
    }
    expect(spec.regions.content.width).toBe(640);
    expect(spec.regions.content.height).toBe(360);
    expectTiling(spec.regions, true);
  });
});

describe('plans', () => {
  it.each(MATRIX.filter((m) => m[4] === 'landscape'))('landscape %s', (_n, w, h, textScale) => {
    const { regions } = layoutSpec({ width: w, height: h, textScale }, 'battle');
    expect(regions.primary.width).toBeGreaterThanOrEqual(0.55 * regions.content.width);
    expect(regions.actions.width).toBeGreaterThanOrEqual(200);
    expect(regions.info).toBeNull();
  });
  it.each(MATRIX.filter((m) => m[4] === 'portrait'))('portrait %s', (_n, w, h, textScale) => {
    const { regions } = layoutSpec({ width: w, height: h, textScale }, 'battle');
    expect(regions.primary.height).toBeGreaterThanOrEqual(0.38 * h);
    expect(regions.primary.height).toBeLessThanOrEqual(0.45 * h);
    expect(regions.info).not.toBeNull();
    expect(regions.actions.height).toBeGreaterThan(0);
    expect(regions.info!.height).toBeGreaterThanOrEqual(INFO_LINE);
  });
});

describe('content is capped and centred', () => {
  it('caps landscape at 1200 and portrait at 720', () => {
    const wide = layoutSpec({ width: 1920, height: 1080, textScale: 1 }, 'map').regions.content;
    expect(wide.width).toBe(1200);
    expect(wide.x).toBe(360);
    const tall = layoutSpec({ width: 1000, height: 1600, textScale: 1 }, 'map').regions.content;
    expect(tall.width).toBe(720);
    expect(tall.x).toBe(140);
  });
});

describe('the HUD band', () => {
  it('is the measured web HUD at text 1 and grows only above the 44 px targets', () => {
    const h = (textScale: number) => layoutSpec({ width: 640, height: 360, textScale }, 'map').regions.hud.height;
    expect(HUD_LINE).toBe(52);
    expect(h(1)).toBe(HUD_LINE);
    expect(h(1.3)).toBe(Math.round(HUD_FIXED + (HUD_LINE - HUD_FIXED) * 1.3));
    expect(h(2)).toBe(HUD_FIXED + 2 * (HUD_LINE - HUD_FIXED));
    // Text 2 never doubles the HUD: the touch targets keep their size.
    expect(h(2)).toBeLessThan(2 * HUD_LINE);
  });
  it('never takes more than a third of a very short window', () => {
    const { regions } = layoutSpec({ width: 300, height: 90, textScale: 2 }, 'map');
    expect(regions.hud.height).toBeLessThanOrEqual(30);
  });
});

describe('per-screen budgets', () => {
  const modes = (width: number, height: number, textScale: number) =>
    Object.fromEntries(SCREENS.map((s) => [s, layoutSpec({ width, height, textScale }, s).mode]));
  const C = 'console';
  const F = 'fallback';
  const all = (m: LayoutMode) => ({ title: m, map: m, battle: m, event: m, end: m, hub: m, station: m, shift: m });

  // screen x window x scale -> mode, spelled out so a budget regression shows up here.
  const TABLE: [string, number, number, number, Record<ScreenId, LayoutMode>][] = [
    ['640x360 @1.0', 640, 360, 1, { ...all(C), station: F }],
    ['640x360 @1.3', 640, 360, 1.3, { ...all(C), station: F, shift: F }],
    ['640x360 @2.0', 640, 360, 2, all(F)],
    ['914x411 @1.0', 914, 411, 1, { ...all(C), station: F }],
    ['914x411 @1.3', 914, 411, 1.3, { ...all(C), station: F, shift: F }],
    ['914x411 @2.0', 914, 411, 2, all(F)],
    ['560x300 @1.0 (under 320 high)', 560, 300, 1, all(F)],
    ['320x640 @1.0', 320, 640, 1, { ...all(C), station: F, shift: F }],
    ['320x640 @1.3', 320, 640, 1.3, { ...all(C), station: F, shift: F }],
    ['360x640 @1.0', 360, 640, 1, { ...all(C), station: F, shift: F }],
    ['360x640 @1.3', 360, 640, 1.3, { ...all(C), station: F, shift: F }],
    ['360x640 @1.5', 360, 640, 1.5, { title: F, map: F, battle: F, event: F, end: C, hub: F, station: F, shift: F }],
    ['360x640 @2.0', 360, 640, 2, all(F)],
    ['600x800 @1.0', 600, 800, 1, all(C)],
    ['600x800 @1.3', 600, 800, 1.3, { ...all(C), station: F, shift: F }],
    ['600x800 @2.0', 600, 800, 2, { title: F, map: F, battle: F, event: F, end: C, hub: F, station: F, shift: F }],
    ['411x914 @1.5', 411, 914, 1.5, { ...all(C), station: F, shift: F }],
    ['411x914 @2.0', 411, 914, 2, { title: F, map: F, battle: F, event: F, end: C, hub: F, station: F, shift: F }],
    ['640x360 @1.5', 640, 360, 1.5, { title: F, map: F, battle: F, event: F, end: C, hub: C, station: F, shift: F }],
    ['914x411 @1.5', 914, 411, 1.5, { title: C, map: F, battle: C, event: C, end: C, hub: C, station: F, shift: F }],
    ['800x1280 @1.0', 800, 1280, 1, all(C)],
    ['800x1280 @2.0', 800, 1280, 2, { ...all(C), station: F, shift: F }],
    ['1280x800 @1.0', 1280, 800, 1, all(C)],
    ['1280x800 @1.3', 1280, 800, 1.3, all(C)],
    ['1280x800 @2.0', 1280, 800, 2, { ...all(C), station: F }],
    ['1366x768 @2.0', 1366, 768, 2, { ...all(C), station: F }],
    ['1920x1080 @2.0', 1920, 1080, 2, all(C)],
  ];
  it.each(TABLE)('%s', (_n, w, h, scale, expected) => {
    expect(modes(w, h, scale)).toEqual(expected);
  });

  // The station and the shift report are the two exceptions to the global target: their measured budgets (see the
  // comment on MIN_BUDGET) are set by the 150% text rows, so those phone windows fall back for them.
  const global = (m: LayoutMode) => ({ ...all(m), station: undefined, shift: undefined });
  const withoutStation = (modesOf: Record<string, unknown>) => ({ ...modesOf, station: undefined, shift: undefined });
  it('the global target holds: 640x360 and 360x640 at 1.0 and 1.3 are consoles for every screen except the station and the shift report', () => {
    for (const [w, h] of [[640, 360], [360, 640]] as const) {
      for (const scale of [1, 1.3]) expect(withoutStation(modes(w, h, scale)), `${w}x${h} @${scale}`).toEqual(global(C));
    }
  });

  it('overriding one screen budget changes only that screen mode, in its own orientation', () => {
    const saved = structuredClone(MIN_BUDGET);
    try {
      MIN_BUDGET.map.landscape = 361;
      expect(withoutStation(modes(640, 360, 1))).toEqual({ ...global(C), map: F });
      expect(withoutStation(modes(360, 640, 1))).toEqual(global(C)); // portrait untouched
      MIN_BUDGET.map.landscape = saved.map.landscape;
      MIN_BUDGET.event.portrait = 10_000;
      expect(withoutStation(modes(800, 1280, 1))).toEqual({ ...global(C), event: F });
      expect(withoutStation(modes(1280, 800, 1))).toEqual(global(C)); // landscape untouched
    } finally {
      Object.assign(MIN_BUDGET, saved);
    }
    expect(withoutStation(modes(640, 360, 1))).toEqual(global(C));
  });

  it('landscape budgets leave 640x360 at text 1.3 a console and at text 2 a fallback (except the station and the shift report)', () => {
    for (const s of SCREENS.filter((x) => x !== 'station' && x !== 'shift')) {
      expect(MIN_BUDGET[s].landscape, s).toBeLessThanOrEqual(360 / 1.3);
      expect(MIN_BUDGET[s].landscape, s).toBeGreaterThan(360 / 2);
    }
  });
});

describe('the hub screen', () => {
  // The budgets (235 landscape measured on the web; 475 portrait set by the Android fit proofs) are edges: just below falls back, at the value is a console.
  const hubMode = (w: number, h: number, scale: number) => layoutSpec({ width: w, height: h, textScale: scale }, 'hub').mode;
  it.each([
    ['landscape just below (352 / 1.5 < 235)', 640, 352, 1.5, 'fallback'],
    ['landscape at the budget (353 / 1.5 >= 235)', 640, 353, 1.5, 'console'],
    ['portrait just below (474 / 1 < 475)', 320, 474, 1, 'fallback'],
    ['portrait at the budget (475 / 1 = 475)', 320, 475, 1, 'console'],
    ['portrait just below at 1.5 (712 / 1.5 < 475)', 360, 712, 1.5, 'fallback'],
    ['portrait at the budget at 1.5 (713 / 1.5 >= 475)', 360, 713, 1.5, 'console'],
    ['a short portrait window (360x420 @1.0)', 360, 420, 1, 'fallback'],
  ] as const)('hub budget edge, %s', (_n, w, h, scale, mode) => {
    expect(hubMode(w, h, scale)).toBe(mode);
  });

  it('is a console at 640x360 @1.0 and 360x640 @1.3', () => {
    expect(layoutSpec({ width: 640, height: 360, textScale: 1 }, 'hub').mode).toBe('console');
    expect(layoutSpec({ width: 360, height: 640, textScale: 1.3 }, 'hub').mode).toBe('console');
  });

  it('stays a console on the web phone sizes the e2e cover (360x640 at 1.0 and 1.3, 640 / 1.3 = 492 >= 475)', () => {
    expect(hubMode(360, 640, 1)).toBe('console');
    expect(hubMode(360, 640, 1.3)).toBe('console');
  });

  it('has a budget for both orientations', () => {
    expect(MIN_BUDGET.hub.landscape).toBeGreaterThan(0);
    expect(MIN_BUDGET.hub.portrait).toBeGreaterThan(0);
  });
});

describe('the station screens', () => {
  const modeOf = (screen: 'station' | 'shift', w: number, h: number, scale: number) =>
    layoutSpec({ width: w, height: h, textScale: scale }, screen).mode;

  it('accepts the new ids with a budget for both orientations', () => {
    for (const id of ['station', 'shift'] as const) {
      expect(MIN_BUDGET[id].landscape).toBeGreaterThan(0);
      expect(MIN_BUDGET[id].portrait).toBeGreaterThan(0);
    }
  });

  // The measured budgets (landscape / portrait): station 420 / 750, shift 335 / 650 text-sized px.
  it.each([
    ['station', 640, 420, 1, 'console'],
    ['station', 640, 419, 1, 'fallback'],
    ['station', 914, 546, 1.3, 'console'],
    ['station', 914, 545, 1.3, 'fallback'],
    ['station', 360, 750, 1, 'console'],
    ['station', 360, 749, 1, 'fallback'],
    ['shift', 640, 335, 1, 'console'],
    ['shift', 640, 334, 1, 'fallback'],
    ['shift', 360, 650, 1, 'console'],
    ['shift', 360, 649, 1, 'fallback'],
  ] as const)('%s at %ix%i text %f is a %s', (id, w, h, scale, mode) => {
    expect(modeOf(id, w, h, scale)).toBe(mode);
  });

  it.each(['station', 'shift'] as const)('%s falls back at 640x360 text 2.0 and 360x640 text 1.5', (id) => {
    expect(modeOf(id, 640, 360, 2)).toBe('fallback');
    expect(modeOf(id, 360, 640, 1.5)).toBe('fallback');
  });
});
