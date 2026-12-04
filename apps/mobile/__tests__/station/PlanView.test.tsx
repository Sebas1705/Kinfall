// The station plan and corrupt screens over a real session and an in-memory slot: the grid's cells (spoken
// labels, states, marks), selecting and ordering from the rail, the Settings sheet (Games, Abandon campaign in
// two steps), Android back, the corrupt save's discard, the save warning and a language switch.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import { softBreaks } from '@kinfall/core/models/softBreaks';
import type { SlotAction } from '@kinfall/core/models/station';
import { setLang, t, type Lang } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { deserializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { ORDERS_PER_SHIFT } from '@kinfall/core/station/state';
import type { Fixture } from '@kinfall/core/station/fixtures';
import * as RN from 'react-native';
import { AccessibilityInfo, BackHandler, Dimensions, Platform, StyleSheet } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { resetMotionSettingForTests, setAppReduceMotion } from '../../src/platform/motionSetting';
import { END_SHIFT_ARM_MS } from '../../src/screens/station/planMetrics';
import { PlanView } from '../../src/screens/station/PlanView';
import { CONTINUE_ARM_MS } from '../../src/screens/station/shiftMetrics';
import { StationScreen } from '../../src/screens/station/StationScreen';
import { ORDER_GUARD_MS, type StationSession } from '../../src/station/session';
import { StationSessionProvider } from '../../src/station/useStationSession';
import { contrastRatio } from '../../src/theme';
import type { MemoryStorage } from '../../test-support/runFixtures';
import { makeStationSession, STATION_KEY, stationStorage, type TestClock } from '../../test-support/stationFixtures';
import { answerLater } from '../../test-utils/answerLater';

type BackFn = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackFn[];

/** Android back as BackHandler dispatches it: the latest handler first, until one handles it. */
async function pressBack() {
  await act(async () => {
    for (const h of [...backHandlers].reverse()) if (h({} as Parameters<BackFn>[0])) return;
  });
}

beforeEach(() => {
  setLang('en');
  // A phone in portrait at 100% text: the console layout (the Jest default has fontScale 2, the fallback).
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 1 });
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
    backHandlers.push(handler);
    return { remove: () => void (backHandlers = backHandlers.filter((h) => h !== handler)) };
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  setLang('en');
});

interface Rig {
  storage: MemoryStorage;
  session: StationSession;
  clock: TestClock;
  onExit: jest.Mock;
  rerender: (lang: Lang) => Promise<void>;
}

function tree(session: StationSession, lang: Lang, onExit: () => void) {
  return (
    <LangContext.Provider value={lang}>
      <StationSessionProvider session={session}>
        <StationScreen onExit={onExit} />
      </StationSessionProvider>
    </LangContext.Provider>
  );
}

/** The station route over a slot holding `fixture` (a fresh slot without one, or the raw text of `raw`). */
async function renderStation(fixture?: Fixture, raw?: string): Promise<Rig> {
  const storage = stationStorage(fixture);
  if (raw !== undefined) storage.data.set(STATION_KEY, raw);
  const clock = { now: 10_000 };
  const session = makeStationSession(storage, clock);
  const onExit = jest.fn();
  const view = await render(tree(session, 'en', onExit));
  await act(() => session.whenIdle());
  // The session's clock moves past the order guard the plan's arrival started.
  clock.now += ORDER_GUARD_MS;
  return {
    storage,
    session,
    clock,
    onExit,
    rerender: async (lang) => {
      setLang(lang);
      await view.rerender(tree(session, lang, onExit));
    },
  };
}

const cell = (slot: number) => screen.getByTestId(`station-slot-${slot}`);
const message = () => screen.getByTestId('station-message');
type TextNode = { children?: Array<TextNode | string> };
const textOf = (e: TextNode): string => (e.children ?? []).map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
/** The text the live message line shows ('' when the rail, and so the line, is not on screen). */
const messageText = () => {
  const m = screen.queryByTestId('station-message');
  return m ? textOf(m as unknown as TextNode) : '';
};
const actionsOf = (session: StationSession) => session.getSnapshot().actions;
/** Index (in the snapshot's actions, which the testIDs follow) of the first order matching `pick`. */
function indexOf(session: StationSession, pick: (a: SlotAction) => boolean): number {
  const i = actionsOf(session).findIndex(pick);
  if (i < 0) throw new Error('no such order');
  return i;
}

describe('station plan', () => {
  it('shows 20 cells with their spoken labels and states', async () => {
    const { session } = await renderStation('fresh');
    const model = session.getSnapshot().station!;
    expect(screen.getAllByTestId(/^station-slot-\d+$/)).toHaveLength(20);
    for (const c of model.slots) {
      const el = cell(c.slot);
      expect(el.props.accessibilityRole).toBe('button');
      expect(el.props.accessibilityLabel).toBe(c.label);
      expect(el.props.accessibilityState).toMatchObject({ disabled: c.state === 'locked', selected: false });
      // The visible face: the module's name (soft-hyphenated), or the word of an empty or locked slot.
      const name = c.moduleId ? t(`station.module.${c.moduleId}.name` as StationStringKey) : t(c.state === 'empty' ? 'station.grid.empty' : 'station.grid.locked');
      expect(within(el).getByText(softBreaks(name), { includeHiddenElements: true })).toBeTruthy();
    }
    expect(model.slots.filter((c) => c.state === 'locked').length).toBeGreaterThan(0);
    // The HUD names the shift and the tier.
    expect(screen.getByTestId('station-heading').props.children).toBe(`${t('station.shift', { n: 1, total: model.shiftsTotal })} · ${t('station.tier', { n: 1 })}`);
  });

  it('marks offline, damaged and short-of-crew cells as the web does', async () => {
    const { session } = await renderStation('late');
    for (const c of session.getSnapshot().station!.slots) {
      const mark = c.offline ? '×' : `${c.health! < 100 ? '!' : ''}${c.crew! < c.crewNeeded! ? '○' : ''}`;
      const shown = within(cell(c.slot)).queryByTestId(`station-slot-${c.slot}-mark`, { includeHiddenElements: true });
      if (mark) expect([c.slot, shown?.props.children]).toEqual([c.slot, mark]);
      else expect([c.slot, shown]).toEqual([c.slot, null]);
    }
  });

  it('a marked cell keeps its name below the mark (the emulator showed "!" over the "l" of "Soporte vital")', async () => {
    const { session } = await renderStation('late');
    const marked = session.getSnapshot().station!.slots.filter((c) => c.moduleId && (c.offline || c.health! < 100 || c.crew! < c.crewNeeded!));
    expect(marked.length).toBeGreaterThan(0);
    for (const c of marked) {
      const mark = StyleSheet.flatten(within(cell(c.slot)).getByTestId(`station-slot-${c.slot}-mark`, { includeHiddenElements: true }).props.style);
      const name = StyleSheet.flatten(within(cell(c.slot)).getByText(softBreaks(t(`station.module.${c.moduleId}.name` as StationStringKey)), { includeHiddenElements: true }).props.style);
      // The name is centred under a margin that clears the mark's line, so its first line starts below the mark.
      expect([c.slot, (name.marginTop as number | undefined) ?? 0]).toEqual([c.slot, (mark.top as number) + (mark.lineHeight as number)]);
    }
    // An unmarked cell keeps the whole height for its name.
    const plain = session.getSnapshot().station!.slots.find((c) => c.moduleId && !marked.includes(c))!;
    const word = StyleSheet.flatten(within(cell(plain.slot)).getByText(softBreaks(t(`station.module.${plain.moduleId}.name` as StationStringKey)), { includeHiddenElements: true }).props.style);
    expect(word.marginTop ?? 0).toBe(0);
  });

  it.each(['light', 'dark'] as const)(
    'a mark is backed by its frame body, selected or not, so it reads over a border line (%s)',
    async (scheme) => {
      // In 48 dp cells the mark lies on the frame's top border; the emulator showed it straddling the selected
      // plate's gold, purple and black lines at 360x640, text 130%.
      jest.spyOn(RN, 'useColorScheme').mockImplementation(() => scheme);
      const user = userEvent.setup();
      const { session } = await renderStation('late');
      const marked = session.getSnapshot().station!.slots.filter((c) => c.moduleId && (c.offline || c.health! < 100 || c.crew! < c.crewNeeded!));
      await user.press(cell(marked[0]!.slot));
      expect(session.getSnapshot().selected).toBe(marked[0]!.slot);
      const bodies = new Set<string>();
      for (const c of marked) {
        const body = StyleSheet.flatten(cell(c.slot).props.style).backgroundColor as string;
        const mark = StyleSheet.flatten(within(cell(c.slot)).getByTestId(`station-slot-${c.slot}-mark`, { includeHiddenElements: true }).props.style);
        expect([c.slot, mark.backgroundColor]).toEqual([c.slot, body]);
        expect(contrastRatio(mark.color as string, body)).toBeGreaterThanOrEqual(4.5);
        bodies.add(body);
      }
      // The selected plate and the plain buttons both appear (their bodies differ).
      expect(bodies.size).toBe(2);
    },
  );

  it('locked cells do nothing when pressed', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    const before = session.getSnapshot();
    await user.press(cell(19));
    expect(session.getSnapshot()).toBe(before);
  });

  it('pressing a cell selects it and lists its orders', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await user.press(cell(0));
    expect(session.getSnapshot().selected).toBe(0);
    expect(cell(0).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('station-selected')).toHaveTextContent(session.getSnapshot().station!.slots[0]!.label);
    expect(screen.getByText(t('station.actions.slot'))).toBeTruthy();
    const actions = actionsOf(session);
    expect(actions.some((a) => a.order.type === 'assign')).toBe(true);
    actions.forEach((a, i) => {
      // Build orders belong to the build sheet; every other order is a button named by its label.
      if (a.order.type === 'build') expect(screen.queryByTestId(`station-order-${i}`)).toBeNull();
      else expect(screen.getByTestId(`station-order-${i}`).props.accessibilityLabel).toBe(a.label);
    });
  });

  it('pressing an empty cell selects it and calls onBuild(slot)', async () => {
    const user = userEvent.setup();
    const storage = stationStorage('fresh');
    const session = makeStationSession(storage);
    await session.open();
    const onBuild = jest.fn();
    await render(
      <StationSessionProvider session={session}>
        <PlanView onExit={jest.fn()} onBuild={onBuild} />
      </StationSessionProvider>,
    );
    const empty = session.getSnapshot().station!.slots.find((c) => c.state === 'empty')!;
    await user.press(cell(empty.slot));
    expect(session.getSnapshot().selected).toBe(empty.slot);
    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(onBuild).toHaveBeenLastCalledWith(empty.slot);
    // The rail offers the picker again for the selected empty slot.
    await user.press(screen.getByTestId('station-build-open'));
    expect(onBuild).toHaveBeenCalledTimes(2);
    expect(onBuild).toHaveBeenLastCalledWith(empty.slot);
  });

  it('an enabled order applies and is announced', async () => {
    const user = userEvent.setup();
    const { session, storage } = await renderStation('fresh');
    await user.press(cell(3));
    const i = indexOf(session, (a) => a.enabled && a.order.type === 'assign');
    const label = actionsOf(session)[i]!.label;
    await user.press(screen.getByTestId(`station-order-${i}`));
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
    expect(message().props.accessibilityLiveRegion).toBe('polite');
    expect(message()).toHaveTextContent(t('station.done', { order: label, n: ORDERS_PER_SHIFT - 1 }));
    expect(screen.getByTestId('station-orders-left')).toHaveTextContent(t('station.orders', { n: ORDERS_PER_SHIFT - 1 }));
    await act(() => session.whenIdle());
    expect(storage.writes).toHaveLength(1);
  });

  it('a disabled order shows and announces its reason', async () => {
    const user = userEvent.setup();
    const { session, storage } = await renderStation('fresh');
    const i = indexOf(session, (a) => !a.enabled);
    const reason = actionsOf(session)[i]!.reason!;
    const button = screen.getByTestId(`station-order-${i}`);
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(button.props.accessibilityHint).toBe(reason);
    // Shown under the button; hidden from readers, which hear it as the button's hint.
    expect(screen.getByTestId(`station-order-${i}-reason`, { includeHiddenElements: true })).toHaveTextContent(reason);
    await user.press(button);
    expect(message()).toHaveTextContent(reason);
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT);
    await act(() => session.whenIdle());
    expect(storage.writes).toHaveLength(0);
  });

  it('the rail shows the hint and the waiting event; Details shows the slot, the legend, the crew and the forecast', async () => {
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    const model = session.getSnapshot().station!;
    expect(screen.getByTestId('station-hint')).toHaveTextContent(model.hint!);
    const r = model.response!;
    expect(screen.getByText(t('station.response.heading', { event: r.event.name, n: r.event.severity }))).toBeTruthy();
    expect(screen.getByText(t('station.response.default', { name: r.defaultOutcome! }))).toBeTruthy();
    await user.press(cell(3));
    await user.press(screen.getByTestId('station-details'));
    const sheet = within(screen.getByTestId('station-detail-sheet'));
    expect(sheet.getByTestId('station-detail-label')).toHaveTextContent(model.slots[3]!.label);
    expect(sheet.getByTestId('station-legend')).toHaveTextContent(t('station.detail.legend'));
    expect(sheet.getByText(t('station.crew.title'))).toBeTruthy();
    for (const c of model.crew) expect(sheet.getByText(`${c.label}, ${t('station.crew.free')}`)).toBeTruthy();
    expect(sheet.getByText(model.forecast!.text)).toBeTruthy();
  });

  it('Details opens with the shift and the hull tier (the HUD heading may be cut short), in both languages', async () => {
    const user = userEvent.setup();
    const { session, rerender } = await renderStation('t1one');
    const model = session.getSnapshot().station!;
    await user.press(screen.getByTestId('station-details'));
    const sheet = () => within(screen.getByTestId('station-detail-sheet-body'));
    const line = () => sheet().getByTestId('station-detail-shift');
    const title = `${t('station.shift', { n: model.shift, total: model.shiftsTotal })} · ${t('station.tier', { n: model.tier })}`;
    expect(line()).toHaveTextContent(title);
    // First in the sheet, before the selected slot.
    expect(textOf(screen.getByTestId('station-detail-sheet-body') as unknown as TextNode).startsWith(`${title}${t('station.detail.slot')}`)).toBe(true);
    await rerender('es');
    expect(line()).toHaveTextContent(`Turno ${model.shift} de ${model.shiftsTotal} · Casco de nivel ${model.tier}`);
  });

  it('Games calls onExit and keeps the save', async () => {
    const user = userEvent.setup();
    const { storage, session, onExit } = await renderStation('t1one');
    const saved = storage.data.get(STATION_KEY);
    await user.press(screen.getByTestId('hud-settings'));
    await user.press(screen.getByTestId('station-games'));
    expect(onExit).toHaveBeenCalledTimes(1);
    await act(() => session.whenIdle());
    expect(storage.data.get(STATION_KEY)).toBe(saved);
    expect(storage.removes).toBe(0);
  });

  it('abandon asks, ignores a yes before ARM_MS, then starts over', async () => {
    const user = userEvent.setup();
    const { storage, session, onExit } = await renderStation('fresh');
    await user.press(cell(3));
    await user.press(screen.getByTestId(`station-order-${indexOf(session, (a) => a.enabled && a.order.type === 'assign')}`));
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
    await user.press(screen.getByTestId('hud-settings'));
    await user.press(screen.getByTestId('station-abandon'));
    expect(screen.getByText(t('station.abandonAsk'))).toBeTruthy();
    expect(screen.queryByTestId('station-abandon')).toBeNull();
    // A yes right after the question opened (a double tap) is ignored.
    await user.press(screen.getByTestId('station-abandon-confirm-yes'));
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
    await answerLater(() => user.press(screen.getByTestId('station-abandon-confirm-yes')));
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT);
    expect(session.getSnapshot().selected).toBeNull();
    // The old campaign's "done" line does not follow into the new one.
    expect(session.getSnapshot().announcement).toBeNull();
    expect(messageText()).toBe('');
    expect(screen.queryByTestId('station-abandon-confirm')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
    await act(() => session.whenIdle());
    const back = deserializeStation(storage.data.get(STATION_KEY)!, STATION_CONTENT);
    expect(back.ok && back.state.seed).toBe('FRESH1');
  });

  it('back clears the confirmation, then the selection, then calls onExit', async () => {
    const user = userEvent.setup();
    const { session, onExit } = await renderStation('fresh');
    await user.press(cell(0));
    await user.press(screen.getByTestId('hud-settings'));
    await user.press(screen.getByTestId('station-abandon'));
    expect(screen.getByTestId('station-abandon-confirm')).toBeTruthy();
    await pressBack();
    expect(screen.queryByTestId('station-abandon-confirm')).toBeNull();
    expect(session.getSnapshot().selected).toBe(0);
    expect(onExit).not.toHaveBeenCalled();
    await pressBack();
    expect(session.getSnapshot().selected).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
    await pressBack();
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(session.getSnapshot().view).toBe('station');
  });

  it('a corrupt save offers discard in two steps', async () => {
    const user = userEvent.setup();
    const { storage, session } = await renderStation(undefined, 'not a station');
    expect(session.getSnapshot().view).toBe('corrupt');
    expect(screen.getByText(t('station.save.corrupt'))).toBeTruthy();
    expect(screen.queryByTestId('station-slot-0')).toBeNull();
    await user.press(screen.getByTestId('station-discard'));
    expect(screen.getByText(t('station.save.discardAsk'))).toBeTruthy();
    await user.press(screen.getByTestId('station-discard-confirm-yes'));
    expect(storage.data.get(STATION_KEY)).toBe('not a station');
    await user.press(screen.getByTestId('station-discard-confirm-no'));
    expect(screen.queryByTestId('station-discard-confirm')).toBeNull();
    await user.press(screen.getByTestId('station-discard'));
    await answerLater(() => user.press(screen.getByTestId('station-discard-confirm-yes')));
    expect(session.getSnapshot().view).toBe('station');
    expect(cell(0)).toBeTruthy();
    await act(() => session.whenIdle());
    expect(deserializeStation(storage.data.get(STATION_KEY)!, STATION_CONTENT).ok).toBe(true);
  });

  it('back on a corrupt save clears the question, then leaves and keeps the save', async () => {
    const user = userEvent.setup();
    const { storage, onExit } = await renderStation(undefined, 'not a station');
    await user.press(screen.getByTestId('station-discard'));
    await pressBack();
    expect(screen.queryByTestId('station-discard-confirm')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
    await pressBack();
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(storage.data.get(STATION_KEY)).toBe('not a station');
  });

  it('a failed write shows a dismissible warning', async () => {
    const user = userEvent.setup();
    const { storage, session } = await renderStation('fresh');
    storage.failNext = [new Error('disk full.')];
    await user.press(cell(3));
    await user.press(screen.getByTestId(`station-order-${indexOf(session, (a) => a.enabled && a.order.type === 'assign')}`));
    await act(() => session.whenIdle());
    expect(screen.getByText(t('station.saveFailed', { reason: 'disk full' }))).toBeTruthy();
    await user.press(screen.getByTestId('station-save-warning-dismiss'));
    expect(screen.queryByTestId('station-save-warning')).toBeNull();
    // Play goes on.
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
  });

  it('a language change on the plan keeps the selection', async () => {
    const user = userEvent.setup();
    const { session, rerender } = await renderStation('t1one');
    await user.press(cell(5));
    await user.press(screen.getByTestId(`station-order-${indexOf(session, (a) => a.enabled && a.order.type === 'assign')}`));
    expect(messageText()).not.toBe('');
    const arrival = session.getSnapshot().arrival;
    await rerender('es');
    // The English line of the last order is gone, not left behind in the Spanish plan.
    expect(messageText()).toBe('');
    expect(session.getSnapshot().selected).toBe(5);
    expect(session.getSnapshot().arrival).toBe(arrival);
    const label = session.getSnapshot().station!.slots[5]!.label;
    expect(label).toMatch(/^Hueco 6, Invernadero/);
    expect(cell(5).props.accessibilityLabel).toBe(label);
    expect(cell(5).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('station-selected')).toHaveTextContent(label);
    expect(within(screen.getByTestId('station-end-shift')).getByText('Terminar turno')).toBeTruthy();
  });

  it('a language change on the corrupt view re-labels it', async () => {
    const { rerender } = await renderStation(undefined, 'not a station');
    expect(screen.getByText('The saved station could not be read.')).toBeTruthy();
    await rerender('es');
    expect(screen.getByText('No se pudo leer la estación guardada.')).toBeTruthy();
    expect(screen.getByText('Descartarla')).toBeTruthy();
  });
});

describe('station message on iOS (no live regions)', () => {
  it('speaks an announcement once, also when the layout flips between console and fallback', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const speak = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The preset's mock keeps the calls of earlier tests; count only this one's.
    speak.mockClear();
    const user = userEvent.setup();
    const { session } = await renderStation('fresh');
    await user.press(cell(3));
    await user.press(screen.getByTestId(`station-order-${indexOf(session, (a) => a.enabled && a.order.type === 'assign')}`));
    const text = session.getSnapshot().announcement!.text;
    expect(speak.mock.calls.filter(([m]) => m === text)).toHaveLength(1);
    // 200% text: the fallback layout re-mounts the rail and its message line.
    for (const fontScale of [2, 1]) {
      await act(async () => {
        Dimensions.set({ window: { width: 360, height: 640, scale: 2.625, fontScale }, screen: { width: 360, height: 640, scale: 2.625, fontScale } });
      });
      expect(messageText()).toBe(text);
    }
    expect(screen.queryByTestId('station-rail-scroll')).toBeTruthy();
    expect(speak.mock.calls.filter(([m]) => m === text)).toHaveLength(1);
  });
});

describe('End shift waits after a new plan arrives', () => {
  beforeEach(() => void jest.useFakeTimers());
  afterEach(() => {
    resetMotionSettingForTests();
    jest.useRealTimers();
  });

  const advance = (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const endShift = () => fireEvent.press(screen.getByTestId('station-end-shift'));
  const windowOf = (fontScale: number) => ({ width: 360, height: 640, scale: 2.625, fontScale });
  const flip = (fontScale: number) =>
    act(async () => {
      jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(fontScale));
      Dimensions.set({ window: windowOf(fontScale), screen: windowOf(fontScale) });
    });

  it('ignores a press within END_SHIFT_ARM_MS of opening, and Android back does not wait', async () => {
    expect(END_SHIFT_ARM_MS).toBe(400);
    const { session, onExit } = await renderStation('fresh');
    await endShift();
    await advance(END_SHIFT_ARM_MS - 1);
    await endShift();
    expect(session.getSnapshot().view).toBe('station');
    await pressBack();
    expect(onExit).toHaveBeenCalledTimes(1);
    await advance(1);
    await endShift();
    expect(session.getSnapshot().view).toBe('shift');
  });

  // 150% and 200%: the report and the plan are in the fallback, where Continue may sit over End shift.
  it.each([1, 1.5, 2])('at %s text, the second tap of a double tap on Continue does not end the next shift', async (fontScale) => {
    setAppReduceMotion(true);
    jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(fontScale));
    const { session } = await renderStation('fresh');
    await advance(END_SHIFT_ARM_MS);
    await endShift();
    await advance(CONTINUE_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-continue'));
    expect(session.getSnapshot().station!.shift).toBe(2);
    await endShift();
    await advance(END_SHIFT_ARM_MS - 1);
    await endShift();
    expect(session.getSnapshot().view).toBe('station');
    await advance(1);
    await endShift();
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('at 200% text, an order pressed within ORDER_GUARD_MS of the next plan arriving does nothing', async () => {
    // In the fallback the report's and the plan's footers differ in height, so the second tap of a double tap on
    // Continue can land on an order of the new plan; an order is irreversible and autosaved.
    setAppReduceMotion(true);
    jest.spyOn(Dimensions, 'get').mockReturnValue(windowOf(2));
    const { session, clock, storage } = await renderStation('fresh');
    expect(screen.queryByTestId('station-rail-scroll')).toBeNull();
    await advance(END_SHIFT_ARM_MS);
    await endShift();
    await advance(CONTINUE_ARM_MS);
    await fireEvent.press(screen.getByTestId('station-continue'));
    expect(session.getSnapshot().station!.shift).toBe(2);
    await act(() => session.whenIdle());
    const writes = storage.writes.length;
    const assign = () => screen.getByTestId(`station-order-${indexOf(session, (a) => a.enabled && a.order.type === 'assign')}`);
    await fireEvent.press(cell(3));
    await fireEvent.press(assign());
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT);
    clock.now += ORDER_GUARD_MS - 1;
    await fireEvent.press(assign());
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT);
    await act(() => session.whenIdle());
    expect(storage.writes).toHaveLength(writes);
    clock.now += 1;
    await fireEvent.press(assign());
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
  });

  it('waits again after abandoning to a new campaign', async () => {
    const { session } = await renderStation('fresh');
    await advance(END_SHIFT_ARM_MS);
    await act(async () => session.abandon());
    await endShift();
    expect(session.getSnapshot().view).toBe('station');
    await advance(END_SHIFT_ARM_MS);
    await endShift();
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('a redraw does not start the wait again: selection, an order, a language, a layout flip', async () => {
    const { session, clock, rerender } = await renderStation('fresh');
    const arrival = session.getSnapshot().arrival;
    // Redraws during the wait do not lengthen it.
    await advance(END_SHIFT_ARM_MS - 100);
    await fireEvent.press(cell(3));
    await advance(100);
    clock.now += END_SHIFT_ARM_MS;
    await fireEvent.press(screen.getByTestId(`station-order-${indexOf(session, (a) => a.enabled && a.order.type === 'assign')}`));
    expect(session.getSnapshot().station!.orders).toBe(ORDERS_PER_SHIFT - 1);
    await rerender('es');
    await flip(2);
    expect(screen.queryByTestId('station-rail-scroll')).toBeNull();
    await flip(1);
    expect(session.getSnapshot().arrival).toBe(arrival);
    // No time has passed since the last redraw: End shift works.
    await endShift();
    expect(session.getSnapshot().view).toBe('shift');
  });

  it('leaving before the wait is over leaves no timer', async () => {
    const storage = stationStorage('fresh');
    const session = makeStationSession(storage);
    const view = await render(tree(session, 'en', jest.fn()));
    await act(() => session.whenIdle());
    await act(async () => view.unmount());
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('station screen without a plan yet', () => {
  it('shows the loading screen until the slot is read', async () => {
    const storage = stationStorage('fresh');
    const session = makeStationSession(storage);
    await render(tree(session, 'en', jest.fn()));
    expect(screen.getByTestId('station-screen')).toBeTruthy();
    await act(() => session.whenIdle());
    expect(cell(0)).toBeTruthy();
  });

  it('draws the plan in the fallback layout too (200% text)', async () => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 640, scale: 2.625, fontScale: 2 });
    const { session } = await renderStation('late');
    expect(screen.getAllByTestId(/^station-slot-\d+$/)).toHaveLength(20);
    expect(session.getSnapshot().view).toBe('station');
  });
});
