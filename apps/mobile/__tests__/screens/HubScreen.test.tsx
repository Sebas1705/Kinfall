import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { LAST_GAME_KEY } from '@kinfall/core/games/registry';
import { setLang } from '@kinfall/core/platform/i18n';
import { AccessibilityInfo, Platform } from 'react-native';

import { LangContext } from '../../src/platform/LangContext';
import { HubScreen } from '../../src/screens/HubScreen';

function radios() {
  return within(screen.getByTestId('hub-games')).getAllByRole('radio');
}
function checked(): Array<boolean | undefined> {
  return radios().map((r) => r.props.accessibilityState?.checked);
}
const tagline = () => screen.getByTestId('hub-tagline-text', { includeHiddenElements: true });

const KINFALL_EN = 'A creature roguelike: build a team and survive the run.';
const STATION_EN = 'Run a space station: keep the power on, the air breathable and the crew alive.';

beforeEach(async () => {
  setLang('en');
  await AsyncStorage.clear();
});

describe('hub screen', () => {
  it('lists the three games as radios with their English names, in order', async () => {
    await render(<HubScreen onPlay={jest.fn()} />);
    expect(screen.getByTestId('hub-games').props).toMatchObject({ accessibilityRole: 'radiogroup', accessibilityLabel: 'Games' });
    expect(radios().map((r) => r.props.testID)).toEqual(['game-kinfall', 'game-simulator', 'game-survival']);
    expect(screen.getByRole('radio', { name: `Kinfall. ${KINFALL_EN}` })).toBeTruthy();
    expect(screen.getByRole('radio', { name: `Station. ${STATION_EN}` })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Survival, Coming soon' })).toBeTruthy();
    expect(screen.getByText('Choose a game')).toBeTruthy();
    expect(screen.getAllByText('Coming soon')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('the station is playable: enabled for screen readers, no badge', async () => {
    await render(<HubScreen onPlay={jest.fn()} />);
    const station = screen.getByTestId('game-simulator');
    expect(station.props.accessibilityState).toMatchObject({ disabled: false, checked: false });
    expect(within(station).queryByText('Coming soon')).toBeNull();
  });

  it('shows the focused game tagline over Play, hidden from screen readers (the card name says it)', async () => {
    const user = userEvent.setup();
    await render(<HubScreen onPlay={jest.fn()} />);
    expect(tagline()).toHaveTextContent(KINFALL_EN);
    const box = screen.getByTestId('hub-tagline', { includeHiddenElements: true });
    expect(box.props).toMatchObject({ importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true });
    expect(within(screen.getByTestId('hub-actions')).getByTestId('hub-play')).toBeTruthy();
    await user.press(screen.getByTestId('game-simulator'));
    expect(tagline()).toHaveTextContent(STATION_EN);
    await user.press(screen.getByTestId('game-survival'));
    expect(tagline()).toHaveTextContent('Coming soon.');
  });

  it('focuses Kinfall at once (no flicker), and only Kinfall is checked', async () => {
    await render(<HubScreen onPlay={jest.fn()} />);
    // Right after the first render, before the stored game was read.
    expect(checked()).toEqual([true, false, false]);
    await act(async () => {});
    expect(checked()).toEqual([true, false, false]);
  });

  it('focuses the station when it was the game played last', async () => {
    await AsyncStorage.setItem(LAST_GAME_KEY, 'simulator');
    await render(<HubScreen onPlay={jest.fn()} />);
    await act(async () => {});
    expect(checked()).toEqual([false, true, false]);
    expect(tagline()).toHaveTextContent(STATION_EN);
  });

  it.each(['survival', 'garbage', ''])('focuses Kinfall for the stored value "%s"', async (stored) => {
    await AsyncStorage.setItem(LAST_GAME_KEY, stored);
    await render(<HubScreen onPlay={jest.fn()} />);
    await act(async () => {});
    expect(checked()).toEqual([true, false, false]);
  });

  it('focuses Kinfall when the storage cannot be read', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('native down'));
    await render(<HubScreen onPlay={jest.fn()} />);
    await act(async () => {});
    expect(checked()).toEqual([true, false, false]);
    jest.restoreAllMocks();
  });

  it('Play calls onPlay("kinfall") and stores it under kinfall.lastGame', async () => {
    const user = userEvent.setup();
    const onPlay = jest.fn();
    await render(<HubScreen onPlay={onPlay} />);
    await user.press(screen.getByTestId('hub-play'));
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledWith('kinfall');
    await waitFor(async () => expect(await AsyncStorage.getItem(LAST_GAME_KEY)).toBe('kinfall'));
  });

  it('Play with the station focused calls onPlay("simulator") and stores it', async () => {
    const user = userEvent.setup();
    const onPlay = jest.fn();
    await render(<HubScreen onPlay={onPlay} />);
    await user.press(screen.getByTestId('game-simulator'));
    expect(onPlay).not.toHaveBeenCalled();
    expect(screen.queryByTestId('hub-soon-text')).toBeNull();
    await user.press(screen.getByTestId('hub-play'));
    expect(onPlay.mock.calls).toEqual([['simulator']]);
    await waitFor(async () => expect(await AsyncStorage.getItem(LAST_GAME_KEY)).toBe('simulator'));
  });

  it('plays even when the storage rejects the write', async () => {
    const user = userEvent.setup();
    // Once: the storage mock is a jest.fn that restoreAllMocks does not reset.
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'));
    const onPlay = jest.fn();
    await render(<HubScreen onPlay={onPlay} />);
    await user.press(screen.getByTestId('hub-play'));
    expect(onPlay).toHaveBeenCalledWith('kinfall');
    jest.restoreAllMocks();
  });

  it('pressing the Kinfall card only focuses it (Play starts it)', async () => {
    const user = userEvent.setup();
    const onPlay = jest.fn();
    await render(<HubScreen onPlay={onPlay} />);
    await user.press(screen.getByTestId('game-kinfall'));
    expect(onPlay).not.toHaveBeenCalled();
    expect(checked()).toEqual([true, false, false]);
  });

  it('a soon card is disabled for assistive tech, takes the focus and announces instead of playing', async () => {
    const user = userEvent.setup();
    const onPlay = jest.fn();
    await render(<HubScreen onPlay={onPlay} />);
    expect(screen.getByTestId('game-survival').props.accessibilityState).toMatchObject({ disabled: true, checked: false });
    expect(screen.getByTestId('game-kinfall').props.accessibilityState).toMatchObject({ disabled: false, checked: true });

    await user.press(screen.getByTestId('game-survival'));
    expect(checked()).toEqual([false, false, true]);
    expect(screen.getByTestId('hub-soon-text')).toHaveTextContent('Survival is coming soon.');

    // Play with a soon game focused announces too, and never plays.
    await user.press(screen.getByTestId('hub-play'));
    expect(onPlay).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(LAST_GAME_KEY)).toBeNull();
    expect(screen.getByTestId('hub-soon-text')).toHaveTextContent('Survival is coming soon.');
  });

  it('puts the announcement in a polite live region, and on iOS announces it explicitly once per press', async () => {
    const user = userEvent.setup();
    const original = Platform.OS;
    Platform.OS = 'ios';
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear();
    try {
      await render(<HubScreen onPlay={jest.fn()} />);
      expect(screen.getByTestId('hub-soon').props.accessibilityLiveRegion).toBe('polite');
      await user.press(screen.getByTestId('game-survival'));
      expect(announce).toHaveBeenCalledWith('Survival is coming soon.');
      await user.press(screen.getByTestId('game-survival'));
      expect(announce.mock.calls).toEqual([['Survival is coming soon.'], ['Survival is coming soon.']]);
    } finally {
      Platform.OS = original;
      jest.restoreAllMocks();
    }
  });

  it('moving to a playable game clears the announcement and Play works again', async () => {
    const user = userEvent.setup();
    const onPlay = jest.fn();
    await render(<HubScreen onPlay={onPlay} />);
    await user.press(screen.getByTestId('game-survival'));
    expect(screen.queryByTestId('hub-soon-text')).not.toBeNull();
    await user.press(screen.getByTestId('game-simulator'));
    expect(screen.queryByTestId('hub-soon-text')).toBeNull();
    await user.press(screen.getByTestId('game-survival'));
    await user.press(screen.getByTestId('game-kinfall'));
    expect(screen.queryByTestId('hub-soon-text')).toBeNull();
    await user.press(screen.getByTestId('hub-play'));
    expect(onPlay).toHaveBeenCalledWith('kinfall');
  });

  it('a card pressed before the stored game was read keeps the focus it was given', async () => {
    await AsyncStorage.setItem(LAST_GAME_KEY, 'simulator');
    const user = userEvent.setup();
    await render(<HubScreen onPlay={jest.fn()} />);
    await user.press(screen.getByTestId('game-survival'));
    await act(async () => {});
    expect(checked()).toEqual([false, false, true]);
  });

  it('follows the language: labels, badges, the tagline and the announcement change, the selection stays', async () => {
    const user = userEvent.setup();
    const view = await render(
      <LangContext.Provider value="en">
        <HubScreen onPlay={jest.fn()} />
      </LangContext.Provider>,
    );
    await user.press(screen.getByTestId('game-survival'));
    setLang('es');
    await view.rerender(
      <LangContext.Provider value="es">
        <HubScreen onPlay={jest.fn()} />
      </LangContext.Provider>,
    );
    expect(screen.getByText('Elige un juego')).toBeTruthy();
    expect(screen.getByTestId('hub-games').props.accessibilityLabel).toBe('Juegos');
    expect(screen.getByRole('radio', { name: /^Estación\. Dirige una estación espacial/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Supervivencia, Próximamente' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /^Kinfall\. Un roguelike de criaturas/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Jugar' })).toBeTruthy();
    expect(checked()).toEqual([false, false, true]);
    expect(screen.getByTestId('hub-soon-text')).toHaveTextContent('Supervivencia llegará pronto.');
    expect(tagline()).toHaveTextContent('Próximamente.');
    await user.press(screen.getByTestId('game-simulator'));
    expect(tagline()).toHaveTextContent(/^Dirige una estación espacial/);
  });
});
