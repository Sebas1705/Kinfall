// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '@kinfall/core/platform/i18n';
import type { StorageLike } from '@kinfall/core/platform/runStorage';
import { STATION_DAILY_KEY } from '@kinfall/core/platform/stationDaily';
import { STATION_STORAGE_KEY } from '@kinfall/core/platform/stationStorage';
import { serializeStation } from '@kinfall/core/station/codec';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { dailySeed } from '@kinfall/core/station/daily';
import { createStation } from '@kinfall/core/station/state';
import { createRouter } from '../../src/view/router';
import { startStationPage } from '../../src/view/station/stationPage';
import type { StationHost } from '../../src/view/station/stationPage';

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const body = /<body>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/g, '');

const shown = () => [...document.querySelectorAll<HTMLElement>('[data-screen]')].filter((s) => !s.hidden).map((s) => s.dataset.screen);
const warning = () => document.querySelector<HTMLElement>('#save-warning .save-warning')!;

function memory(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function makeHost(storage: StorageLike | null): StationHost & { announced: string[] } {
  const announced: string[] = [];
  return {
    announced,
    router: createRouter(document.getElementById('screens')!),
    announce: (m) => void announced.push(m),
    storage,
  };
}

beforeEach(() => {
  setLang('en');
  document.body.innerHTML = body;
});
afterEach(() => {
  vi.restoreAllMocks();
  setLang('en');
});

describe('index.html', () => {
  it('has the station and shift sections, hidden, and a sheet host', () => {
    for (const id of ['station', 'shift']) {
      const s = document.getElementById(`screen-${id}`)!;
      expect(s.dataset.screen).toBe(id);
      expect(s.hidden).toBe(true);
    }
    expect(document.getElementById('station-sheet')).not.toBeNull();
  });
});

describe('startStationPage', () => {
  it('show() starts a new campaign on the station screen and saves it', async () => {
    const storage = memory();
    const page = await startStationPage(makeHost(storage));
    page.show();
    expect(shown()).toEqual(['station']);
    expect(document.querySelector('#screen-station h2')!.textContent).toBe('Station');
    expect(storage.map.has(STATION_STORAGE_KEY)).toBe(true);
  });

  it('offers Games on the station screen and tracks whether the station is active', async () => {
    const page = await startStationPage(makeHost(memory()));
    const games = document.getElementById('hud-games') as HTMLButtonElement;
    games.hidden = true;
    expect(page.active).toBe(false);
    page.show();
    expect(page.active).toBe(true);
    expect(games.hidden).toBe(false);
    page.leave();
    expect(page.active).toBe(false);
  });

  it('a dismissed save notice does not come back on a language change or after leaving and re-entering', async () => {
    const storage = memory();
    storage.setItem = () => {
      throw new Error('quota exceeded');
    };
    const page = await startStationPage(makeHost(storage));
    page.show();
    warning().querySelector('button')!.click();
    expect(warning().hidden).toBe(true);
    setLang('es');
    page.refreshText();
    expect(warning().hidden).toBe(true);
    page.leave();
    page.show();
    expect(warning().hidden).toBe(true);
  });

  it("leaving does not hide a warning the page does not own (Kinfall's save warning)", async () => {
    const page = await startStationPage(makeHost(memory()));
    page.show();
    warning().querySelector('p')!.textContent = 'Kinfall warning';
    warning().hidden = false;
    page.leave();
    expect(warning().hidden).toBe(false);
  });

  it('a language change on the corrupt prompt re-renders it without stealing focus', async () => {
    const storage = memory();
    storage.map.set(STATION_STORAGE_KEY, '{not json');
    const page = await startStationPage(makeHost(storage));
    page.show();
    (document.getElementById('hud-settings') as HTMLElement).focus();
    setLang('es');
    page.refreshText();
    expect(document.querySelector('#screen-station p')!.textContent).toBe('No se pudo leer la estación guardada.');
    expect(document.activeElement).toBe(document.getElementById('hud-settings'));
  });

  it('asks the layout to refresh after it changes the Games button (a window resize event)', async () => {
    const page = await startStationPage(makeHost(memory()));
    const onResize = vi.fn();
    window.addEventListener('resize', onResize);
    try {
      page.show();
      expect(onResize).toHaveBeenCalled();
    } finally {
      window.removeEventListener('resize', onResize);
    }
  });

  it('leaving keeps the save, and show() resumes it without starting over', async () => {
    const storage = memory();
    const host = makeHost(storage);
    const page = await startStationPage(host);
    page.show();
    const saved = storage.map.get(STATION_STORAGE_KEY);
    page.leave();
    expect(storage.map.get(STATION_STORAGE_KEY)).toBe(saved);
    page.show();
    expect(storage.map.get(STATION_STORAGE_KEY)).toBe(saved);
  });

  it('refreshText() re-renders the heading in the current language', async () => {
    const host = makeHost(memory());
    const page = await startStationPage(host);
    page.show();
    setLang('es');
    page.refreshText();
    expect(document.querySelector('#screen-station h2')!.textContent).toBe('Estación');
    expect(document.title).toContain('Estación');
  });

  it('shows a short localized notice (once per streak) when an autosave fails, without blocking', async () => {
    const storage = memory();
    storage.setItem = () => {
      throw new Error('quota exceeded');
    };
    const host = makeHost(storage);
    const page = await startStationPage(host);
    page.show();
    expect(shown()).toEqual(['station']);
    expect(warning().hidden).toBe(false);
    expect(warning().querySelector('p')!.textContent).toBe('Could not save your station: quota exceeded. You can keep playing.');
    // #save-warning is a status region: the page does not announce it a second time.
    expect(host.announced).toEqual([]);
  });

  it('writes the save notice in Spanish', async () => {
    setLang('es');
    const storage = memory();
    storage.setItem = () => {
      throw new Error('quota exceeded');
    };
    const page = await startStationPage(makeHost(storage));
    page.show();
    expect(warning().querySelector('p')!.textContent).toBe('No se pudo guardar tu estación: quota exceeded. Puedes seguir jugando.');
  });

  it('a corrupt save prompts to discard it; the confirmation can be cancelled, and confirming starts a new campaign', async () => {
    const storage = memory();
    storage.map.set(STATION_STORAGE_KEY, '{not json');
    const host = makeHost(storage);
    const page = await startStationPage(host);
    page.show();
    expect(shown()).toEqual(['station']);
    expect(document.querySelector('#screen-station p')!.textContent).toBe('The saved station could not be read.');
    const discard = document.querySelector<HTMLButtonElement>('#screen-station button')!;
    expect(discard.textContent).toBe('Discard it');
    discard.click();
    const no = document.querySelector<HTMLButtonElement>('[data-action="discard-no"]')!;
    expect(document.activeElement).toBe(no);
    expect(storage.map.get(STATION_STORAGE_KEY)).toBe('{not json');
    no.click();
    expect(document.querySelector('[data-action="discard"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[data-action="discard"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-action="discard-yes"]')!.click();
    expect(document.querySelector('[role="grid"]')).not.toBeNull();
    expect(storage.map.get(STATION_STORAGE_KEY)).not.toBe('{not json');
  });

  it('works with no storage at all (private mode): plays, and the notice is announced once', async () => {
    const host = makeHost(null);
    const page = await startStationPage(host);
    page.show();
    expect(shown()).toEqual(['station']);
    expect(warning().hidden).toBe(false);
    expect(host.announced).toEqual([]);
  });
});

describe('station screens in the page', () => {
  const endShift = () => document.querySelector<HTMLButtonElement>('#screen-station [data-action="end-shift"]')!;
  const games = () => document.getElementById('hud-games') as HTMLButtonElement;

  it('renders the planning screen with the grid and focuses its heading', async () => {
    const page = await startStationPage(makeHost(memory()));
    page.show();
    expect(document.querySelectorAll('#screen-station [role="gridcell"]')).toHaveLength(20);
    expect(document.activeElement).toBe(document.querySelector('#screen-station h2'));
    expect(games().hidden).toBe(false);
  });

  it('hides Games on the shift report, focuses Continue and brings Games back on the next plan', async () => {
    vi.useFakeTimers();
    try {
      const page = await startStationPage(makeHost(memory()));
      page.show();
      endShift().click();
      expect(shown()).toEqual(['shift']);
      expect(games().hidden).toBe(true);
      const go = document.querySelector<HTMLButtonElement>('#screen-shift [data-action="continue"]')!;
      expect(document.activeElement).toBe(go);
      vi.advanceTimersByTime(350 * 6);
      go.click();
      expect(shown()).toEqual(['station']);
      expect(games().hidden).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a language change on the shift report does not replay the animation or move the focus', async () => {
    vi.useFakeTimers();
    try {
      const page = await startStationPage(makeHost(memory()));
      page.show();
      endShift().click();
      vi.advanceTimersByTime(350 * 6);
      const go = document.querySelector<HTMLButtonElement>('#screen-shift [data-action="continue"]')!;
      go.focus();
      setLang('es');
      page.refreshText();
      expect(document.querySelectorAll('#screen-shift .shift-tick')).toHaveLength(6);
      expect(document.querySelector('#screen-shift [data-action="continue"]')!.textContent).toBe('Continuar');
      expect(document.activeElement).toBe(document.querySelector('#screen-shift [data-action="continue"]'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('a language change mid-animation leaves no timer behind and does not fire the old one', async () => {
    vi.useFakeTimers();
    try {
      const page = await startStationPage(makeHost(memory()));
      page.show();
      endShift().click();
      vi.advanceTimersByTime(350 * 2);
      expect(document.querySelectorAll('#screen-shift .shift-tick')).toHaveLength(2);
      setLang('es');
      page.refreshText();
      // Redrawn at once in Spanish (no replay), and the announcement is the only thing still scheduled.
      expect(document.querySelectorAll('#screen-shift .shift-tick')).toHaveLength(6);
      vi.advanceTimersByTime(5000);
      expect(document.querySelectorAll('#screen-shift .shift-tick')).toHaveLength(6);
      expect(vi.getTimerCount()).toBe(0);
      expect(document.querySelector('#screen-shift [role="status"]')!.textContent).toMatch(/Energía|Aire|Suministros|Sin cambios/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaving mid-animation cancels the timers', async () => {
    vi.useFakeTimers();
    try {
      const page = await startStationPage(makeHost(memory()));
      page.show();
      endShift().click();
      vi.advanceTimersByTime(350);
      page.leave();
      vi.advanceTimersByTime(5000);
      expect(document.querySelectorAll('#screen-shift .shift-tick')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  function savedEnd(result: 'won' | 'lost'): StorageLike & { map: Map<string, string> } {
    const storage = memory();
    const state = createStation('end', 'campaign', STATION_CONTENT);
    state.phase = 'ended';
    state.result = result;
    // The save validator wants the shift's own event pending, so the finished states stay on shift 1.
    storage.map.set(STATION_STORAGE_KEY, serializeStation(state));
    return storage;
  }

  it('shows the win end screen from a hand-built won state, with its cause, score terms and a New run that restarts', async () => {
    const storage = savedEnd('won');
    const page = await startStationPage(makeHost(storage));
    page.show();
    expect(shown()).toEqual(['end']);
    const end = document.getElementById('screen-end')!;
    expect(end.querySelector('h2')!.textContent).toBe('The station endures');
    expect(end.querySelector('h2')!.classList.contains('win')).toBe(true);
    expect(end.textContent).toContain('Every shift survived.');
    expect(end.textContent).toContain('Shifts survived: 1 x 100 = 100');
    // One note on the card (the cause), no generic restart line and no second note.
    expect(end.querySelectorAll('.end-note')).toHaveLength(1);
    expect(end.querySelector('.end-note')!.textContent).toBe('Every shift survived.');
    expect(end.textContent).not.toContain('The run is over');
    const again = end.querySelector<HTMLButtonElement>('[data-choice="new-run"]')!;
    expect(again.textContent).toBe('New run');
    again.click();
    expect(shown()).toEqual(['station']);
    expect(games().hidden).toBe(false);
  });

  it('focuses the daily heading after leaving the campaign end, and keeps focus on a language redraw', async () => {
    const focus = HTMLElement.prototype.focus;
    // jsdom can focus inside hidden sections, unlike the browser's station screens.
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options) {
      if (!this.closest('[hidden], [inert]')) focus.call(this, options);
    });
    const page = await startStationPage(makeHost(savedEnd('won')));
    page.show();
    const open = document.querySelector<HTMLButtonElement>('#screen-end [data-action="daily-open"]')!;
    open.focus();
    open.click();
    expect(shown()).toEqual(['station']);
    const heading = document.querySelector('#screen-station h2');
    expect(heading?.textContent).toBe('Daily challenge');
    expect(document.activeElement).toBe(heading);

    const settings = document.getElementById('hud-settings')!;
    settings.focus();
    setLang('es');
    page.refreshText();
    expect(document.querySelector('#screen-station h2')?.textContent).toBe('Reto diario');
    expect(document.activeElement).toBe(settings);
  });

  it('shows the lost end screen in Spanish', async () => {
    setLang('es');
    const page = await startStationPage(makeHost(savedEnd('lost')));
    page.show();
    const end = document.getElementById('screen-end')!;
    expect(end.querySelector('h2')!.textContent).toBe('La estación está perdida');
    expect(end.querySelector('h2')!.classList.contains('lose')).toBe(true);
    expect(end.textContent).not.toMatch(/station./);
  });
});

describe('the daily panel with another tab writing the slot', () => {
  const button = (action: string) => document.querySelector<HTMLButtonElement>(`#screen-station [data-action="${action}"]`)!;
  const dailySave = (date: string, ended = false) => {
    const state = createStation(dailySeed(date), 'daily', STATION_CONTENT);
    if (ended) {
      state.phase = 'ended';
      state.result = 'lost';
    }
    return serializeStation(state);
  };

  it('asks before Play today replaces an unfinished attempt saved since the panel opened', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 10));
    const storage = memory();
    const page = await startStationPage(makeHost(storage));
    page.show();
    button('daily-open').click();

    const saved = dailySave('2026-12-09');
    storage.map.set(STATION_DAILY_KEY, saved);
    button('daily-play').click();

    expect(document.activeElement).toBe(button('daily-no'));
    expect(storage.map.get(STATION_DAILY_KEY)).toBe(saved);
    button('daily-yes').click();
    expect(storage.map.get(STATION_DAILY_KEY)).toBe(dailySave('2026-12-10'));
  });

  it.each([['daily-continue', false], ['daily-last', true]] as const)(
    'redraws a stale %s button when a different date is saved',
    async (action, ended) => {
      const storage = memory();
      storage.map.set(STATION_DAILY_KEY, dailySave('2026-12-08', ended));
      const page = await startStationPage(makeHost(storage));
      page.show();
      button('daily-open').click();

      const stale = button(action);
      const saved = dailySave('2026-12-09');
      storage.map.set(STATION_DAILY_KEY, saved);
      stale.click();

      expect(storage.map.get(STATION_DAILY_KEY)).toBe(saved);
      expect(button('daily-continue').textContent).toBe('Continue (2026-12-09)');
    },
  );
});
