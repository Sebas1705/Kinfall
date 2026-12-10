// The daily challenge on Android through the station route: the panel, codes, playing a day to its card, sharing it,
// and going back to a campaign that was not touched. Only testIDs are pressed, as a player would.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { setLang, t } from '@kinfall/core/platform/i18n';
import { STATION_ATTEMPTS_KEY, STATION_DAILY_KEY } from '@kinfall/core/platform/stationDaily';
import { AccessibilityInfo, BackHandler, Dimensions, Share } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests, setAppReduceMotion } from '../../src/platform/motionSetting';
import { END_SHIFT_ARM_MS } from '../../src/screens/station/planMetrics';
import { CONTINUE_ARM_MS } from '../../src/screens/station/shiftMetrics';
import { END_ARM_MS } from '../../src/screens/station/StationEndView';
import { StationScreen } from '../../src/screens/station/StationScreen';
import type { StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import type { MemoryStorage } from '../../test-support/runFixtures';
import { makeStationSession, STATION_KEY, stationStorage } from '../../test-support/stationFixtures';

const NOW = Date.UTC(2026, 11, 10, 12);
type BackFn = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackFn[];
let share: jest.SpiedFunction<typeof Share.share>;

beforeEach(() => {
  setLang('en');
  jest.useFakeTimers();
  resetMotionSettingForTests();
  setAppReduceMotion(true);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 1 });
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  share = jest.spyOn(Share, 'share').mockImplementation(() => Promise.resolve({ action: 'sharedAction', activityType: undefined }));
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
    backHandlers.push(handler);
    return { remove: () => void (backHandlers = backHandlers.filter((h) => h !== handler)) };
  });
});
afterEach(() => {
  resetMotionSettingForTests();
  jest.useRealTimers();
  jest.restoreAllMocks();
  setLang('en');
});

const wait = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

async function back(): Promise<void> {
  await act(async () => {
    for (const h of [...backHandlers].reverse()) if (h({} as Parameters<BackFn>[0])) return;
  });
}

async function open(storage: MemoryStorage = stationStorage()) {
  const clock = { now: NOW };
  const session: StationSession = makeStationSession(storage, clock);
  const onExit = jest.fn();
  await render(
    <LangContext.Provider value="en">
      <StationSessionProvider session={session}>
        <StationScreen onExit={onExit} />
      </StationSessionProvider>
    </LangContext.Provider>,
  );
  await act(() => session.whenIdle());
  return { storage, session, onExit, clock };
}

type Rig = Awaited<ReturnType<typeof open>>;
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const shown = (id: string) => screen.queryByTestId(id) !== null;
const idle = (session: StationSession) => act(() => session.whenIdle());

async function openPanel(session: StationSession) {
  await press('station-daily-open');
  await idle(session);
}

async function enterCode(session: StationSession, code: string) {
  await fireEvent.changeText(screen.getByTestId('station-daily-input'), code);
  await press('station-daily-code');
  await idle(session);
}

async function nextShift(rig: Rig) {
  await wait(END_SHIFT_ARM_MS);
  rig.clock.now += END_SHIFT_ARM_MS;
  await press('station-end-shift');
  await wait(CONTINUE_ARM_MS);
  await press('station-continue');
}

async function playOut(rig: Rig) {
  for (let i = 0; i < 12 && !shown('station-end'); i++) await nextShift(rig);
  await wait(END_ARM_MS);
}

describe('daily challenge', () => {
  it('opens from the campaign plan with today, and Android back returns to the same campaign', async () => {
    const rig = await open();
    const campaign = rig.storage.data.get(STATION_KEY);
    await openPanel(rig.session);
    expect(screen.getByTestId('station-daily-today')).toHaveTextContent('Today: 2026-12-10');
    expect(shown('station-daily-continue')).toBe(false);
    expect(shown('station-daily-last')).toBe(false);
    await back();
    await idle(rig.session);
    expect(shown('station-plan')).toBe(true);
    expect(rig.storage.data.get(STATION_KEY)).toBe(campaign);
    expect(rig.onExit).not.toHaveBeenCalled();
  });

  it('plays today to its card, shares it once, and tries again as attempt 2', async () => {
    const rig = await open();
    const campaign = rig.storage.data.get(STATION_KEY);
    await openPanel(rig.session);
    await press('station-daily-play');
    expect(screen.getByTestId('station-heading')).toHaveTextContent(/Daily · 2026-12-10/);
    expect(shown('station-abandon')).toBe(false);
    await playOut(rig);
    const card = rig.session.getSnapshot().end!.card!;
    expect(screen.getByTestId('station-daily-card')).toHaveTextContent(/Code: KF-S1-20261210/);
    expect(card).toContain('attempt 1');
    let release = () => {};
    share.mockImplementation(() => new Promise((done) => (release = () => done({ action: 'sharedAction', activityType: undefined }))));
    await press('station-daily-share');
    await press('station-daily-share');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ message: card });
    await act(async () => release());
    await press('station-new-run');
    expect(shown('station-plan')).toBe(true);
    await idle(rig.session);
    expect(JSON.parse(rig.storage.data.get(STATION_ATTEMPTS_KEY)!)).toEqual({ '2026-12-10': 2 });
    expect(rig.storage.data.get(STATION_KEY)).toBe(campaign);
  });

  it('continues an unfinished attempt, asks before replacing it, and takes a past code', async () => {
    const rig = await open();
    await openPanel(rig.session);
    await press('station-daily-play');
    await nextShift(rig);
    await press('station-daily-back');
    await idle(rig.session);
    await openPanel(rig.session);
    await press('station-daily-continue');
    expect(screen.getByTestId('station-heading')).toHaveTextContent(/Shift 2 of 12/);
    await press('station-daily-back');
    await idle(rig.session);
    await openPanel(rig.session);
    await press('station-daily-play');
    expect(shown('station-daily-confirm')).toBe(true);
    await back();
    expect(shown('station-daily-confirm')).toBe(false);
    await enterCode(rig.session, 'KF-S1-20261205');
    await wait(2000);
    await press('station-daily-confirm-yes');
    await idle(rig.session);
    expect(screen.getByTestId('station-heading')).toHaveTextContent(/Daily · 2026-12-05/);
  });

  it('says why a code is refused and changes nothing', async () => {
    const rig = await open();
    await openPanel(rig.session);
    for (const [code, key] of [
      ['hello', 'station.daily.code.format'],
      ['KF-S1-20261211', 'station.daily.code.future'],
      ['KF-S2-20261210', 'station.daily.code.version'],
    ] as const) {
      await enterCode(rig.session, code);
      expect(screen.getByTestId('station-daily-error')).toHaveTextContent(t(key));
    }
    expect(rig.storage.data.get(STATION_DAILY_KEY)).toBeUndefined();
    expect(shown('station-daily-panel')).toBe(true);
  });

  it('draws a repeated refusal anew, inside a live region that is already there, so it is spoken again', async () => {
    const rig = await open();
    await openPanel(rig.session);
    const region = screen.getByTestId('station-daily-message');
    expect(region.props.accessibilityLiveRegion).toBe('polite');
    expect(shown('station-daily-error')).toBe(false);
    await enterCode(rig.session, 'hello');
    const first = screen.getByTestId('station-daily-error');
    await enterCode(rig.session, 'hello');
    expect(screen.getByTestId('station-daily-error')).not.toBe(first);
  });

  it('warns for each slot on its own: the failed writes of one slot neither silence nor follow the other', async () => {
    const storage = stationStorage();
    const rig = await open(storage);
    const setItem = storage.setItem.bind(storage);
    storage.setItem = async () => {
      throw new Error('disk full');
    };
    await openPanel(rig.session);
    await press('station-daily-play');
    await idle(rig.session);
    expect(rig.session.getSnapshot().saveWarning).toBe('disk full');
    await press('station-daily-back');
    await idle(rig.session);
    expect(rig.session.getSnapshot().saveWarning).toBeNull();
    await wait(1000);
    rig.clock.now += 1000;
    await press('station-end-shift');
    await idle(rig.session);
    expect(rig.session.getSnapshot().saveWarning).toBe('disk full');
    storage.setItem = setItem;
  });

  it('leaves a damaged daily save as it is on the way back', async () => {
    const storage = stationStorage();
    storage.data.set(STATION_DAILY_KEY, 'junk');
    const rig = await open(storage);
    await openPanel(rig.session);
    await press('station-daily-play');
    expect(shown('station-corrupt')).toBe(true);
    await press('station-daily-back');
    await idle(rig.session);
    expect(shown('station-plan')).toBe(true);
    expect(storage.data.get(STATION_DAILY_KEY)).toBe('junk');
  });

  it('draws the panel and the end in the fallback layout (200% text) too', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 2 });
    const rig = await open();
    await openPanel(rig.session);
    expect(shown('station-daily-panel')).toBe(true);
    await press('station-daily-play');
    await playOut(rig);
    expect(shown('station-daily-card')).toBe(true);
    expect(shown('station-daily-share')).toBe(true);
    expect(shown('station-daily-back')).toBe(true);
  });
});
