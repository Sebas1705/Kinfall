// The station's build sheet over a real session and an in-memory slot: the list with cost, power and crew need,
// the arm delay after opening, building once, disabled modules and their spoken reason, Close and Android back,
// the campaign moving on under an open sheet, focus, language, and the two announcements around the sheet
// (the reason inside it, the "done" line on the plan once it has closed).
//
// What this cannot prove: that TalkBack actually speaks. Jest has no accessibility tree, so these tests check
// the conditions Android needs: the live region is mounted and not hidden before its content changes.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render, screen, userEvent, within } from '@testing-library/react-native';
import type { SlotAction } from '@kinfall/core/models/station';
import { setLang, t, type Lang } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { serializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { fixtureState, type Fixture } from '@kinfall/core/station/fixtures';
import { ORDERS_PER_SHIFT, type StationState } from '@kinfall/core/station/state';
import type { ModuleId } from '@kinfall/core/station/types';
import { AccessibilityInfo, Animated, BackHandler, Dimensions, StyleSheet } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests, setAppReduceMotion } from '../../src/platform/motionSetting';
import { BUILD_ARM_MS } from '../../src/screens/station/BuildSheet';
import { ANNOUNCE_SETTLE_MS } from '../../src/screens/station/OrderRail';
import { StationScreen } from '../../src/screens/station/StationScreen';
import { ORDER_GUARD_MS, type StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import type { MemoryStorage } from '../../test-support/runFixtures';
import { makeStationSession, STATION_KEY, stationStorage, type TestClock } from '../../test-support/stationFixtures';
import { doubleTap } from '../../test-support/press';
import { answerLater } from '../../test-utils/answerLater';

type BackFn = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackFn[];
let focus: jest.SpiedFunction<typeof AccessibilityInfo.sendAccessibilityEvent>;

async function pressBack() {
  await act(async () => {
    for (const h of [...backHandlers].reverse()) if (h({} as Parameters<BackFn>[0])) return;
  });
}

beforeEach(() => {
  setLang('en');
  resetMotionSettingForTests();
  // No slide: a closed sheet is gone at once.
  setAppReduceMotion(true);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 1 });
  focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  focus.mockClear();
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
    backHandlers.push(handler);
    return { remove: () => void (backHandlers = backHandlers.filter((h) => h !== handler)) };
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  resetMotionSettingForTests();
  setLang('en');
});

interface Rig {
  storage: MemoryStorage;
  session: StationSession;
  clock: TestClock;
  rerender: (lang: Lang) => Promise<void>;
}

function tree(session: StationSession, lang: Lang) {
  return (
    <LangContext.Provider value={lang}>
      <StationSessionProvider session={session}>
        <StationScreen onExit={() => {}} />
      </StationSessionProvider>
    </LangContext.Provider>
  );
}

/** The station route over a slot holding `fixture`, optionally changed by `edit` first. */
async function renderStation(fixture: Fixture = 'fresh', edit?: (s: StationState) => void): Promise<Rig> {
  const storage = stationStorage(fixture);
  if (edit) {
    const state = fixtureState(fixture);
    edit(state);
    storage.data.set(STATION_KEY, serializeStation(state));
  }
  const clock = { now: 10_000 };
  const session = makeStationSession(storage, clock);
  const view = await render(tree(session, 'en'));
  await act(() => session.whenIdle());
  // The session's clock moves past the order guard the plan's arrival started.
  clock.now += ORDER_GUARD_MS;
  return {
    storage,
    session,
    clock,
    rerender: async (lang) => {
      setLang(lang);
      await view.rerender(tree(session, lang));
    },
  };
}

/** The first empty slot of the plan. */
const emptySlot = (session: StationSession): number => session.getSnapshot().station!.slots.find((c) => c.state === 'empty')!.slot;

type User = ReturnType<typeof userEvent.setup>;

/** Presses the first empty cell, which opens the build sheet. */
async function openSheet(user: User, session: StationSession): Promise<number> {
  const slot = emptySlot(session);
  await user.press(screen.getByTestId(`station-slot-${slot}`));
  expect(screen.getByTestId('station-build')).toBeTruthy();
  return slot;
}

const builds = (session: StationSession) =>
  session.getSnapshot().actions.flatMap((a) => (a.order.type === 'build' ? [{ id: a.order.moduleId, action: a as SlotAction }] : []));
const item = (id: ModuleId) => screen.getByTestId(`station-build-${id}`);
const isOpen = () => screen.queryByTestId('station-build') !== null;

type Node = { props: Record<string, unknown>; parent: Node | null; children?: Array<Node | string> };
const textOf = (e: Node | string): string => (typeof e === 'string' ? e : (e.children ?? []).map(textOf).join(''));
const textIn = (testID: string): string => {
  const e = screen.queryByTestId(testID, { includeHiddenElements: true });
  return e ? textOf(e as unknown as Node) : '';
};
/** True when the element or an ancestor hides its subtree from screen readers. */
function hiddenFromReaders(testID: string): boolean {
  for (let e = screen.getByTestId(testID, { includeHiddenElements: true }) as unknown as Node | null; e; e = e.parent) {
    if (e.props.importantForAccessibility === 'no-hide-descendants' || e.props.accessibilityElementsHidden === true) return true;
  }
  return false;
}

/** Waits (real time) until the plan's message line may speak again after a sheet closed. */
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, ANNOUNCE_SETTLE_MS + 50)));

/** Runs `run` with `performance.now` frozen at a settable value (see test-utils/answerLater.ts on why by hand). */
async function withClock(run: (setNow: (ms: number) => void) => Promise<void>): Promise<void> {
  const real = Object.getOwnPropertyDescriptor(performance, 'now');
  let now = 1_000;
  Object.defineProperty(performance, 'now', { configurable: true, writable: true, value: () => now });
  try {
    await run((ms) => (now = ms));
  } finally {
    if (real) Object.defineProperty(performance, 'now', real);
    else delete (performance as { now?: unknown }).now;
  }
}

function detail(id: ModuleId): string[] {
  const def = STATION_CONTENT.modules[id];
  const use = def.powerUse[0]!;
  const n = def.crewNeeded;
  return [
    t('station.build.cost', { n: def.buildCost }),
    use < 0 ? t('station.build.makes', { n: -use }) : t('station.build.power', { n: use }),
    n === 0 ? t('station.build.noCrew') : n === 1 ? t('station.build.crewOne') : t('station.build.crew', { n }),
  ];
}

const moduleName = (id: ModuleId) => t(`station.module.${id}.name` as StationStringKey);

function expectList(session: StationSession) {
  const list = builds(session);
  expect(list.length).toBeGreaterThan(3);
  expect(screen.getAllByTestId(new RegExp(`^station-build-(${Object.keys(STATION_CONTENT.modules).join('|')})$`))).toHaveLength(list.length);
  for (const { id, action } of list) {
    const el = item(id);
    expect(el.props.accessibilityRole).toBe('button');
    expect(el.props.accessibilityLabel).toBe([moduleName(id), ...detail(id)].join(', '));
    expect(el.props.accessibilityState).toMatchObject({ disabled: !action.enabled });
    expect(Number((StyleSheet.flatten(el.props.style) as { minHeight?: number }).minHeight)).toBeGreaterThanOrEqual(48);
    expect(within(el).getByText(moduleName(id))).toBeTruthy();
    expect(within(el).getByText(detail(id).join(' · '))).toBeTruthy();
  }
}

describe('station build sheet', () => {
  it('lists every buildable module with cost, power and crew', async () => {
    const user = userEvent.setup();
    const { session, rerender } = await renderStation('fresh');
    expect(isOpen()).toBe(false);
    const slot = await openSheet(user, session);
    expect(screen.getByTestId('station-build-title')).toHaveTextContent(t('station.build.title', { n: slot + 1 }));
    // A producer and consumers, with and without crew, are among them.
    expect(builds(session).map((b) => b.id)).toEqual(expect.arrayContaining(['solar', 'greenhouse']));
    expectList(session);
    // The plan behind it is hidden from readers; the sheet is not.
    expect(hiddenFromReaders('station-rail')).toBe(true);
    expect(hiddenFromReaders('station-build-title')).toBe(false);
    // In Spanish too, with the sheet staying open.
    await rerender('es');
    expect(screen.getByTestId('station-build-title')).toHaveTextContent(`Construir en el espacio ${slot + 1}`);
    expect(item('solar').props.accessibilityLabel).toMatch(/^Panel solar, Coste \d+ cr, Genera \d+ kW, /);
    expectList(session);
  });

  it('a press within BUILD_ARM_MS of opening builds nothing', async () => {
    expect(BUILD_ARM_MS).toBe(400);
    const user = userEvent.setup();
    const { session, storage } = await renderStation('fresh', (s) => (s.resources.credits = 30));
    await withClock(async (setNow) => {
      const slot = await openSheet(user, session);
      const before = session.getSnapshot();
      const enabled = builds(session).find((b) => b.action.enabled)!.id;
      const disabled = builds(session).find((b) => !b.action.enabled)!.id;
      setNow(1_000 + BUILD_ARM_MS - 1);
      await user.press(item(enabled));
      await user.press(item(disabled));
      expect(session.getSnapshot()).toBe(before);
      expect(isOpen()).toBe(true);
      expect(session.getSnapshot().station!.slots[slot]!.state).toBe('empty');
      await act(() => session.whenIdle());
      expect(storage.writes).toHaveLength(0);
      setNow(1_000 + BUILD_ARM_MS);
      await user.press(item(enabled));
      expect(session.getSnapshot().station!.slots[slot]!.moduleId).toBe(enabled);
    });
  });

  it('arms again every time it opens', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await withClock(async (setNow) => {
      await openSheet(user, session);
      setNow(5_000);
      await user.press(screen.getByTestId('station-build-close'));
      await openSheet(user, session);
      const before = session.getSnapshot();
      await user.press(item(builds(session).find((b) => b.action.enabled)!.id));
      expect(session.getSnapshot()).toBe(before);
      expect(isOpen()).toBe(true);
    });
  });

  it('a tap outside within BUILD_ARM_MS of opening does not close it; Close and back work at once', async () => {
    // A double tap on an empty cell: the first opens the sheet, the second lands on the scrim.
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    const scrim = () => screen.getByTestId('station-build-scrim', { includeHiddenElements: true });
    await withClock(async (setNow) => {
      await openSheet(user, session);
      await user.press(scrim());
      expect(isOpen()).toBe(true);
      setNow(1_000 + BUILD_ARM_MS - 1);
      await user.press(scrim());
      expect(isOpen()).toBe(true);
      // Back and Close are deliberate: no wait.
      await pressBack();
      expect(isOpen()).toBe(false);
      await openSheet(user, session);
      await user.press(screen.getByTestId('station-build-close'));
      expect(isOpen()).toBe(false);
      // Each opening arms again; after the wait a tap outside closes it.
      await openSheet(user, session);
      setNow(1_000 + 2 * BUILD_ARM_MS - 2);
      await user.press(scrim());
      expect(isOpen()).toBe(true);
      setNow(1_000 + 2 * BUILD_ARM_MS);
      await user.press(scrim());
      expect(isOpen()).toBe(false);
      // Other sheets (opened by a button, not over a cell) still close on a tap outside at once.
      await user.press(screen.getByTestId('station-details'));
      expect(screen.queryByTestId('station-detail-sheet')).not.toBeNull();
      await user.press(screen.getByTestId('station-detail-sheet-scrim', { includeHiddenElements: true }));
      expect(screen.queryByTestId('station-detail-sheet')).toBeNull();
    });
  });

  it('after it, builds once and closes', async () => {
    const user = userEvent.setup();
    const { session, storage } = await renderStation('fresh');
    const slot = await openSheet(user, session);
    const { id, action } = builds(session).find((b) => b.action.enabled)!;
    await answerLater(() => doubleTap(item(id)));
    expect(isOpen()).toBe(false);
    expect(session.getSnapshot().station!.slots[slot]!.moduleId).toBe(id);
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
    expect(session.getSnapshot().selected).toBe(slot);
    expect(session.getSnapshot().announcement!.text).toBe(t('station.done', { order: action.label, n: ORDERS_PER_SHIFT - 1 }));
    await act(() => session.whenIdle());
    expect(storage.writes).toHaveLength(1);
  });

  it('stays open when the session ignores the order (another one was just given)', async () => {
    const user = userEvent.setup();
    const { session, clock } = await renderStation('fresh');
    await user.press(screen.getByTestId('station-slot-3'));
    const assign = session.getSnapshot().actions.findIndex((a) => a.enabled && a.order.type === 'assign');
    await user.press(screen.getByTestId(`station-order-${assign}`));
    const slot = await openSheet(user, session);
    const id = builds(session).find((b) => b.action.enabled)!.id;
    await answerLater(() => user.press(item(id)));
    expect(isOpen()).toBe(true);
    expect(session.getSnapshot().station!.slots[slot]!.state).toBe('empty');
    clock.now += 1_000;
    await answerLater(() => user.press(item(id)));
    expect(isOpen()).toBe(false);
    expect(session.getSnapshot().station!.slots[slot]!.moduleId).toBe(id);
  });

  it('the done line reaches the plan only after the sheet has closed and the plan is readable again', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await openSheet(user, session);
    const { id, action } = builds(session).find((b) => b.action.enabled)!;
    await answerLater(() => user.press(item(id)));
    const done = t('station.done', { order: action.label, n: ORDERS_PER_SHIFT - 1 });
    // The commit that lifts the backdrop leaves the line empty: Android speaks a live region when its content
    // changes while it is in the accessibility tree.
    expect(hiddenFromReaders('station-message')).toBe(false);
    expect(screen.getByTestId('station-message').props.accessibilityLiveRegion).toBe('polite');
    expect(textIn('station-message')).toBe('');
    await settle();
    expect(textIn('station-message')).toBe(done);
    // Later orders are written at once again.
    const upgrade = session.getSnapshot().actions.find((a) => !a.enabled)!;
    await act(async () => session.act(upgrade));
    expect(textIn('station-message')).toBe(upgrade.reason);
  });

  it('a module that cannot be paid stays listed, disabled to readers, with its reason, and announces it', async () => {
    const user = userEvent.setup();
    const { session, storage } = await renderStation('fresh', (s) => (s.resources.credits = 0));
    await openSheet(user, session);
    const reason = t('station.reject.credits');
    const list = builds(session);
    for (const { id, action } of list) {
      expect(action.reason).toBe(reason);
      expect(item(id).props.accessibilityState).toMatchObject({ disabled: true });
      expect(item(id).props.accessibilityHint).toBe(reason);
      const shown = screen.getByTestId(`station-build-${id}-reason`, { includeHiddenElements: true });
      expect(shown).toHaveTextContent(reason);
      // Read once, as the button's hint.
      expect(shown.props.accessibilityElementsHidden).toBe(true);
    }
    // The sheet has its own polite line, in place before anything is said and outside the hidden plan.
    const line = () => screen.getByTestId('station-build-message');
    expect(line().props.accessibilityLiveRegion).toBe('polite');
    expect(hiddenFromReaders('station-build-message')).toBe(false);
    expect(textIn('station-build-message')).toBe('');
    // Outside the sheet's scrolling list, so it is on screen wherever the list is scrolled.
    expect(within(screen.getByTestId('station-build-body')).queryByTestId('station-build-message')).toBeNull();
    await answerLater(() => user.press(item(list[0]!.id)));
    expect(textIn('station-build-message')).toBe(reason);
    expect(isOpen()).toBe(true);
    // A repeat is a new node, so it is read again.
    const first = (line() as unknown as Node).children![0];
    const n = session.getSnapshot().announcement!.n;
    await answerLater(() => user.press(item(list[1]!.id)));
    expect(session.getSnapshot().announcement!.n).toBe(n + 1);
    expect((line() as unknown as Node).children![0]).not.toBe(first);
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT);
    await act(() => session.whenIdle());
    expect(storage.writes).toHaveLength(0);
    // Said in the sheet; the plan does not say it again after closing.
    await user.press(screen.getByTestId('station-build-close'));
    await settle();
    expect(textIn('station-message')).toBe('');
  });

  it('does not repeat an earlier order line in the sheet', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await user.press(screen.getByTestId('station-slot-3'));
    const assign = session.getSnapshot().actions.findIndex((a) => a.enabled && a.order.type === 'assign');
    await user.press(screen.getByTestId(`station-order-${assign}`));
    const said = textIn('station-message');
    expect(said).not.toBe('');
    await openSheet(user, session);
    expect(textIn('station-build-message')).toBe('');
    // Closing without pressing anything leaves the plan's line as it was.
    await user.press(screen.getByTestId('station-build-close'));
    expect(textIn('station-message')).toBe(said);
    await settle();
    expect(textIn('station-message')).toBe(said);
  });

  it('back and Close leave the slot empty', async () => {
    const user = userEvent.setup();
    const { session, storage } = await renderStation('fresh');
    const slot = await openSheet(user, session);
    await user.press(screen.getByTestId('station-build-close'));
    expect(isOpen()).toBe(false);
    await user.press(screen.getByTestId('station-build-open'));
    expect(isOpen()).toBe(true);
    // Back closes only the sheet: the selection stays.
    await pressBack();
    expect(isOpen()).toBe(false);
    expect(session.getSnapshot().selected).toBe(slot);
    expect(session.getSnapshot().station!.slots[slot]!.state).toBe('empty');
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT);
    expect(hiddenFromReaders('station-rail')).toBe(false);
    await act(() => session.whenIdle());
    expect(storage.writes).toHaveLength(0);
  });

  it('a language change with the sheet open drops the old reason and says the next one in Spanish', async () => {
    const user = userEvent.setup();
    const { session, rerender } = await renderStation('fresh', (s) => (s.resources.credits = 0));
    await openSheet(user, session);
    const id = builds(session)[0]!.id;
    await answerLater(() => user.press(item(id)));
    expect(textIn('station-build-message')).toBe('Not enough credits.');
    await rerender('es');
    expect(isOpen()).toBe(true);
    expect(textIn('station-build-message')).toBe('');
    await answerLater(() => user.press(item(id)));
    expect(textIn('station-build-message')).toBe(t('station.reject.credits'));
    expect(textIn('station-build-message')).not.toBe('Not enough credits.');
  });

  it('keeps its list while the closed sheet slides out, and that list builds nothing', async () => {
    setAppReduceMotion(false);
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await openSheet(user, session);
    const list = builds(session);
    // A slide that never ends: the closed sheet stays mounted.
    jest.spyOn(Animated, 'timing').mockReturnValue({ start: () => {}, stop: () => {}, reset: () => {} });
    await user.press(screen.getByTestId('station-build-close'));
    for (const { id } of list) expect(item(id)).toBeTruthy();
    const before = session.getSnapshot();
    await answerLater(() => user.press(item(list[0]!.id)));
    expect(session.getSnapshot()).toBe(before);
  });

  it.each([
    ['landscape', { width: 640, height: 360, fontScale: 1 }],
    ['the fallback layout (200% text)', { width: 360, height: 640, fontScale: 2 }],
  ])('builds and announces in %s too', async (_name, window) => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ ...window, scale: 2.625 });
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    const slot = await openSheet(user, session);
    expect(hiddenFromReaders('station-message')).toBe(true);
    expect(hiddenFromReaders('station-build-message')).toBe(false);
    const { id, action } = builds(session).find((b) => b.action.enabled)!;
    await answerLater(() => user.press(item(id)));
    expect(session.getSnapshot().station!.slots[slot]!.moduleId).toBe(id);
    await settle();
    expect(textIn('station-message')).toBe(t('station.done', { order: action.label, n: ORDERS_PER_SHIFT - 1 }));
  });

  it('returns the screen-reader focus to what opened it, or to the cell once built', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    const target = () => (focus.mock.calls.at(-1)![0] as unknown as { props: { testID: string } }).props.testID;
    const slot = await openSheet(user, session);
    expect(target()).toBe('station-build-title');
    await pressBack();
    expect(target()).toBe(`station-slot-${slot}`);
    await user.press(screen.getByTestId('station-build-open'));
    await user.press(screen.getByTestId('station-build-close'));
    expect(target()).toBe('station-build-open');
    await user.press(screen.getByTestId('station-build-open'));
    await answerLater(() => user.press(item(builds(session).find((b) => b.action.enabled)!.id)));
    expect(target()).toBe(`station-slot-${slot}`);
  });

  it('an abandoned or ended campaign closes the sheet', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await openSheet(user, session);
    await act(async () => session.abandon());
    expect(isOpen()).toBe(false);
    expect(hiddenFromReaders('station-rail')).toBe(false);
    // The new campaign's heading takes the focus, not a cell of the old one.
    expect((focus.mock.calls.at(-1)![0] as unknown as { props: { testID: string } }).props.testID).toBe('station-heading');

    await openSheet(user, session);
    await act(async () => session.endPlan());
    expect(session.getSnapshot().view).toBe('shift');
    expect(isOpen()).toBe(false);
    // The next plan does not bring it back.
    await act(async () => session.continue());
    expect(session.getSnapshot().view).toBe('station');
    expect(isOpen()).toBe(false);
  });

  it('a campaign that ends closes the sheet, and a reopened station starts without it', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh', (s) => {
      s.resources.air = 0;
      s.resources.supplies = 0;
      s.crew.forEach((c) => (c.morale = 1));
    });
    await openSheet(user, session);
    await act(async () => session.endPlan());
    expect(session.getSnapshot().shift!.ended).toBe(true);
    await act(async () => session.continue());
    expect(session.getSnapshot().view).toBe('end');
    expect(isOpen()).toBe(false);
    await act(async () => session.abandon());
    expect(session.getSnapshot().view).toBe('station');
    expect(isOpen()).toBe(false);
    await openSheet(user, session);
    await act(() => session.open());
    expect(session.getSnapshot().view).toBe('station');
    expect(isOpen()).toBe(false);
  });
});
