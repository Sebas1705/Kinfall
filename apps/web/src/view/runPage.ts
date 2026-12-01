// Default page: the run flow (title, map, battle, events and the end screen).
import { CONTENT } from '@kinfall/core/content';
import { getLang, setLang } from '@kinfall/core/platform/i18n';
import { createRunStorage } from '@kinfall/core/platform/runStorage';
import { defaultStorage } from '../platform/webStorage';
import { createBattleDom } from './battleDom';
import { createBattleController } from './controller';
import { lazyBattleView } from './lazyView';
import { startLayout } from './layout';
import type { LayoutHandle } from './layout';
import { createRouter } from './router';
import { wireScreenSheet } from './screenSheets';
import { createRunController } from './runController';
import { createRunUi } from './runUi';
import { bindScreenInput } from './screenInput';
import { initialSeed, randomSeed } from './screens/title';
import { applyI18nAttributes, byId, refreshSheetTexts, wireSettingsButton, wireTextSize } from './settings';
import { wireFullscreenButton } from './fullscreen';
import { initialFocus } from '@kinfall/core/games/registry';
import type { GameId } from '@kinfall/core/games/registry';
import { t } from '@kinfall/core/platform/i18n';
import { readLastGame, writeLastGame } from '../platform/lastGame';
import { renderHub } from './screens/hub';
import type { StationHandle } from './station/stationPage';

/** `hub` opens the game hub; `kinfall` goes straight to Kinfall's title (old deep links); `station` opens the station. */
export function startRunPage(entry: 'hub' | 'kinfall' | 'station' = 'hub'): void {
  const root = byId<HTMLElement>('screens');
  const gamesButton = byId<HTMLButtonElement>('hud-games');
  // The layout driver reads the visible screen from the router, so the router pings it on every change.
  let layout: LayoutHandle | null = null;
  const router = createRouter(root, () => {
    // "Games" leads back to the hub; it is offered on Kinfall's title only (the station page offers it on its own screens).
    gamesButton.hidden = router.current() !== 'title';
    layout?.refresh();
  });
  const ui = createRunUi({
    title: byId('screen-title'),
    map: byId('screen-map'),
    event: byId('screen-event'),
    end: byId('screen-end'),
    battleFooter: byId('battle-footer'),
    warning: byId('save-warning'),
    log: byId('run-log-panel'),
    seed: byId('seed'),
    hudParty: byId('hud-party'),
  });

  // Reduced motion: follows the system and the toggle; screens read the class on <html>.
  const motionToggle = byId<HTMLInputElement>('reduce-motion');
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const applyMotion = (on: boolean) => {
    motionToggle.checked = on;
    document.documentElement.classList.toggle('reduce-motion', on);
  };
  applyMotion(motionQuery?.matches ?? false);
  motionToggle.addEventListener('change', () => applyMotion(motionToggle.checked));
  motionQuery?.addEventListener?.('change', (e) => applyMotion(e.matches));

  // Battle screen: keys and the on-screen pad act only while it is the visible screen, so Escape or
  // Enter on the map, an event or the title never reaches the battle, and arrows still scroll there.
  const battleSection = byId<HTMLElement>('screen-battle');
  const dom = createBattleDom(CONTENT, (onAction) => {
    bindScreenInput(battleSection, router, 'battle', onAction);
  });
  // The footer's keys belong to the button and its confirmation: the battle input layer (a window
  // listener) must not see them, so Escape or arrows there never move the battle selection.
  byId('battle-footer').addEventListener('keydown', (e) => e.stopPropagation());
  const view = lazyBattleView(
    () => import('./battleView').then((m) => m.createBattleView(byId('scene'))),
    (err) => {
      // No WebGL or canvas: the battle stays playable from the text summary, log and menu.
      console.warn('battle scene unavailable', err);
      dom.sceneUnavailable();
    },
  );

  const controller = createRunController({
    content: CONTENT,
    storage: createRunStorage(defaultStorage(), CONTENT),
    router,
    ui,
    newSeed: () => initialSeed(location.search),
    freshSeed: randomSeed,
    createBattle: (hooks) =>
      createBattleController({
        content: CONTENT,
        view,
        ui: dom.ui,
        timers: {
          setTimeout: (fn, ms) => window.setTimeout(fn, ms),
          clearTimeout: (h) => window.clearTimeout(h as number),
        },
        reducedMotion: () => motionToggle.checked,
        ...hooks,
      }),
  });

  // Hub: the focused game survives re-renders (language change) and starts at the last game played.
  const storage = defaultStorage();
  let hubFocus: GameId = initialFocus(readLastGame(storage));
  const renderHubCard = () =>
    renderHub(byId('screen-hub'), {
      focused: hubFocus,
      onFocus: (id) => {
        hubFocus = id;
      },
      onPlay: (id) => {
        hubFocus = id;
        writeLastGame(storage, id);
        if (id === 'simulator') {
          openStation();
          return;
        }
        leaveStation();
        controller.showTitle();
      },
      onSoon: (name) => announce(t('hub.soonAnnounce', { game: name })),
    });
  const renderHubScreen = () => {
    renderHubCard();
    if (busy) showBusy(true);
  };
  // A live region announces a change of text only: repeating the same message clears it first and
  // sets it again a moment later, so a screen reader reads it every time.
  let announceTimer: number | undefined;
  const announce = (message: string) => {
    const live = document.querySelector<HTMLElement>('[data-announcer]');
    if (!live) return;
    window.clearTimeout(announceTimer);
    if (live.textContent !== message) {
      live.textContent = message;
      return;
    }
    live.textContent = '';
    announceTimer = window.setTimeout(() => {
      // Something else (a route announcement) may have taken the region meanwhile: leave it.
      if (live.textContent === '') live.textContent = message;
    }, 60);
  };
  // The station is a lazy chunk, imported on first use and then kept (one in-flight load, forgotten on failure so
  // Play retries). Each Play takes a token and leaving the hub takes it away: a load that finishes for an old
  // token does not start the station unasked.
  let page: StationHandle | null = null;
  let load: Promise<StationHandle> | null = null;
  let token = 0;
  // The save-warning box doubles as the visible status (and is a role="status" region).
  // Only a notice this code set is cleared by it: a Kinfall save warning in the same box is left alone.
  let owned = false;
  const notice = (message: string | null) => {
    const box = document.querySelector<HTMLElement>('#save-warning .save-warning');
    if (!box || (message === null && !owned)) return;
    owned = message !== null;
    box.hidden = message === null;
    if (message !== null) box.querySelector('p')!.textContent = message;
  };
  // Busy follows the load, and is applied to whichever Play button is on screen (the hub re-renders).
  let busy = false;
  const showBusy = (on: boolean) => {
    busy = on;
    const play = document.getElementById('hub-play');
    if (on) play?.setAttribute('aria-busy', 'true');
    else play?.removeAttribute('aria-busy');
  };
  const leaveStation = () => {
    token++;
    showBusy(false);
    page?.leave();
    notice(null);
  };
  const openStation = () => {
    const mine = ++token;
    showBusy(true);
    notice(null);
    announce(t('hub.loading'));
    load ??= import('./station/stationPage').then((m) => m.startStationPage({ router, announce, storage }));
    load
      .then((h) => {
        page = h;
        if (mine === token) h.show();
      })
      .catch(() => {
        if (!page) load = null;
        if (mine === token) notice(t('hub.loadFailed'));
      })
      .then(() => mine === token && showBusy(false));
  };
  const showHub = (focus: boolean) => {
    leaveStation();
    ui.showSeed(null);
    renderHubScreen();
    router.show('hub', undefined, { focus });
  };
  const refreshAll = () => {
    if (router.current() === 'hub') {
      renderHubScreen();
      router.refreshTitle();
    } else if (page?.active) page.refreshText();
    else controller.refreshText();
  };
  gamesButton.addEventListener('click', () => showHub(true));

  wireTextSize(() => {
    refreshAll();
    layout?.refresh();
  });
  // The effective text scale on the web is the app text size (the #text-size slider) over 100.
  const textSize = byId<HTMLInputElement>('text-size');
  layout = startLayout(byId('app'), {
    screen: () => router.current(),
    textScale: () => Number(textSize.value) / 100 || 1,
  });

  const langSelect = byId<HTMLSelectElement>('lang');
  langSelect.value = getLang();
  langSelect.addEventListener('change', () => {
    setLang(langSelect.value === 'es' ? 'es' : 'en');
    applyI18nAttributes();
    refreshSheetTexts();
    refreshAll();
  });

  wireSettingsButton(byId<HTMLButtonElement>('hud-settings'));
  wireScreenSheet({ button: byId<HTMLButtonElement>('hud-run'), screens: root, app: byId('app'), log: byId('run-log-panel') });
  wireFullscreenButton(byId<HTMLButtonElement>('hud-fullscreen'));
  applyI18nAttributes();
  if (entry === 'kinfall') controller.showTitle({ focus: false });
  else {
    if (entry === 'station') hubFocus = 'simulator';
    showHub(false);
    if (entry === 'station') openStation();
  }
}
