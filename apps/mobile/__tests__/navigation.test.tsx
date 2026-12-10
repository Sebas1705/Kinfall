import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { CONTENT } from '@kinfall/core/content';
import { createAsyncRunStorage, type AsyncStorageLike } from '@kinfall/core/platform/asyncRunStorage';
import { nodeTypeLabel } from '@kinfall/core/platform/i18n';
import { serializeRun } from '@kinfall/core/sim/run/codec';
import { availableNodes } from '@kinfall/core/sim/run/run';
import * as Localization from 'expo-localization';
import { AccessibilityInfo, BackHandler } from 'react-native';

import { AppShell } from '../App';
import { navigationRef } from '../src/navigation/AppNavigator';
import { defaultAsyncStorage } from '../src/platform/asyncStorage';
import { createRunSession } from '../src/run/session';
import { closeTitleOptions, openDevTools, openTitleOptions, playFromHub } from '../test-support/devTools';
import { firstNode, makeSession, memoryStorage, RUN_KEY, STARTER, type MemoryStorage } from '../test-support/runFixtures';
import { makeStationSession, STATION_KEY, stationStorage } from '../test-support/stationFixtures';
import { ORDER_GUARD_MS, type StationSession } from '../src/station/session';
import { answerLater } from '../test-utils/answerLater';

/** A slot of the plan with a module built in it (so it has orders). */
function builtSlot(station: StationSession): number {
  const i = station.getSnapshot().station!.slots.findIndex((c) => c.moduleId);
  if (i < 0) throw new Error('no built slot');
  return i;
}

/** `storage` whose reads wait while `hold` is set, until `release()`. */
function heldReads(storage: AsyncStorageLike): AsyncStorageLike & { hold: boolean; release(): void } {
  const waiting: Array<() => void> = [];
  const held = {
    hold: false,
    async getItem(k: string) {
      if (held.hold) await new Promise<void>((r) => waiting.push(r));
      return storage.getItem(k);
    },
    setItem: (k: string, v: string) => storage.setItem(k, v),
    removeItem: (k: string) => storage.removeItem(k),
    release() {
      held.hold = false;
      for (const r of waiting.splice(0)) r();
    },
  };
  return held;
}

type BackFn = Parameters<typeof BackHandler.addEventListener>[1];
/** Calls a back handler the way BackHandler does (the event carries nothing we read). */
const fire = (h: BackFn) => h({} as Parameters<BackFn>[0]);

function route(): string | undefined {
  return navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;
}

let storage: MemoryStorage;
/** Back handlers registered through BackHandler, oldest first (jest-expo runs the iOS module, which never fires). */
let backHandlers: BackFn[];

/** A hardware back press as Android dispatches it: newest handler first, until one handles it. */
function pressBack(): boolean {
  for (const h of [...backHandlers].reverse()) if (fire(h)) return true;
  return false;
}

beforeEach(async () => {
  jest.spyOn(Localization, 'getLocales').mockReturnValue([{ languageCode: 'en' }] as never);
  await AsyncStorage.clear();
  storage = memoryStorage();
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
    backHandlers.push(handler);
    return { remove: () => void (backHandlers = backHandlers.filter((h) => h !== handler)) };
  });
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('app navigation', () => {
  it('opens on the hub, Play shows the title, and New run goes to the run map', async () => {
    const user = userEvent.setup();
    await render(<AppShell session={makeSession(storage)} />);
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    expect(route()).toBe('Hub');
    expect(screen.queryByTestId('title-screen')).toBeNull();
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('title-screen')).toBeTruthy();
    expect(route()).toBe('Title');
    // The seed field lives in the options sheet.
    await openTitleOptions(user);
    await user.clear(screen.getByTestId('seed-input'));
    await user.type(screen.getByTestId('seed-input'), 'NAVSEED1');
    await closeTitleOptions(user);
    await user.press(screen.getByTestId('new-run'));
    expect(await screen.findByTestId('map-screen')).toBeTruthy();
    expect(route()).toBe('Run');
    // The seed line lives in the Settings sheet of the run screens.
    await user.press(screen.getByTestId('hud-settings'));
    expect(screen.getByTestId('run-seed')).toHaveTextContent('Seed: NAVSEED1');
  });

  it('goes back from the title to the hub, and Play remembers the game for the next start', async () => {
    const user = userEvent.setup();
    await render(<AppShell session={makeSession(storage)} />);
    await playFromHub(user);
    expect(route()).toBe('Title');
    await act(async () => navigationRef.goBack());
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    expect(route()).toBe('Hub');
    expect(screen.getByTestId('game-kinfall').props.accessibilityState).toMatchObject({ checked: true });
    await waitFor(async () => expect(await AsyncStorage.getItem('kinfall.lastGame')).toBe('kinfall'));
    // The hub is the root: nothing handles Android back there, so the app closes.
    expect(pressBack()).toBe(false);
  });

  it('a game that is not playable yet announces and stays on the hub', async () => {
    const user = userEvent.setup();
    await render(<AppShell session={makeSession(storage)} />);
    await user.press(await screen.findByTestId('game-survival'));
    expect(screen.getByTestId('hub-soon-text')).toHaveTextContent('Survival is coming soon.');
    await user.press(screen.getByTestId('hub-play'));
    expect(route()).toBe('Hub');
    expect(screen.queryByTestId('title-screen')).toBeNull();
  });

  it('the dev self-test deep link reaches the self test over the hub, and Back returns to it', async () => {
    const user = userEvent.setup();
    await render(<AppShell session={makeSession(storage)} />);
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    await act(async () => navigationRef.navigate('SelfTest', { autoRun: 1 }));
    expect(await screen.findByTestId('selftest')).toBeTruthy();
    expect(route()).toBe('SelfTest');
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    expect(route()).toBe('Hub');
  });

  it('Continue resumes the saved run into its exact phase', async () => {
    const user = userEvent.setup();
    const first = makeSession(storage);
    first.start('NAVSEED2', STARTER);
    const node = availableNodes(first.getSnapshot().run!)[0]!;
    first.pickNode(node.id);
    await first.whenIdle();

    await render(<AppShell session={makeSession(storage)} />);
    await playFromHub(user);
    await waitFor(() => expect(screen.getByTestId('continue').props.accessibilityState).toMatchObject({ disabled: false }));
    await user.press(screen.getByTestId('continue'));
    // The first node of this seed is a wild battle: the battle screen comes back.
    expect(node.type).toBe('wild');
    expect(await screen.findByTestId('battle-screen')).toBeTruthy();
    expect(screen.getByTestId('hud-title').props.children).toBe(nodeTypeLabel(node.type));
    expect(route()).toBe('Run');
  });

  it('abandon returns to the title with a fresh seed and no save', async () => {
    const user = userEvent.setup();
    const session = makeSession(storage);
    await render(<AppShell session={session} />);
    await playFromHub(user);
    await user.press(await screen.findByTestId('new-run'));
    const startedSeed = session.getSnapshot().run!.seed;
    expect(startedSeed).toBe('FRESH1');
    await user.press(await screen.findByTestId(`node-${firstNode(session.getSnapshot().run!)}`));
    expect(screen.getByTestId('battle-screen')).toBeTruthy();

    // In battle, Android back opens the abandon confirmation too.
    let handled = false;
    await act(async () => {
      handled = pressBack();
    });
    expect(handled).toBe(true);
    expect(await screen.findByTestId('abandon-confirm')).toBeTruthy();
    expect(route()).toBe('Run');
    await answerLater(() => user.press(screen.getByTestId('abandon-confirm-yes')));

    expect(await screen.findByTestId('title-screen')).toBeTruthy();
    await waitFor(() => expect(route()).toBe('Title'));
    await openTitleOptions(user);
    expect(screen.getByTestId('seed-input').props.value).toBe('FRESH2');
    await closeTitleOptions(user);
    await session.whenIdle();
    expect(storage.data.has(RUN_KEY)).toBe(false);
    expect(screen.getByTestId('continue').props.accessibilityState).toMatchObject({ disabled: true });
    // Back on the title is not the Run screen's (no abandon prompt): the navigator takes it to the hub.
    await act(async () => {
      expect(pressBack()).toBe(true);
    });
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    expect(route()).toBe('Hub');
  });

  it('Continue on a save that vanished stays on the title', async () => {
    const user = userEvent.setup();
    storage.data.set(RUN_KEY, serializeRun(makeRunToSave()));
    await render(<AppShell session={makeSession(storage)} />);
    await playFromHub(user);
    await waitFor(() => expect(screen.getByTestId('continue').props.accessibilityState).toMatchObject({ disabled: false }));
    storage.data.delete(RUN_KEY);
    await user.press(screen.getByTestId('continue'));
    await waitFor(() => expect(screen.getByTestId('continue').props.accessibilityState).toMatchObject({ disabled: true }));
    expect(route()).toBe('Title');
  });

  it('re-reads the save when the title regains focus (damage from the dev tools, then back)', async () => {
    const user = userEvent.setup();
    const session = createRunSession({
      content: CONTENT,
      storage: createAsyncRunStorage(defaultAsyncStorage(), CONTENT),
      randomSeed: () => 'FOCUSSD1',
    });
    await render(<AppShell session={session} devTools />);
    await openDevTools(user);
    await user.press(screen.getByTestId('damage-button'));
    await screen.findByTestId('damage-status');
    await act(async () => navigationRef.goBack());
    expect(await screen.findByTestId('corrupt-notice')).toBeTruthy();
    expect(route()).toBe('Title');
  });

  it('slides screens in by default and turns the transitions off with reduce motion', async () => {
    const user = userEvent.setup();
    let reduce = false;
    let emit: ((enabled: boolean) => void) | null = null;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(reduce));
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((name: string, l: (enabled: boolean) => void) => {
      if (name === 'reduceMotionChanged') emit = l;
      return { remove: () => {} };
    }) as never);

    const session = makeSession(storage);
    await render(<AppShell session={session} />);
    await screen.findByTestId('hub-screen');
    await waitFor(() => expect(navigationRef.getCurrentOptions()).toMatchObject({ animation: 'default' }));

    // Switched on while the app runs: the next screen change is not animated.
    reduce = true;
    await act(async () => emit?.(true));
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('title-screen')).toBeTruthy();
    expect(navigationRef.getCurrentOptions()).toMatchObject({ animation: 'none' });
    await user.press(screen.getByTestId('new-run'));
    expect(await screen.findByTestId('map-screen')).toBeTruthy();
    expect(navigationRef.getCurrentOptions()).toMatchObject({ animation: 'none' });
    await act(async () => session.whenIdle());
  });

  it('reaches the dev tools from the options sheet of the title in dev builds', async () => {
    await render(<AppShell session={makeSession(storage)} devTools />);
    await openTitleOptions();
    expect(await screen.findByTestId('dev-tools')).toBeTruthy();
  });

  it('has no dev tools link in the options sheet of production builds', async () => {
    await render(<AppShell session={makeSession(storage)} devTools={false} />);
    await playFromHub();
    expect(await screen.findByTestId('title-screen')).toBeTruthy();
    await openTitleOptions();
    expect(screen.queryByTestId('dev-tools')).toBeNull();
  });
});

describe('the station from the hub', () => {
  /** A station session over its own memory slot (a fresh campaign unless a save is put there). */
  let stationStore: MemoryStorage;
  beforeEach(() => {
    stationStore = stationStorage();
  });

  async function openStation(user: ReturnType<typeof userEvent.setup>) {
    await user.press(await screen.findByTestId('game-simulator'));
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('station-plan')).toBeTruthy();
    expect(route()).toBe('Station');
  }

  /** Android back until the hub shows (the plan drops its selection first). */
  async function backToHub() {
    for (let i = 0; i < 3 && route() !== 'Hub'; i++) {
      await act(async () => {
        expect(pressBack()).toBe(true);
      });
    }
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    expect(route()).toBe('Hub');
  }

  it('Play on the Station card opens the station and back returns to the hub', async () => {
    const user = userEvent.setup();
    const station = makeStationSession(stationStore);
    await render(<AppShell session={makeSession(storage)} station={station} />);
    expect((await screen.findByTestId('game-simulator')).props.accessibilityState).toMatchObject({ disabled: false, checked: false });
    await openStation(user);
    expect(screen.queryByTestId('title-screen')).toBeNull();
    expect(station.getSnapshot().station!.shift).toBe(1);
    // A selection first: back drops it, then leaves (the save stays).
    await act(async () => station.select(builtSlot(station)));
    await act(async () => {
      expect(pressBack()).toBe(true);
    });
    expect(route()).toBe('Station');
    expect(station.getSnapshot().selected).toBeNull();
    await backToHub();
    expect(screen.getByTestId('game-simulator').props.accessibilityState).toMatchObject({ checked: true });
    await act(() => station.whenIdle());
    expect(stationStore.data.has(STATION_KEY)).toBe(true);

    // Back in: the same campaign, from its save.
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('station-plan')).toBeTruthy();
    expect(route()).toBe('Station');
    expect(station.getSnapshot().station!.shift).toBe(1);
    await backToHub();
  });

  it('re-entering the station draws and speaks nothing of the previous visit before the slot is read again', async () => {
    const user = userEvent.setup();
    const reads = heldReads(stationStore);
    const clock = { now: 0 };
    const station = makeStationSession(reads, clock);
    await render(<AppShell session={makeSession(storage)} station={station} />);
    await openStation(user);
    // A selection and an order (past the guard the plan's arrival started): the plan has a selected cell and a line
    // in its live message.
    clock.now += ORDER_GUARD_MS;
    await act(async () => station.select(builtSlot(station)));
    const order = station.getSnapshot().actions.find((a) => a.enabled);
    if (order) await act(async () => station.act(order));
    await act(async () => station.select(null));
    expect(station.getSnapshot().announcement).not.toBeNull();
    await backToHub();
    await act(() => station.whenIdle());

    reads.hold = true;
    // Both may already be mocks with calls of the first visit: count from here.
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    focus.mockClear();
    announce.mockClear();
    const drawn: string[] = [];
    const sub = station.subscribe(() => drawn.push(station.getSnapshot().view));
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('station-loading')).toBeTruthy();
    expect(route()).toBe('Station');
    expect(screen.queryByTestId('station-plan')).toBeNull();
    // The plan's heading never took the focus, and its old message was never said.
    expect(focus).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();

    await act(async () => reads.release());
    expect(await screen.findByTestId('station-plan')).toBeTruthy();
    expect(drawn).toEqual(['loading', 'station']);
    expect(station.getSnapshot().announcement).toBeNull();
    expect(focus).toHaveBeenCalled();
    sub();
  });

  it('the hub focuses the last game played', async () => {
    const user = userEvent.setup();
    const first = await render(<AppShell session={makeSession(storage)} station={makeStationSession(stationStore)} />);
    await openStation(user);
    await backToHub();
    await waitFor(async () => expect(await AsyncStorage.getItem('kinfall.lastGame')).toBe('simulator'));
    await first.unmount();

    // The next start focuses the station; playing Kinfall makes it Kinfall again.
    const second = await render(<AppShell session={makeSession(storage)} station={makeStationSession(stationStore)} />);
    await waitFor(() => expect(screen.getByTestId('game-simulator').props.accessibilityState).toMatchObject({ checked: true }));
    expect(screen.getByTestId('game-kinfall').props.accessibilityState).toMatchObject({ checked: false });
    await user.press(screen.getByTestId('game-kinfall'));
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('title-screen')).toBeTruthy();
    await waitFor(async () => expect(await AsyncStorage.getItem('kinfall.lastGame')).toBe('kinfall'));
    await second.unmount();

    await render(<AppShell session={makeSession(storage)} station={makeStationSession(stationStore)} />);
    await act(async () => {});
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('game-kinfall').props.accessibilityState).toMatchObject({ checked: true }));
    expect(screen.getByTestId('game-simulator').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('Kinfall opens, saves and continues as before after visiting the station', async () => {
    const user = userEvent.setup();
    const first = makeSession(storage);
    const station = makeStationSession(stationStore);
    const app = await render(<AppShell session={first} station={station} />);
    await openStation(user);
    await backToHub();

    await user.press(screen.getByTestId('game-kinfall'));
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('title-screen')).toBeTruthy();
    expect(route()).toBe('Title');
    await user.press(screen.getByTestId('new-run'));
    expect(await screen.findByTestId('map-screen')).toBeTruthy();
    expect(route()).toBe('Run');
    const node = firstNode(first.getSnapshot().run!);
    await user.press(screen.getByTestId(`node-${node}`));
    expect(screen.getByTestId('battle-screen')).toBeTruthy();
    await first.whenIdle();
    expect(storage.data.has(RUN_KEY)).toBe(true);
    await app.unmount();

    // A new start: Kinfall (played last) is focused, and Continue resumes the battle.
    await render(<AppShell session={makeSession(storage)} station={makeStationSession(stationStore)} />);
    await playFromHub(user);
    await waitFor(() => expect(screen.getByTestId('continue').props.accessibilityState).toMatchObject({ disabled: false }));
    await user.press(screen.getByTestId('continue'));
    expect(await screen.findByTestId('battle-screen')).toBeTruthy();
    expect(route()).toBe('Run');
  });

  it('both slots coexist', async () => {
    // One storage for both games, as on a device (AsyncStorage).
    const user = userEvent.setup();
    const shared = defaultAsyncStorage()!;
    const run = createRunSession({ content: CONTENT, storage: createAsyncRunStorage(shared, CONTENT), randomSeed: () => 'BOTHSLOT' });
    const station = makeStationSession(shared);
    const app = await render(<AppShell session={run} station={station} />);
    await openStation(user);
    await act(() => station.whenIdle());
    const stationSave = await AsyncStorage.getItem(STATION_KEY);
    expect(stationSave).not.toBeNull();
    await backToHub();

    await user.press(screen.getByTestId('game-kinfall'));
    await user.press(screen.getByTestId('hub-play'));
    await user.press(await screen.findByTestId('new-run'));
    expect(await screen.findByTestId('map-screen')).toBeTruthy();
    await act(() => run.whenIdle());
    expect(await AsyncStorage.getItem(RUN_KEY)).not.toBeNull();
    // The run's save did not touch the station's.
    expect(await AsyncStorage.getItem(STATION_KEY)).toBe(stationSave);
    await app.unmount();

    // Both resume on the next start.
    const nextStation = makeStationSession(shared);
    await render(<AppShell session={createRunSession({ content: CONTENT, storage: createAsyncRunStorage(shared, CONTENT), randomSeed: () => 'BOTHSLT2' })} station={nextStation} />);
    expect(await screen.findByTestId('hub-screen')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('game-kinfall').props.accessibilityState).toMatchObject({ checked: true }));
    await user.press(screen.getByTestId('game-simulator'));
    await user.press(screen.getByTestId('hub-play'));
    expect(await screen.findByTestId('station-plan')).toBeTruthy();
    expect(nextStation.getSnapshot().view).toBe('station');
    expect(await AsyncStorage.getItem(STATION_KEY)).toBe(stationSave);
    await backToHub();
    await user.press(screen.getByTestId('game-kinfall'));
    await user.press(screen.getByTestId('hub-play'));
    await waitFor(() => expect(screen.getByTestId('continue').props.accessibilityState).toMatchObject({ disabled: false }));
  });
});

function makeRunToSave() {
  const s = makeSession(memoryStorage());
  s.start('VANISHED', STARTER);
  return s.getSnapshot().run!;
}
