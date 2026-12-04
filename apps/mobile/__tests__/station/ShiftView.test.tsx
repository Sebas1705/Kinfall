// The shift report over a real session and an in-memory slot, with fake timers: the ticks appear one every TICK_MS,
// then the summary (announced once, in a polite live region on Android and spoken on iOS); Continue (and Android
// back) shows the rest during the animation and moves to the next plan after it, but only once CONTINUE_ARM_MS have
// passed since the report arrived (a double tap on End shift lands on Continue). Reduced motion shows everything at
// once; a language change redraws without replaying or announcing again; nothing is left running after unmount.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { setLang, t, type Lang } from '@kinfall/core/platform/i18n';
import { serializeStation } from '@kinfall/core/station/codec';
import { fixtureState, type Fixture } from '@kinfall/core/station/fixtures';
import type { StationState } from '@kinfall/core/station/state';
import { AccessibilityInfo, BackHandler, Dimensions, Platform } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests, setAppReduceMotion } from '../../src/platform/motionSetting';
import { END_SHIFT_ARM_MS } from '../../src/screens/station/planMetrics';
import { ANNOUNCE_MS, CONTINUE_ARM_MS, TICK_MS, summaryText } from '../../src/screens/station/shiftMetrics';
import { StationScreen } from '../../src/screens/station/StationScreen';
import type { StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import { makeStationSession, STATION_KEY, stationStorage } from '../../test-support/stationFixtures';

type BackFn = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackFn[];
let reduceMotion: boolean;

/** Android back as BackHandler dispatches it: the latest handler first, until one handles it. */
async function pressBack() {
  await act(async () => {
    for (const h of [...backHandlers].reverse()) if (h({} as Parameters<BackFn>[0])) return;
  });
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  setLang('en');
  jest.useFakeTimers();
  reduceMotion = false;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(reduceMotion));
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  // A phone in portrait at 100% text: the console layout (the Jest default has fontScale 2, the fallback).
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 1 });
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

function tree(session: StationSession, lang: Lang, onExit: () => void = () => {}) {
  return (
    <LangContext.Provider value={lang}>
      <StationSessionProvider session={session}>
        <StationScreen onExit={onExit} />
      </StationSessionProvider>
    </LangContext.Provider>
  );
}

interface Rig {
  session: StationSession;
  onExit: jest.Mock;
  rerender: (lang: Lang) => Promise<void>;
  unmount: () => void;
}

/** The station route over `fixture`'s plan (or a slot holding `state`), then End shift pressed: the report has just arrived. */
async function renderReport(fixture: Fixture = 'fresh', state?: StationState): Promise<Rig> {
  const storage = stationStorage(fixture);
  if (state) storage.data.set(STATION_KEY, serializeStation(state));
  const session = makeStationSession(storage);
  const onExit = jest.fn();
  const view = await render(tree(session, 'en', onExit));
  await act(() => session.whenIdle());
  await advance(END_SHIFT_ARM_MS);
  await fireEvent.press(screen.getByTestId('station-end-shift'));
  expect(session.getSnapshot().view).toBe('shift');
  return {
    session,
    onExit,
    rerender: async (lang) => {
      setLang(lang);
      await view.rerender(tree(session, lang, onExit));
    },
    unmount: () => view.unmount(),
  };
}

const ticksShown = () => screen.queryAllByTestId(/^station-tick-\d+$/).length;
const summary = () => screen.queryByTestId('station-summary');
const live = () => screen.getByTestId('station-summary-live');
const press = () => fireEvent.press(screen.getByTestId('station-continue'));

describe('station shift report', () => {
  it('ticks appear one every TICK_MS and the summary after the sixth', async () => {
    const { session } = await renderReport();
    const model = session.getSnapshot().shift!;
    expect(model.ticks).toHaveLength(6);
    expect(screen.getByTestId('station-shift')).toBeTruthy();
    expect(screen.getByTestId('station-heading')).toHaveTextContent(t('station.report.title', { n: model.shift }));
    expect(ticksShown()).toBe(0);
    // No busy state on the ticks, ever: React Native's Android view manager adds "busy" to the content description
    // and never takes it out once busy turns false (seen on the emulator: the finished report's ticks still said "busy").
    expect(screen.getByTestId('station-ticks').props.accessibilityState?.busy).toBeUndefined();
    for (let n = 1; n <= 6; n++) {
      await advance(TICK_MS - 1);
      expect(ticksShown()).toBe(n - 1);
      expect(summary()).toBeNull();
      await advance(1);
      expect(ticksShown()).toBe(n);
      const tick = screen.getByTestId(`station-tick-${n}`);
      expect(within(tick).getByText(t('station.tick', { n }), { exact: false })).toBeTruthy();
      expect(within(tick).getByText(model.ticks[n - 1]!.lines[0]!)).toBeTruthy();
    }
    expect(summary()).toBeTruthy();
    expect(summary()!.props.accessibilityLabel).toBe(summaryText(model));
    expect(screen.getByTestId('station-ticks').props.accessibilityState?.busy).toBeUndefined();
    // Nothing more happens by itself.
    await advance(10 * TICK_MS);
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('Continue during the animation shows the rest, pressed again moves to the next plan', async () => {
    const { session } = await renderReport();
    await advance(CONTINUE_ARM_MS);
    expect(ticksShown()).toBe(1);
    await press();
    expect(ticksShown()).toBe(6);
    expect(summary()).toBeTruthy();
    expect(session.getSnapshot().view).toBe('shift');
    // A second tap of the same double tap does not skip the summary it just showed.
    await press();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(CONTINUE_ARM_MS);
    await press();
    expect(session.getSnapshot().view).toBe('station');
    expect(session.getSnapshot().station!.shift).toBe(2);
    expect(screen.getByTestId('station-plan')).toBeTruthy();
    expect(screen.queryByTestId('station-shift')).toBeNull();
  });

  it('a press within CONTINUE_ARM_MS of arriving does nothing', async () => {
    const { session } = await renderReport();
    // The second tap of a double tap on End shift lands on Continue.
    await press();
    expect(ticksShown()).toBe(0);
    await advance(CONTINUE_ARM_MS - 1);
    await press();
    expect(ticksShown()).toBe(1);
    expect(summary()).toBeNull();
    await advance(1);
    await press();
    expect(ticksShown()).toBe(6);
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('arms again when the ticks finish by themselves: a press meant to skip them does not leave the report', async () => {
    const { session } = await renderReport();
    // The arrival's arm is long over by the sixth tick.
    expect(6 * TICK_MS).toBeGreaterThan(CONTINUE_ARM_MS);
    await advance(6 * TICK_MS);
    expect(summary()).toBeTruthy();
    await press();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(CONTINUE_ARM_MS - 1);
    await pressBack();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(1);
    await press();
    expect(session.getSnapshot().view).toBe('station');
  });

  it('reduced motion shows all at once', async () => {
    reduceMotion = true;
    const { session } = await renderReport();
    expect(ticksShown()).toBe(6);
    expect(summary()).toBeTruthy();
    expect(screen.getByTestId('station-ticks').props.accessibilityState?.busy).toBeUndefined();
    // Continue still waits for the arm, then moves on in one press.
    await press();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(CONTINUE_ARM_MS);
    await press();
    expect(session.getSnapshot().view).toBe('station');
  });

  it('the summary is announced once', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    speak.mockClear();
    const { session } = await renderReport('crewlost');
    const text = summaryText(session.getSnapshot().shift!);
    // Nothing per tick: the ticks are no live region, and nothing is spoken while they appear.
    expect(screen.getByTestId('station-ticks').props.accessibilityLiveRegion).toBeUndefined();
    expect(live().props.accessibilityLiveRegion).toBe('polite');
    for (let n = 1; n < 6; n++) {
      await advance(TICK_MS);
      expect(within(live()).queryByTestId('station-summary')).toBeNull();
    }
    expect(speak).not.toHaveBeenCalled();
    await advance(TICK_MS);
    // Android reads the live region when the whole summary enters it; iOS is told once.
    expect(within(live()).getByTestId('station-summary').props.accessibilityLabel).toBe(text);
    expect(speak.mock.calls).toEqual([[text]]);
    await advance(10 * TICK_MS);
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('back acts as Continue', async () => {
    const { session } = await renderReport();
    await pressBack();
    expect(ticksShown()).toBe(0);
    await advance(CONTINUE_ARM_MS);
    await pressBack();
    expect(ticksShown()).toBe(6);
    expect(session.getSnapshot().view).toBe('shift');
    await pressBack();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(CONTINUE_ARM_MS);
    await pressBack();
    expect(session.getSnapshot().view).toBe('station');
  });

  it('a language change redraws without replaying or re-announcing', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    speak.mockClear();
    const { session, rerender } = await renderReport();
    const arrival = session.getSnapshot().arrival;
    // Mid-animation: the ticks shown stay, in the new language, and the rest keep coming.
    await advance(3 * TICK_MS);
    expect(ticksShown()).toBe(3);
    await rerender('es');
    expect(ticksShown()).toBe(3);
    expect(within(screen.getByTestId('station-tick-1')).getByText('Ciclo 1', { exact: false })).toBeTruthy();
    await advance(3 * TICK_MS);
    expect(ticksShown()).toBe(6);
    // The summary arrived in Spanish and is announced in Spanish, once.
    const es = summaryText(session.getSnapshot().shift!);
    expect(within(live()).getByTestId('station-summary').props.accessibilityLabel).toBe(es);
    expect(speak.mock.calls).toEqual([[es]]);
    // After it: the summary is re-labelled outside the live region (Android) and not spoken again (iOS).
    await rerender('en');
    expect(ticksShown()).toBe(6);
    const en = summaryText(session.getSnapshot().shift!);
    expect(en).not.toBe(es);
    expect(within(live()).queryByTestId('station-summary')).toBeNull();
    expect(summary()!.props.accessibilityLabel).toBe(en);
    expect(screen.getByTestId('station-heading')).toHaveTextContent(t('station.report.title', { n: session.getSnapshot().shift!.shift }));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().arrival).toBe(arrival);
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('unmounting mid-animation leaves no timer', async () => {
    const { unmount } = await renderReport();
    await advance(TICK_MS + 1);
    expect(ticksShown()).toBe(1);
    // Fake timers also queue React's microtasks (ticks, not timers): run them so only timers are counted.
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    await act(async () => unmount());
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('Continue on a report that ends the campaign leaves for the end view without breaking the route', async () => {
    // Every crew member leaves during the shift: the campaign is lost.
    const doomed = fixtureState('crewlost');
    for (const c of doomed.crew) c.morale = 0;
    const { session } = await renderReport('crewlost', doomed);
    expect(session.getSnapshot().shift!.ended).toBe(true);
    await advance(CONTINUE_ARM_MS);
    await press();
    await press();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(CONTINUE_ARM_MS);
    await press();
    expect(session.getSnapshot().view).toBe('end');
    expect(screen.getByTestId('station-screen')).toBeTruthy();
    expect(screen.queryByTestId('station-shift')).toBeNull();
  });

  it('Continue and Settings are named 48 dp buttons; Games leaves and keeps the report for the session', async () => {
    const { session, onExit } = await renderReport();
    const go = screen.getByTestId('station-continue');
    expect(go.props.accessibilityRole).toBe('button');
    expect(within(go).getByText(t('station.continue'))).toBeTruthy();
    expect(go.props.accessibilityState).toMatchObject({ disabled: false });
    expect(go.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ minHeight: 48, minWidth: 48 })]));
    await fireEvent.press(screen.getByTestId('hud-settings'));
    // Back with the sheet open closes the sheet, not the report.
    await advance(CONTINUE_ARM_MS);
    await pressBack();
    expect(ticksShown()).toBeLessThan(6);
    // Let the sheet slide out.
    await advance(1000);
    await fireEvent.press(screen.getByTestId('hud-settings'));
    await fireEvent.press(screen.getByTestId('station-games'));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('draws the report in the fallback layout too (200% text), in Spanish', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 2 });
    const { session, rerender } = await renderReport('blackout');
    await rerender('es');
    await advance(CONTINUE_ARM_MS);
    await press();
    expect(ticksShown()).toBe(6);
    expect(screen.queryByTestId('station-summary-scroll')).toBeNull();
    expect(within(screen.getByTestId('station-tick-6')).getByText(/Sin energía/)).toBeTruthy();
    expect(summary()!.props.accessibilityLabel).toBe(summaryText(session.getSnapshot().shift!));
    expect(within(screen.getByTestId('station-continue')).getByText('Continuar')).toBeTruthy();
  });

  it('with the app switch on, the summary shows at once but enters the live region only after it was committed empty', async () => {
    setAppReduceMotion(true);
    const { session } = await renderReport();
    const text = summaryText(session.getSnapshot().shift!);
    expect(ticksShown()).toBe(6);
    // Shown once, outside the region, which is mounted empty (Android reads changes, not what a region is inserted with).
    expect(screen.getAllByTestId('station-summary')).toHaveLength(1);
    expect(summary()!.props.accessibilityLabel).toBe(text);
    expect(within(live()).queryByTestId('station-summary')).toBeNull();
    await advance(ANNOUNCE_MS - 1);
    expect(within(live()).queryByTestId('station-summary')).toBeNull();
    await advance(1);
    expect(within(live()).getByTestId('station-summary').props.accessibilityLabel).toBe(text);
    expect(screen.getAllByTestId('station-summary')).toHaveLength(1);
    // The arm is unchanged: still CONTINUE_ARM_MS from the arrival.
    await advance(CONTINUE_ARM_MS - ANNOUNCE_MS - 1);
    await press();
    expect(session.getSnapshot().view).toBe('shift');
    await advance(1);
    await press();
    expect(session.getSnapshot().view).toBe('station');
  });

  it('with the app switch on, unmounting before the summary enters the live region leaves no timer', async () => {
    setAppReduceMotion(true);
    const { unmount } = await renderReport();
    expect(within(live()).queryByTestId('station-summary')).toBeNull();
    await act(async () => unmount());
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a console/fallback flip after the summary was announced does not put it back into the live region empty-first or twice', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    speak.mockClear();
    setAppReduceMotion(true);
    await renderReport();
    await advance(ANNOUNCE_MS);
    expect(within(live()).getByTestId('station-summary')).toBeTruthy();
    for (const fontScale of [2, 1]) {
      await act(async () => {
        Dimensions.set({ window: { width: 360, height: 640, scale: 2.625, fontScale }, screen: { width: 360, height: 640, scale: 2.625, fontScale } });
      });
      expect(screen.getAllByTestId('station-summary')).toHaveLength(1);
    }
    await advance(1000);
    expect(speak).toHaveBeenCalledTimes(1);
  });
});
