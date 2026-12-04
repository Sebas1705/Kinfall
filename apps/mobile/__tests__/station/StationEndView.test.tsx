// The campaign's end screen over a real session and an in-memory slot: the result as the heading, the score and the
// cause, the score terms in the Details sheet; New run, Games and Android back all ignored for END_ARM_MS (the
// report's Continue may have sat under New run or Games, and the report's back is Continue); the new plan's End shift
// waiting after New run; Games and back leaving with the save untouched, a won campaign, a language change and the
// fallback layout.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { buildStationEndModel } from '@kinfall/core/models/station';
import { setLang, t, type Lang } from '@kinfall/core/platform/i18n';
import { deserializeStation, serializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { fixtureState } from '@kinfall/core/station/fixtures';
import type { StationState } from '@kinfall/core/station/state';
import { AccessibilityInfo, BackHandler, Dimensions, StyleSheet } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests, setAppReduceMotion } from '../../src/platform/motionSetting';
import { END_SHIFT_ARM_MS } from '../../src/screens/station/planMetrics';
import { CONTINUE_ARM_MS } from '../../src/screens/station/shiftMetrics';
import { END_ARM_MS } from '../../src/screens/station/StationEndView';
import { StationScreen } from '../../src/screens/station/StationScreen';
import type { StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import { doubleTap } from '../../test-support/press';
import type { MemoryStorage } from '../../test-support/runFixtures';
import { endedState, endedStorage, ENDINGS, makeStationSession, STATION_KEY, stationStorage, type Ending } from '../../test-support/stationFixtures';

type BackFn = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackFn[];
let focus: jest.SpiedFunction<typeof AccessibilityInfo.sendAccessibilityEvent>;

/** Android back as BackHandler dispatches it: the latest handler first, until one handles it. True when handled. */
async function pressBack(): Promise<boolean> {
  let handled = false;
  await act(async () => {
    for (const h of [...backHandlers].reverse()) {
      if (h({} as Parameters<BackFn>[0])) {
        handled = true;
        return;
      }
    }
  });
  return handled;
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

const windowOf = (fontScale: number) => ({ width: 360, height: 640, scale: 2.625, fontScale });

beforeEach(() => {
  setLang('en');
  jest.useFakeTimers();
  resetMotionSettingForTests();
  // No slide: a closed sheet is gone at once.
  setAppReduceMotion(true);
  // A phone in portrait at 100% text: the console layout (the Jest default has fontScale 2, the fallback).
  jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(1));
  focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
  focus.mockClear();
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

function tree(session: StationSession, lang: Lang, onExit: () => void) {
  return (
    <LangContext.Provider value={lang}>
      <StationSessionProvider session={session}>
        <StationScreen onExit={onExit} />
      </StationSessionProvider>
    </LangContext.Provider>
  );
}

interface Rig {
  storage: MemoryStorage;
  session: StationSession;
  onExit: jest.Mock;
  rerender: (lang: Lang) => Promise<void>;
  unmount: () => Promise<void>;
}

/** The station route over `storage`, once its slot is open. */
async function renderOver(storage: MemoryStorage, session: StationSession = makeStationSession(storage)): Promise<Rig> {
  const onExit = jest.fn();
  const view = await render(tree(session, 'en', onExit));
  await act(() => session.whenIdle());
  return {
    storage,
    session,
    onExit,
    rerender: async (lang) => {
      setLang(lang);
      await view.rerender(tree(session, lang, onExit));
    },
    unmount: async () => {
      await act(async () => view.unmount());
    },
  };
}

const renderEnd = (ending: Ending = 'crew') => renderOver(endedStorage(ending));

type Node = { children?: Array<Node | string> };
const textOf = (e: Node | string): string => (typeof e === 'string' ? e : (e.children ?? []).map(textOf).join(''));
const textIn = (testID: string): string => textOf(screen.getByTestId(testID) as unknown as Node);
const savedState = (storage: MemoryStorage): StationState => {
  const back = deserializeStation(storage.data.get(STATION_KEY)!, STATION_CONTENT);
  if (!back.ok) throw new Error(back.error);
  return back.state;
};
const savedSeed = (storage: MemoryStorage): string => savedState(storage).seed;
const newRun = () => screen.getByTestId('station-new-run');

function expectButton(testID: string, label: string) {
  const el = screen.getByTestId(testID);
  expect(el.props.accessibilityRole).toBe('button');
  expect(el.props.accessibilityState).toMatchObject({ disabled: false });
  expect(within(el).getByText(label)).toBeTruthy();
  const style = StyleSheet.flatten(el.props.style) as { minHeight?: number; minWidth?: number };
  expect(Number(style.minHeight)).toBeGreaterThanOrEqual(48);
  expect(Number(style.minWidth)).toBeGreaterThanOrEqual(48);
}

describe('station end screen', () => {
  it('shows title, cause and score, and the terms add up to it', async () => {
    const { session } = await renderEnd('crew');
    const model = session.getSnapshot().end!;
    expect(session.getSnapshot().view).toBe('end');
    expect(screen.getByTestId('station-end')).toBeTruthy();
    const heading = screen.getByTestId('station-heading');
    expect(heading.props.accessibilityRole).toBe('header');
    expect(heading).toHaveTextContent(t('station.end.lost'));
    // The screen reader starts at the result.
    expect(focus.mock.calls.filter((c) => c[1] === 'focus')).toHaveLength(1);
    const plate = screen.getByTestId('station-end-score');
    expect(plate.props.accessible).toBe(true);
    expect(plate.props.accessibilityLabel).toBe(`${t('station.score.title')}: ${model.score}`);
    expect(within(plate).getByText(String(model.score))).toBeTruthy();
    expect(screen.getByTestId('station-end-cause')).toHaveTextContent(t('station.end.cause.crew'));
    expectButton('station-new-run', t('station.end.again'));
    expectButton('station-end-games', t('hub.games'));
    // The terms are in the Details sheet, with their total.
    expect(screen.queryByTestId('station-score-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('station-details'));
    expect(screen.getByTestId('station-score-sheet-title')).toHaveTextContent(t('station.score.title'));
    expect(model.lines).toHaveLength(4);
    const points = model.lines.map((l, i) => {
      expect(textIn(`station-end-line-${i}`)).toBe(l.label);
      return Number(/= (\d+)$/.exec(l.label)![1]);
    });
    expect(points.reduce((a, b) => a + b, 0)).toBe(model.score);
    expect(textIn('station-end-total')).toBe(t('station.score.total', { points: model.score }));
    // Back closes the sheet and stays on the end screen.
    await advance(END_ARM_MS);
    await pressBack();
    expect(screen.queryByTestId('station-score-sheet')).toBeNull();
    expect(screen.getByTestId('station-end')).toBeTruthy();
  });

  it.each(ENDINGS)('names the cause of the ending %s', async (ending) => {
    const { session } = await renderEnd(ending);
    const model = buildStationEndModel(endedState(ending), STATION_CONTENT);
    expect(session.getSnapshot().end).toEqual(model);
    expect(screen.getByTestId('station-end-cause')).toHaveTextContent(t(`station.end.cause.${ending}`));
    expect(screen.getByTestId('station-heading')).toHaveTextContent(t(ending === 'won' ? 'station.end.won' : 'station.end.lost'));
  });

  it('New run within END_ARM_MS does nothing, after it starts one campaign even when pressed twice', async () => {
    expect(END_ARM_MS).toBe(500);
    const { session, storage } = await renderEnd('crew');
    const abandon = jest.spyOn(session, 'abandon');
    const seed = savedSeed(storage);
    await fireEvent.press(newRun());
    await advance(END_ARM_MS - 1);
    await fireEvent.press(newRun());
    expect(abandon).not.toHaveBeenCalled();
    expect(session.getSnapshot().view).toBe('end');
    expect(savedSeed(storage)).toBe(seed);
    await advance(1);
    await doubleTap(newRun());
    await act(() => session.whenIdle());
    expect(abandon).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().view).toBe('station');
    expect(session.getSnapshot().station!.shift).toBe(1);
    // One campaign: only the first fresh seed was used.
    expect(savedSeed(storage)).toBe('FRESH1');
    expect(screen.getByTestId('station-plan')).toBeTruthy();
    expect(screen.queryByTestId('station-end')).toBeNull();
  });

  it('the double tap carried over from Continue starts nothing and leaves nothing', async () => {
    // A campaign lost by playing (every crew member leaves during the shift): the report, then its end.
    const doomed = fixtureState('crewlost');
    for (const c of doomed.crew) c.morale = 0;
    const storage = stationStorage();
    storage.data.set(STATION_KEY, serializeStation(doomed));
    const { session, onExit } = await renderOver(storage);
    await advance(END_SHIFT_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-end-shift'));
    await advance(CONTINUE_ARM_MS);
    // Reduced motion: the report is complete, one press moves on.
    await fireEvent.press(screen.getByTestId('station-continue'));
    expect(session.getSnapshot().view).toBe('end');
    const seed = savedSeed(storage);
    // The second tap lands on New run, or the second back press arrives: both are swallowed.
    await fireEvent.press(newRun());
    expect(await pressBack()).toBe(true);
    await advance(END_ARM_MS - 1);
    await fireEvent.press(newRun());
    expect(await pressBack()).toBe(true);
    expect(session.getSnapshot().view).toBe('end');
    expect(savedSeed(storage)).toBe(seed);
    expect(onExit).not.toHaveBeenCalled();
    await advance(1);
    expect(await pressBack()).toBe(true);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  // 150%: the end screen is a console while the report and the plan are in the fallback; 200%: all are in the fallback.
  // There Continue may sit over Games, and New run over End shift.
  it.each([1, 1.5, 2])('at %s text, Continue then Games and New run then End shift: the second tap does nothing', async (fontScale) => {
    jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(fontScale));
    const doomed = fixtureState('crewlost');
    for (const c of doomed.crew) c.morale = 0;
    const storage = stationStorage();
    storage.data.set(STATION_KEY, serializeStation(doomed));
    const { session, onExit } = await renderOver(storage);
    await advance(END_SHIFT_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-end-shift'));
    await advance(CONTINUE_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-continue'));
    expect(session.getSnapshot().view).toBe('end');
    const games = () => screen.getByTestId('station-end-games');
    await fireEvent.press(games());
    await advance(END_ARM_MS - 1);
    await fireEvent.press(games());
    expect(onExit).not.toHaveBeenCalled();
    await advance(1);
    await fireEvent.press(games());
    expect(onExit).toHaveBeenCalledTimes(1);

    await fireEvent.press(newRun());
    expect(session.getSnapshot().view).toBe('station');
    const endShift = () => screen.getByTestId('station-end-shift');
    await fireEvent.press(endShift());
    await advance(END_SHIFT_ARM_MS - 1);
    await fireEvent.press(endShift());
    expect(session.getSnapshot().view).toBe('station');
    await act(() => session.whenIdle());
    expect(savedState(storage)).toMatchObject({ seed: 'FRESH1', shift: 1, phase: 'plan' });
    await advance(1);
    await fireEvent.press(endShift());
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('Games and back leave, and re-opening shows the same end', async () => {
    const first = await renderEnd('crew');
    const model = first.session.getSnapshot().end!;
    const save = first.storage.data.get(STATION_KEY);
    await advance(END_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-end-games'));
    expect(first.onExit).toHaveBeenCalledTimes(1);
    expect(await pressBack()).toBe(true);
    expect(first.onExit).toHaveBeenCalledTimes(2);
    await first.unmount();
    expect(backHandlers).toHaveLength(0);
    expect(first.storage.data.get(STATION_KEY)).toBe(save);
    // The same session visited again, and a new one over the same slot (after a process death).
    for (const session of [first.session, makeStationSession(first.storage)]) {
      const again = await renderOver(first.storage, session);
      expect(again.session.getSnapshot().end).toEqual(model);
      expect(screen.getByTestId('station-heading')).toHaveTextContent(model.title);
      expect(screen.getByTestId('station-end-score').props.accessibilityLabel).toBe(`${t('station.score.title')}: ${model.score}`);
      // A new visit arms again.
      await fireEvent.press(newRun());
      expect(again.session.getSnapshot().view).toBe('end');
      await again.unmount();
    }
    expect(first.storage.data.get(STATION_KEY)).toBe(save);
  });

  it('a hand-built won state shows the win', async () => {
    const { session } = await renderEnd('won');
    const model = session.getSnapshot().end!;
    expect(model.result).toBe('won');
    expect(screen.getByTestId('station-heading')).toHaveTextContent('The station endures');
    expect(screen.getByTestId('station-end-cause')).toHaveTextContent('Every shift survived.');
    expect(within(screen.getByTestId('station-end-score')).getByText(String(model.score))).toBeTruthy();
    await advance(END_ARM_MS);
    await fireEvent.press(newRun());
    expect(session.getSnapshot().view).toBe('station');
  });

  it('a language change re-labels the end screen', async () => {
    const { session, rerender } = await renderEnd('tier');
    const arrival = session.getSnapshot().arrival;
    const score = session.getSnapshot().end!.score;
    await advance(END_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-details'));
    await rerender('es');
    expect(screen.getByTestId('station-heading', { includeHiddenElements: true })).toHaveTextContent('La estación está perdida');
    expect(screen.getByTestId('station-end-cause', { includeHiddenElements: true })).toHaveTextContent('Se acabaron los turnos sin que el casco llegara al nivel 3.');
    expect(screen.getByTestId('station-end-score', { includeHiddenElements: true }).props.accessibilityLabel).toBe(`Puntuación: ${score}`);
    expect(screen.getByTestId('station-score-sheet-title')).toHaveTextContent('Puntuación');
    expect(textIn('station-end-line-0')).toMatch(/^Turnos superados: /);
    expect(textIn('station-end-total')).toBe(`Total: ${score}`);
    expect(screen.getByTestId('station-details', { includeHiddenElements: true }).props.accessibilityLabel).toBe('Detalles');
    await fireEvent.press(screen.getByTestId('station-score-sheet-close'));
    expect(within(newRun()).getByText('Nueva partida')).toBeTruthy();
    expect(within(screen.getByTestId('station-end-games')).getByText('Juegos')).toBeTruthy();
    // A redraw: not a new arrival, and no new wait before New run.
    expect(session.getSnapshot().arrival).toBe(arrival);
    await fireEvent.press(newRun());
    expect(session.getSnapshot().view).toBe('station');
  });

  it('the plan behind an open sheet is hidden from readers; Settings holds the language and no second way out', async () => {
    await renderEnd('air');
    await fireEvent.press(screen.getByTestId('hud-settings'));
    expect(screen.getByTestId('settings-sheet')).toBeTruthy();
    expect(screen.queryByTestId('station-new-run')).toBeNull();
    expect(screen.getByTestId('station-new-run', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('station-games', { includeHiddenElements: true })).toBeNull();
    await advance(END_ARM_MS);
    await pressBack();
    expect(screen.queryByTestId('settings-sheet')).toBeNull();
    expect(screen.getByTestId('station-new-run')).toBeTruthy();
  });

  it('draws the end in the fallback layout too (200% text), in Spanish', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(2));
    const { session, rerender } = await renderEnd('won');
    await rerender('es');
    expect(screen.queryByTestId('station-end-primary-scroll')).toBeNull();
    expect(screen.getByTestId('station-end-cause')).toHaveTextContent('Has sobrevivido a todos los turnos.');
    // Nothing is cut at large text.
    expect(screen.getByTestId('station-end-cause').props.numberOfLines).toBeUndefined();
    await advance(END_ARM_MS);
    await fireEvent.press(newRun());
    expect(session.getSnapshot().view).toBe('station');
  });

  it('a result the HUD has to cut is written out in full in the primary region, once for readers', async () => {
    // At 100% the heading is whole, so nothing repeats it.
    const whole = await renderEnd('tier');
    expect(screen.queryByTestId('station-end-title', { includeHiddenElements: true })).toBeNull();
    await whole.unmount();
    // A console where Details and Settings leave too little room: 360x640 at 150%, and the fallback at 200%.
    for (const fontScale of [1.5, 2]) {
      jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(fontScale));
      const big = await renderEnd('tier');
      await big.rerender('es');
      expect(screen.queryByTestId('station-end-primary-scroll') !== null).toBe(fontScale === 1.5);
      expect(screen.queryByTestId('station-end-title')).toBeNull();
      const title = screen.getByTestId('station-end-title', { includeHiddenElements: true });
      expect(textOf(title as unknown as Node)).toBe('La estación está perdida');
      // The heading's accessible name is already the whole result.
      expect(title.props.importantForAccessibility).toBe('no');
      await big.unmount();
      setLang('en');
    }
  });

  it('a failed write shows the save warning over the end', async () => {
    const { session, storage } = await renderEnd('air');
    storage.failNext = [new Error('disk full')];
    await advance(END_ARM_MS);
    await fireEvent.press(newRun());
    await act(() => session.whenIdle());
    expect(screen.getByTestId('station-save-warning')).toBeTruthy();
  });

  it('unmounting before New run arms leaves no timer', async () => {
    const { unmount } = await renderEnd('air');
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    await unmount();
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });
});
