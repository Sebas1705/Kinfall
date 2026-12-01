// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '@kinfall/core/platform/i18n';
import type { StorageLike } from '@kinfall/core/platform/runStorage';
import { STATION_STORAGE_KEY } from '@kinfall/core/platform/stationStorage';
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

  it('a corrupt save prompts to discard it, and discarding starts a new campaign', async () => {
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
    expect(document.querySelector('#screen-station button')).toBeNull();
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
