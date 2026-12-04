// Whole campaigns through the station route, from an empty save slot and with seeded campaigns: only testIDs are
// pressed, as a player (or a Maestro flow) would. The first one does nothing but end shifts until the campaign is
// over and starts a new run; the second assigns crew, builds a module, survives the shift and resumes it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { setLang, t } from '@kinfall/core/platform/i18n';
import { deserializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { ORDERS_PER_SHIFT, type StationState } from '@kinfall/core/station/state';
import { AccessibilityInfo, Dimensions } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests } from '../../src/platform/motionSetting';
import { BUILD_ARM_MS } from '../../src/screens/station/BuildSheet';
import { END_SHIFT_ARM_MS } from '../../src/screens/station/planMetrics';
import { CONTINUE_ARM_MS } from '../../src/screens/station/shiftMetrics';
import { END_ARM_MS } from '../../src/screens/station/StationEndView';
import { StationScreen } from '../../src/screens/station/StationScreen';
import { createStationSession, ORDER_GUARD_MS, type StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import type { MemoryStorage } from '../../test-support/runFixtures';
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

    // Assign the first crew member offered to the greenhouse (slot 3).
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
