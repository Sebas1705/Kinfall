// Whole campaigns through the station route, from an empty save slot and with seeded campaigns: only testIDs are
// pressed, as a player (or a Maestro flow) would. The first one does nothing but end shifts until the campaign is
// over and starts a new run; the second assigns crew, builds a module, survives the shift and resumes it. The last
// block plays the Maestro station flow's taps on the whole app, from the hub.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { setLang, t } from '@kinfall/core/platform/i18n';
import { deserializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { ORDERS_PER_SHIFT, type StationState } from '@kinfall/core/station/state';
import * as Localization from 'expo-localization';
import { AccessibilityInfo, Dimensions } from 'react-native';

import { AppShell } from '../../App';
import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests } from '../../src/platform/motionSetting';
import { BUILD_ARM_MS } from '../../src/screens/station/BuildSheet';
import { END_SHIFT_ARM_MS } from '../../src/screens/station/planMetrics';
import { CONTINUE_ARM_MS } from '../../src/screens/station/shiftMetrics';
import { END_ARM_MS } from '../../src/screens/station/StationEndView';
import { StationScreen } from '../../src/screens/station/StationScreen';
import { createStationSession, ORDER_GUARD_MS, type StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import { flush, mockAnimations } from '../../test-support/battleFixtures';
import { makeSession, memoryStorage, type MemoryStorage } from '../../test-support/runFixtures';
import { makeStationSession, STATION_KEY, stationStorage } from '../../test-support/stationFixtures';

const SHIFTS = STATION_CONTENT.scenarios.campaign.shifts;

beforeEach(() => {
  setLang('en');
  resetMotionSettingForTests();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(false));
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  // A phone in portrait at 100% text: the console layout.
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 1 });
});
afterEach(() => {
  resetMotionSettingForTests();
  jest.useRealTimers();
  jest.restoreAllMocks();
  setLang('en');
});

async function open(session: StationSession) {
  const view = await render(
    <LangContext.Provider value="en">
      <StationSessionProvider session={session}>
        <StationScreen onExit={() => {}} />
      </StationSessionProvider>
    </LangContext.Provider>,
  );
  await act(() => session.whenIdle());
  return view;
}

function saved(storage: MemoryStorage): StationState {
  const back = deserializeStation(storage.data.get(STATION_KEY)!, STATION_CONTENT);
  if (!back.ok) throw new Error(back.error);
  return back.state;
}

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const shown = (testID: string) => screen.queryByTestId(testID) !== null;
const headingIsShift = (n: number) =>
  expect(screen.getByTestId('station-heading')).toHaveTextContent(`${t('station.shift', { n, total: SHIFTS })} · ${t('station.tier', { n: 1 })}`);

describe('whole station campaigns', () => {
  it('from an empty slot, only ending shifts: the campaign is lost, and New run starts shift 1', async () => {
    jest.useFakeTimers();
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });
    const storage = stationStorage();
    const session = makeStationSession(storage);
    await open(session);
    headingIsShift(1);

    let shifts = 0;
    while (!shown('station-end') && shifts < SHIFTS) {
      await wait(END_SHIFT_ARM_MS);
      await press('station-end-shift');
      shifts++;
      expect(shown('station-shift')).toBe(true);
      // The first press (once armed) shows the whole report, the second one moves on.
      await wait(CONTINUE_ARM_MS);
      await press('station-continue');
      expect(shown('station-summary')).toBe(true);
      await wait(CONTINUE_ARM_MS);
      await press('station-continue');
      expect(shown('station-shift')).toBe(false);
    }

    expect(shown('station-end')).toBe(true);
    expect(shifts).toBeGreaterThan(1);
    expect(screen.getByTestId('station-heading')).toHaveTextContent(t('station.end.lost'));
    expect(saved(storage)).toMatchObject({ seed: 'FRESH1', phase: 'ended', result: 'lost', shift: shifts });

    await wait(END_ARM_MS);
    await press('station-new-run');
    await act(() => session.whenIdle());
    expect(shown('station-plan')).toBe(true);
    headingIsShift(1);
    expect(saved(storage)).toMatchObject({ seed: 'FRESH2', phase: 'plan', shift: 1 });
  }, 30_000);

  it('assigning crew and building a module, then surviving the shift, is saved and resumed', async () => {
    // Real time: the order guard, the build sheet's arm and the report's arm all wait as they would in the app.
    const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms + 30)));
    const storage = stationStorage();
    const newSession = () => createStationSession({ content: STATION_CONTENT, storage, newSeed: () => 'PATH1' });
    const session = newSession();
    const view = await open(session);
    const ordersLeft = (n: number) => expect(within(screen.getByTestId('station-rail')).getByText(t('station.orders', { n }))).toBeTruthy();
    ordersLeft(ORDERS_PER_SHIFT);

    // Assign the first crew member offered to the greenhouse (slot 3), once the plan's arrival guard is over.
    await wait(ORDER_GUARD_MS);
    await press('station-slot-3');
    const assign = screen.getAllByTestId(/^station-order-\d+$/).find((el) => String(el.props.accessibilityLabel).startsWith(t('station.order.assign')));
    await fireEvent.press(assign!);
    ordersLeft(ORDERS_PER_SHIFT - 1);
    expect(saved(storage).crew.filter((c) => c.slot === 3)).toHaveLength(1);

    // Build the first module that can be paid in the first empty slot.
    await press('station-slot-5');
    expect(shown('station-build')).toBe(true);
    await wait(Math.max(BUILD_ARM_MS, ORDER_GUARD_MS));
    const module = screen.getAllByTestId(/^station-build-[a-zA-Z]+$/).find((el) => el.props.accessibilityState?.disabled === false);
    await fireEvent.press(module!);
    expect(saved(storage).slots[5]).not.toBeNull();
    // The sheet slides out; until it is gone the plan behind it is not readable.
    await wait(ORDER_GUARD_MS);
    expect(shown('station-build')).toBe(false);
    ordersLeft(ORDERS_PER_SHIFT - 2);

    await press('station-end-shift');
    await wait(CONTINUE_ARM_MS);
    await press('station-continue');
    await wait(CONTINUE_ARM_MS);
    await press('station-continue');
    expect(shown('station-end')).toBe(false);
    headingIsShift(2);
    ordersLeft(ORDERS_PER_SHIFT);
    await act(() => session.whenIdle());
    const after = saved(storage);
    expect(after).toMatchObject({ seed: 'PATH1', phase: 'plan', shift: 2, result: null });
    expect(after.slots[5]).not.toBeNull();
    expect(after.crew.filter((c) => c.slot === 3)).toHaveLength(1);

    // Leaving and coming back (a new process): the same plan.
    await act(async () => view.unmount());
    await open(newSession());
    headingIsShift(2);
  }, 30_000);
});

// The Jest twin of the Maestro flow .maestro/smoke-station.yaml: the same taps, by the same testIDs, on the whole app.
// The device flow starts a campaign with a random seed, so the taps must hold for any seed: a few are played here.
describe('station smoke path (twin of the Maestro flow)', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    mockAnimations();
    jest.spyOn(Localization, 'getLocales').mockReturnValue([{ languageCode: 'en' }] as never);
    await AsyncStorage.clear();
  });

  const wait = (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  /** A Maestro tap with retryTapIfNoChange: when the first press changed nothing (a guard), wait it out and press again. */
  async function tapRetrying(target: string | (() => ReturnType<typeof screen.getByTestId>), armMs: number) {
    const tap = () => fireEvent.press(typeof target === 'string' ? screen.getByTestId(target) : target());
    const before = JSON.stringify(screen.toJSON());
    await tap();
    await flush();
    if (JSON.stringify(screen.toJSON()) !== before) return 'first';
    await wait(armMs);
    await tap();
    await flush();
    return 'retried';
  }

  it.each(['SMOKEST1', 'K7Q2ZP', 'AAAAAA'])('hub, one order, End shift, Continue twice, the hub, shift 2 again (seed %s)', async (seed) => {
    const storage = stationStorage();
    const station = createStationSession({ content: STATION_CONTENT, storage, newSeed: () => seed });
    await render(<AppShell session={makeSession(memoryStorage())} station={station} />);
    await flush();

    // Hub: the Station card, then Play.
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    await press('game-simulator');
    await press('hub-play');
    await flush();
    expect(await screen.findByTestId('station-screen')).toBeTruthy();
    await act(() => station.whenIdle());
    expect(shown('station-plan')).toBe(true);
    headingIsShift(1);

    // The greenhouse (slot 3) and the first enabled order of the rail (Maestro: id "station-order-\d+", enabled, index 0).
    await press('station-slot-3');
    expect(shown('station-selected')).toBe(true);
    const order = () => {
      const el = screen.getAllByTestId(/^station-order-\d+$/).find((e) => e.props.accessibilityState?.disabled !== true);
      if (!el) throw new Error('no enabled order');
      return el;
    };
    // Pressed at once: the plan's arrival guard drops it, the retry (retryTapIfNoChange) lands.
    expect(await tapRetrying(order, ORDER_GUARD_MS)).toBe('retried');
    await act(() => station.whenIdle());
    expect(saved(storage).orders).toBe(ORDERS_PER_SHIFT - 1);

    // End shift: the order's retry already waited out its arrival arm (both count from the plan's arrival), so the
    // first press lands; the flow keeps retryTapIfNoChange for a device where it would not.
    expect(END_SHIFT_ARM_MS).toBeLessThanOrEqual(ORDER_GUARD_MS);
    expect(await tapRetrying('station-end-shift', END_SHIFT_ARM_MS)).toBe('first');
    expect(shown('station-shift')).toBe(true);
    // Continue twice, each right after the report or the rest arrived: the arm drops the first press of each.
    expect(await tapRetrying('station-continue', CONTINUE_ARM_MS)).toBe('retried');
    expect(shown('station-summary')).toBe(true);
    expect(await tapRetrying('station-continue', CONTINUE_ARM_MS)).toBe('retried');
    expect(shown('station-shift')).toBe(false);
    expect(shown('station-plan')).toBe(true);
    headingIsShift(2);

    // Games, in the Settings sheet: back on the hub, the Station card still chosen.
    await press('hud-settings');
    await press('station-games');
    await flush();
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    expect(shown('station-screen')).toBe(false);
    expect(screen.getByTestId('game-simulator').props.accessibilityState).toMatchObject({ checked: true });

    // Play again: the save brings back shift 2.
    await press('hub-play');
    await flush();
    await act(() => station.whenIdle());
    expect(shown('station-plan')).toBe(true);
    headingIsShift(2);
    expect(saved(storage)).toMatchObject({ seed, phase: 'plan', shift: 2, result: null });
  });
});
