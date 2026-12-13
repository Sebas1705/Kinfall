// The station page. Everything the station needs (its strings, content, controller, screens and CSS)
// lives behind this module, which runPage imports lazily, so the initial bundle carries none of it.
// It adapts the controller's StationUi port to the DOM screens and the shared router.
import type { EndModel } from '@kinfall/core/models/end';
import { buildDailyPanel, codeErrorText, codeIntent } from '@kinfall/core/models/stationDaily';
import type { StationEndModel } from '@kinfall/core/models/station';
import { createStationController } from '@kinfall/core/models/stationController';
import type { StationUi } from '@kinfall/core/models/stationController';
import { t } from '@kinfall/core/platform/i18n';
import { createDailyBook } from '@kinfall/core/platform/stationDaily';
import { parseShareCode, utcDate } from '@kinfall/core/station/daily';
import { registerStrings } from '@kinfall/core/platform/registerStrings';
import type { StorageLike } from '@kinfall/core/platform/runStorage';
import { stationEn, stationEs } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import type { Router } from '../router';
import { randomSeed } from '../screens/title';
import { renderEnd } from '../screens/end';
import { confirmInline, el } from '../screens/dom';
import { byId } from '../settings';
import { decorateDailyEnd, renderDailyPanel } from './dailyPanel';
import { renderShift, stopShift } from './shiftScreen';
import { closeStationSheet, renderStation } from './stationScreen';
import type { StationHandlers } from './stationScreen';
// Inlined and injected when the page starts (as the art does): a plain CSS import would put a stylesheet
// preload map in the initial bundle, which has no room for it.
import stationCss from './station.css?inline';

/**
 * What the page needs from the run page: the router, the live region and the storage. It finds its
 * own sections by id (`screen-station`, `screen-shift`, the shared `screen-end`, `station-sheet`
 * for the build sheet and the shared `save-warning` region), which keeps that lookup out of the
 * initial bundle.
 */
export interface StationHost {
  router: Router;
  announce(message: string): void;
  storage: StorageLike | null;
}

export interface StationHandle {
  /** True from `show()` until `leave()`: the station owns the screen (and the language refresh). */
  readonly active: boolean;
  /** Resumes the saved campaign (or starts one) and shows its screen. */
  show(): void;
  /** Re-renders the visible screen after a language change. */
  refreshText(): void;
  /** Leaves the station; the save stays. */
  leave(): void;
}

/** Adds the station stylesheet once. */
function installStyles(): void {
  if (document.getElementById('station-css')) return;
  const style = document.createElement('style');
  style.id = 'station-css';
  style.textContent = stationCss;
  document.head.append(style);
}

function heading(text: string): HTMLElement {
  return el('h2', { class: 'screen-heading', 'data-screen-heading': true, tabindex: '-1' }, text);
}

/** The shared end screen takes Kinfall's EndModel; the station's score terms become its stats. */
function toEndModel(m: StationEndModel): EndModel {
  return { result: m.result, title: m.title, score: m.score, stats: m.lines.map((l) => ({ label: l.label, value: Number(l.value) })) };
}

export async function startStationPage(host: StationHost): Promise<StationHandle> {
  registerStrings(stationEn, stationEs);
  installStyles();
  const stationSection = byId('screen-station');
  const shiftSection = byId('screen-shift');
  const endSection = byId('screen-end');
  const box = byId('save-warning').querySelector<HTMLElement>('.save-warning');
  const boxText = box?.querySelector('p');
  const dismiss = box?.querySelector('button');
  let warnReason: string | null = null;
  /** The campaign's warning while it is the player's to see: a visit to the daily hides it, coming back restores it. */
  let campaignWarning: string | null = null;
  dismiss?.addEventListener('click', () => {
    warnReason = null;
    if (place === 'campaign') campaignWarning = null;
    if (box) box.hidden = true;
  });
  const renderWarning = () => {
    if (!box || !boxText || warnReason === null) return;
    boxText.textContent = t('station.saveFailed', { reason: warnReason.replace(/[.\s]+$/, '') });
    if (dismiss) dismiss.textContent = t('save.dismiss');
    box.hidden = false;
  };
  const warn = (reason: string) => {
    warnReason = reason;
    if (place === 'campaign') campaignWarning = reason;
    renderWarning();
  };

  // "Games" (back to the hub) is offered on the station and its end screen, never on the shift report.
  const games = byId<HTMLButtonElement>('hud-games');
  let active = false;
  const goto = (id: 'station' | 'shift' | 'end', opts?: { focus: boolean }, focusSelector?: string) => {
    host.router.show(id, focusSelector, opts);
    games.hidden = id === 'shift';
    // The router already refreshed the layout; the button changed after that, so ask once more.
    window.dispatchEvent(new Event('resize'));
  };

  // Three places: the campaign, the daily's panel and a daily run. The campaign keeps its controller while the daily
  // is on screen, so coming back needs no reload (which blocked storage could not do).
  let place: 'campaign' | 'panel' | 'daily' = 'campaign';
  // On a damaged daily slot there must still be a way back that keeps it.
  const dailyBackButton = (): HTMLElement | null => {
    if (place !== 'daily') return null;
    const back = el('button', { type: 'button', class: 'secondary', 'data-action': 'daily-back' }, t('station.daily.back'));
    back.addEventListener('click', () => backToCampaign());
    return back;
  };

  // A corrupt save leaves the controller without a state; the page then offers to discard it.
  let corrupt = false;
  const renderCorrupt = (focus = true) => {
    const discard = el('button', { type: 'button', class: 'secondary', 'data-action': 'discard' }, t('station.save.discard'));
    discard.addEventListener('click', () =>
      confirmInline(discard, {
        question: t('station.save.discardAsk'),
        yes: t('station.save.discard'),
        no: t('station.save.keep'),
        yesAction: 'discard-yes',
        noAction: 'discard-no',
        onYes: () => {
          corrupt = false;
          controller.discardSave();
        },
      }),
    );
    stationSection.replaceChildren(
      el('div', { class: 'screen-primary' }, heading(t('screen.station')), el('p', {}, t('station.save.corrupt'))),
      el('div', { class: 'screen-rail' }, discard, dailyBackButton()),
    );
    goto('station', { focus });
  };

  const book = createDailyBook(host.storage, STATION_CONTENT);
  const today = () => utcDate(Date.now());

  const handlers: StationHandlers = {
    openDaily: () => openPanel(),
    back: () => backToCampaign(),
    select: (slot) => controller.select(slot),
    act: (action) => controller.act(action),
    endPlan: () => controller.endPlan(),
    abandon: () => controller.newCampaign(),
    selected: () => controller.selected(),
    actions: () => controller.actions(),
  };
  // A redraw after a language change must neither replay the shift animation nor take the focus.
  let refreshing = false;

  const ui: StationUi = {
    showStation(m, opts) {
      corrupt = false;
      stopShift(shiftSection);
      renderStation(stationSection, m, handlers);
      goto('station', opts);
    },
    showShift(m) {
      const hadFocus = shiftSection.contains(document.activeElement);
      stopShift(shiftSection);
      renderShift(shiftSection, m, { continue: () => controller.continue() }, { instant: refreshing });
      goto('shift', refreshing ? { focus: false } : undefined, '[data-action="continue"]');
      if (refreshing && hadFocus) shiftSection.querySelector<HTMLElement>('[data-action="continue"]')?.focus();
    },
    showEnd(m) {
      stopShift(shiftSection);
      renderEnd(endSection, toEndModel(m), () => controller.newCampaign());
      // The shared screen says "New run" and its generic note; the station's own words and the cause replace them (one note, no duplicate).
      if (m.daily) {
        decorateDailyEnd(endSection, m, { retry: () => controller.newCampaign(), back: backToCampaign, announce: (msg) => host.announce(msg) });
      } else {
        endSection.querySelector('[data-choice="new-run"]')!.textContent = t('station.end.again');
        endSection.querySelector('.end-note')!.textContent = m.cause;
        const daily = el('button', { type: 'button', class: 'secondary', 'data-action': 'daily-open' }, t('station.daily.title'));
        daily.addEventListener('click', () => openPanel());
        endSection.querySelector('.screen-rail')!.append(daily);
      }
      goto('end', refreshing ? { focus: false } : undefined);
    },
    showSavePrompt(kind, error) {
      if (kind === 'unavailable') {
        warn(error);
        return;
      }
      corrupt = true;
      renderCorrupt();
    },
    announce: (message) => host.announce(message),
    saveFailed: warn,
  };
  const create = (daily?: { date: string; fresh: boolean }) =>
    createStationController({
      content: STATION_CONTENT,
      storage: host.storage,
      ui,
      newSeed: randomSeed,
      daily: daily ? { ...daily, book } : undefined,
    });
  const campaign = create();
  let controller = campaign;
  let campaignStarted = false;

  function clearScreens(): void {
    stopShift(shiftSection);
    closeStationSheet(stationSection);
    corrupt = false;
    if (box && warnReason !== null) box.hidden = true;
    warnReason = null;
  }

  function showPanel(focus: boolean): void {
    renderDailyPanel(stationSection, buildDailyPanel(book, today()), panelHandlers);
    goto('station', { focus });
  }

  function openPanel(): void {
    clearScreens();
    place = 'panel';
    showPanel(true);
  }

  function playDaily(date: string, fresh: boolean): void {
    clearScreens();
    place = 'daily';
    controller = create({ date, fresh });
    controller.start();
  }

  function startCampaign(): void {
    place = 'campaign';
    controller = campaign;
    campaignStarted = true;
    campaign.start();
  }

  function backToCampaign(): void {
    clearScreens();
    if (!campaignStarted) return startCampaign();
    place = 'campaign';
    controller = campaign;
    campaign.refresh();
    // The controller warns once per streak of failed saves, so it will not say this again.
    warnReason = campaignWarning;
    renderWarning();
    document.querySelector<HTMLElement>('#screen-station:not([hidden]) [data-screen-heading], #screen-end:not([hidden]) [data-screen-heading]')?.focus();
  }

  const panelHandlers = {
    // The date is read at the press: the panel may have been open across midnight.
    playToday() {
      const play = () => playDaily(today(), true);
      if (book.saved()?.ended === false) return play;
      play();
      return null;
    },
    resume(date: string) {
      if (book.saved()?.date === date) playDaily(date, false);
      else showPanel(true);
    },
    code(text: string) {
      const parsed = parseShareCode(text, today());
      if (!parsed.ok) return { error: codeErrorText(parsed.error) };
      const intent = codeIntent(book, parsed.date);
      const play = () => playDaily(parsed.date, intent !== 'resume');
      if (intent === 'confirm') return { confirm: play };
      play();
      return null;
    },
    back: backToCampaign,
    announce: (message: string) => host.announce(message),
  };

  return {
    get active() {
      return active;
    },
    show() {
      active = true;
      clearScreens();
      startCampaign();
    },
    refreshText() {
      renderWarning();
      if (place === 'panel') showPanel(false);
      else if (corrupt) renderCorrupt(false);
      else {
        refreshing = true;
        try {
          controller.refresh();
        } finally {
          refreshing = false;
        }
      }
    },
    leave() {
      active = false;
      stopShift(shiftSection);
      closeStationSheet(stationSection);
      // Hide the box only when it holds this page's save notice (it is shared with Kinfall's save warning).
      if (box && warnReason !== null) box.hidden = true;
      warnReason = null;
    },
  };
}
