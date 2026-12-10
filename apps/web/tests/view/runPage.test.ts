// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_GAME_KEY } from '@kinfall/core/games/registry';
import { setLang } from '@kinfall/core/platform/i18n';
import { startRunPage } from '../../src/view/runPage';
import type { StationHandle, StationHost } from '../../src/view/station/stationPage';

// The lazy station page is replaced by a stub that drives the router the way the real one does.
const station = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock('../../src/view/station/stationPage', () => ({ startStationPage: station.start }));

interface Stub extends StationHandle {
  active: boolean;
  host: StationHost;
}
let stub: Stub | null = null;
const defaultStart = async (host: StationHost): Promise<StationHandle> => {
  stub = {
    host,
    active: false,
    show: vi.fn(() => {
      stub!.active = true;
      host.router.show('station');
    }),
    refreshText: vi.fn(),
    leave: vi.fn(() => {
      stub!.active = false;
    }),
  };
  return stub;
};

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const body = /<body>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/g, '');

const shown = () => [...document.querySelectorAll<HTMLElement>('[data-screen]')].filter((s) => !s.hidden).map((s) => s.dataset.screen);
const playStation = () => {
  document.querySelector<HTMLElement>('.hub-card[data-game="simulator"]')!.click();
  document.getElementById('hub-play')!.click();
};
const failure = () => {
  const box = document.querySelector<HTMLElement>('#save-warning .save-warning')!;
  return box.hidden ? null : box.querySelector('p')!.textContent;
};
const gamesBtn = () => document.getElementById('hud-games') as HTMLButtonElement;

beforeEach(() => {
  stub = null;
  station.start.mockReset().mockImplementation(defaultStart);
  setLang('en');
  localStorage.clear();
  document.body.innerHTML = body;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  setLang('en');
});

describe('startRunPage', () => {
  it('opens the hub by default with Games hidden', () => {
    startRunPage('hub');
    expect(shown()).toEqual(['hub']);
    expect(gamesBtn().hidden).toBe(true);
    expect(document.querySelectorAll('.hub-card')).toHaveLength(3);
  });

  it('Play opens Kinfall title, remembers the game and shows Games', () => {
    startRunPage('hub');
    document.getElementById('hub-play')!.click();
    expect(shown()).toEqual(['title']);
    expect(localStorage.getItem(LAST_GAME_KEY)).toBe('kinfall');
    expect(gamesBtn().hidden).toBe(false);
  });

  it('Games returns to the hub', () => {
    startRunPage('hub');
    document.getElementById('hub-play')!.click();
    gamesBtn().click();
    expect(shown()).toEqual(['hub']);
    expect(gamesBtn().hidden).toBe(true);
  });

  it('entry kinfall starts on the title directly', () => {
    startRunPage('kinfall');
    expect(shown()).toEqual(['title']);
    expect(gamesBtn().hidden).toBe(false);
  });

  it('a soon game announces in the live region and stays on the hub', () => {
    startRunPage('hub');
    document.querySelector<HTMLElement>('.hub-card[data-game="survival"]')!.click();
    expect(document.querySelector('[data-announcer]')!.textContent).toBe('Survival is coming soon.');
    expect(shown()).toEqual(['hub']);
  });

  it('playing the station loads the lazy page, shows it, remembers the game and offers Games', async () => {
    startRunPage('hub');
    const live = document.querySelector('[data-announcer]')!;
    playStation();
    expect(live.textContent).toBe('Loading…');
    expect(shown()).toEqual(['hub']);
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    expect(localStorage.getItem(LAST_GAME_KEY)).toBe('simulator');
    expect(station.start).toHaveBeenCalledTimes(1);
    expect(stub!.host.storage).not.toBeNull();
  });

  it('loads the lazy page once and reuses it when the station is reopened', async () => {
    startRunPage('hub');
    const play = playStation;
    play();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    gamesBtn().click();
    play();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    expect(station.start).toHaveBeenCalledTimes(1);
    expect(stub!.show).toHaveBeenCalledTimes(2);
  });

  it('Games leaves the station (the handle is told) and returns to the hub', async () => {
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    gamesBtn().click();
    expect(stub!.leave).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(['hub']);
    expect(gamesBtn().hidden).toBe(true);
  });

  it('the end screen of a Kinfall run does not offer Games', async () => {
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    const { router } = stub!.host;
    gamesBtn().click();
    document.querySelector<HTMLElement>('.hub-card[data-game="kinfall"]')!.click();
    document.getElementById('hub-play')!.click();
    router.show('end');
    expect(gamesBtn().hidden).toBe(true);
  });

  it('Play twice before the import resolves loads and starts the station once', async () => {
    let release!: (h: StationHandle) => void;
    station.start.mockImplementationOnce(() => new Promise<StationHandle>((r) => (release = r)));
    startRunPage('hub');
    playStation();
    playStation();
    const show = vi.fn();
    await vi.waitFor(() => expect(station.start).toHaveBeenCalledTimes(1));
    release({ active: false, show, refreshText: vi.fn(), leave: vi.fn() });
    await vi.waitFor(() => expect(show).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(station.start).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('going back to the hub (Games) while the station loads does not start it unasked', async () => {
    let release!: (h: StationHandle) => void;
    station.start.mockImplementationOnce(() => new Promise<StationHandle>((r) => (release = r)));
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(station.start).toHaveBeenCalled());
    gamesBtn().click();
    const show = vi.fn();
    release({ active: false, show, refreshText: vi.fn(), leave: vi.fn() });
    await new Promise((r) => setTimeout(r, 0));
    expect(show).not.toHaveBeenCalled();
    expect(shown()).toEqual(['hub']);
  });

  it('marks Play busy while the station loads and clears it afterwards', async () => {
    let release!: (h: StationHandle) => void;
    station.start.mockImplementationOnce(() => new Promise<StationHandle>((r) => (release = r)));
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(station.start).toHaveBeenCalled());
    expect(document.getElementById('hub-play')!.getAttribute('aria-busy')).toBe('true');
    release({ active: false, show: vi.fn(), refreshText: vi.fn(), leave: vi.fn() });
    await vi.waitFor(() => expect(document.getElementById('hub-play')!.hasAttribute('aria-busy')).toBe(false));
  });

  it('Play stays busy across a hub re-render (language change) and is cleared when the player leaves', async () => {
    station.start.mockImplementationOnce(() => new Promise<StationHandle>(() => undefined));
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(station.start).toHaveBeenCalled());
    const lang = document.getElementById('lang') as HTMLSelectElement;
    lang.value = 'es';
    lang.dispatchEvent(new Event('change'));
    expect(document.getElementById('hub-play')!.getAttribute('aria-busy')).toBe('true');
    document.querySelector<HTMLElement>('.hub-card[data-game="kinfall"]')!.click();
    document.getElementById('hub-play')!.click();
    gamesBtn().click();
    expect(document.getElementById('hub-play')!.hasAttribute('aria-busy')).toBe(false);
  });

  it('a throw inside show() is handled like a failed load: notice, no busy, no unhandled rejection', async () => {
    station.start.mockImplementationOnce(async () => ({
      active: false,
      show: () => {
        throw new Error('boom');
      },
      refreshText: vi.fn(),
      leave: vi.fn(),
    }));
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(failure()).toBe('Could not load. Try again.'));
    expect(document.getElementById('hub-play')!.hasAttribute('aria-busy')).toBe(false);
    expect(shown()).toEqual(['hub']);
  });

  it("leaving the hub does not dismiss Kinfall's own save warning", async () => {
    startRunPage('hub');
    const box = document.querySelector<HTMLElement>('#save-warning .save-warning')!;
    box.querySelector('p')!.textContent = 'Could not save your run: x. You can keep playing.';
    box.hidden = false;
    document.querySelector<HTMLElement>('.hub-card[data-game="kinfall"]')!.click();
    document.getElementById('hub-play')!.click();
    expect(box.hidden).toBe(false);
    gamesBtn().click();
    expect(box.hidden).toBe(false);
  });

  it('a failed import shows a visible dismissible notice, which the next attempt clears', async () => {
    station.start.mockRejectedValueOnce(new Error('chunk failed'));
    startRunPage('hub');
    const box = document.querySelector<HTMLElement>('#save-warning .save-warning')!;
    playStation();
    await vi.waitFor(() => expect(box.hidden).toBe(false));
    expect(box.querySelector('p')!.textContent).toBe('Could not load. Try again.');
    playStation();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    expect(box.hidden).toBe(true);
  });

  it('a failed import shows the notice, stays on the hub and can be retried', async () => {
    station.start.mockRejectedValueOnce(new Error('chunk failed'));
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(failure()).toBe('Could not load. Try again.'));
    expect(shown()).toEqual(['hub']);
    expect(gamesBtn().hidden).toBe(true);
    playStation();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    expect(station.start).toHaveBeenCalledTimes(2);
  });

  it('leaving the hub for Kinfall while the station is loading does not jump to the station', async () => {
    let release!: (h: StationHandle) => void;
    station.start.mockImplementationOnce(() => new Promise<StationHandle>((r) => (release = r)));
    startRunPage('hub');
    playStation();
    document.querySelector<HTMLElement>('.hub-card[data-game="kinfall"]')!.click();
    document.getElementById('hub-play')!.click();
    await vi.waitFor(() => expect(station.start).toHaveBeenCalled());
    expect(shown()).toEqual(['title']);
    const show = vi.fn();
    release({ active: false, show, refreshText: vi.fn(), leave: vi.fn() });
    await new Promise((r) => setTimeout(r, 0));
    expect(show).not.toHaveBeenCalled();
    expect(shown()).toEqual(['title']);
  });

  it('entry station opens the station directly, with its card focused on the hub behind it', async () => {
    startRunPage('station');
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    gamesBtn().click();
    expect(document.querySelector('.hub-card[data-game="simulator"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('entry station falls back to the hub when the import fails', async () => {
    station.start.mockRejectedValueOnce(new Error('offline'));
    startRunPage('station');
    await vi.waitFor(() => expect(failure()).toBe('Could not load. Try again.'));
    expect(shown()).toEqual(['hub']);
  });

  it('a language change on the station asks the page to refresh its text', async () => {
    startRunPage('hub');
    playStation();
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
    const lang = document.getElementById('lang') as HTMLSelectElement;
    lang.value = 'es';
    lang.dispatchEvent(new Event('change'));
    expect(stub!.refreshText).toHaveBeenCalledTimes(1);
  });

  it('announces the loading text in Spanish', async () => {
    setLang('es');
    startRunPage('hub');
    playStation();
    expect(document.querySelector('[data-announcer]')!.textContent).toBe('Cargando…');
    await vi.waitFor(() => expect(shown()).toEqual(['station']));
  });

  it('announces a soon game again when it is selected twice in a row', () => {
    vi.useFakeTimers();
    try {
      startRunPage('hub');
      const live = document.querySelector('[data-announcer]')!;
      const card = document.querySelector<HTMLElement>('.hub-card[data-game="survival"]')!;
      card.click();
      vi.advanceTimersByTime(100);
      expect(live.textContent).toBe('Survival is coming soon.');
      // A live region only announces a change: the second selection must clear it first.
      card.click();
      expect(live.textContent).toBe('');
      vi.advanceTimersByTime(100);
      expect(live.textContent).toBe('Survival is coming soon.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not overwrite a newer announcement with the delayed repeat', () => {
    vi.useFakeTimers();
    try {
      startRunPage('hub');
      const live = document.querySelector('[data-announcer]')!;
      const card = document.querySelector<HTMLElement>('.hub-card[data-game="survival"]')!;
      card.click();
      card.click();
      expect(live.textContent).toBe('');
      live.textContent = 'Start';
      vi.advanceTimersByTime(100);
      expect(live.textContent).toBe('Start');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a language change re-renders the hub keeping the focused game', () => {
    startRunPage('hub');
    document.querySelector<HTMLElement>('.hub-card[data-game="survival"]')!.click();
    const lang = document.getElementById('lang') as HTMLSelectElement;
    lang.value = 'es';
    lang.dispatchEvent(new Event('change'));
    expect(document.querySelector('#screen-hub h2')!.textContent).toBe('Elige un juego');
    expect(document.querySelector('.hub-card[data-game="survival"]')!.getAttribute('aria-checked')).toBe('true');
    expect(gamesBtn().textContent).toBe('Juegos');
  });

  it('starts with the last game played focused', () => {
    localStorage.setItem(LAST_GAME_KEY, 'kinfall');
    startRunPage('hub');
    expect(document.querySelector('.hub-card[data-game="kinfall"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('starts with a stored soon game by focusing Kinfall', () => {
    localStorage.setItem(LAST_GAME_KEY, 'survival');
    startRunPage('hub');
    expect(document.querySelector('.hub-card[data-game="kinfall"]')!.getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector('.hub-card[data-game="survival"]')!.getAttribute('aria-checked')).toBe('false');
  });

  it('starts with the station focused when it was the last game played', () => {
    localStorage.setItem(LAST_GAME_KEY, 'simulator');
    startRunPage('hub');
    expect(document.querySelector('.hub-card[data-game="simulator"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('still renders the hub and plays when storage access throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    startRunPage('hub');
    expect(shown()).toEqual(['hub']);
    expect(document.querySelector('.hub-card[data-game="kinfall"]')!.getAttribute('aria-checked')).toBe('true');
    document.getElementById('hub-play')!.click();
    expect(shown()).toEqual(['title']);
  });
});
