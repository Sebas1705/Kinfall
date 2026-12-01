// The station page. Everything the station needs (its strings, content, controller and, in the
// following tasks, its screens and CSS) lives behind this module, which runPage imports lazily, so
// the initial bundle carries none of it. This first cut renders only the screen headings: the
// screens themselves arrive in the next task.
import { createStationController } from '@kinfall/core/models/stationController';
import type { StationUi } from '@kinfall/core/models/stationController';
import { registerStrings, t } from '@kinfall/core/platform/i18n';
import type { StorageLike } from '@kinfall/core/platform/runStorage';
import { stationEn, stationEs } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import type { Router } from '../router';
import { randomSeed } from '../screens/title';
import { byId } from '../settings';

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

function heading(text: string): HTMLElement {
  const h = document.createElement('h2');
  h.textContent = text;
  return h;
}

export async function startStationPage(host: StationHost): Promise<StationHandle> {
  registerStrings(stationEn, stationEs);
  const stationSection = byId('screen-station');
  const shiftSection = byId('screen-shift');
  const endSection = byId('screen-end');
  const box = byId('save-warning').querySelector<HTMLElement>('.save-warning');
  const boxText = box?.querySelector('p');
  const dismiss = box?.querySelector('button');
  let warnReason: string | null = null;
  dismiss?.addEventListener('click', () => {
    warnReason = null;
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
    renderWarning();
  };

  // "Games" (back to the hub) is offered on the station and its end screen, never on the shift report.
  const games = byId<HTMLButtonElement>('hud-games');
  let active = false;
  const goto = (id: 'station' | 'shift' | 'end', opts?: { focus: boolean }) => {
    host.router.show(id, undefined, opts);
    games.hidden = id === 'shift';
    // The router already refreshed the layout; the button changed after that, so ask once more.
    window.dispatchEvent(new Event('resize'));
  };

  // A corrupt save leaves the controller without a state; the page then offers to discard it.
  let corrupt = false;
  const renderCorrupt = (focus = true) => {
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'secondary';
    discard.textContent = t('station.save.discard');
    discard.addEventListener('click', () => {
      corrupt = false;
      controller.discardSave();
    });
    const note = document.createElement('p');
    note.textContent = t('station.save.corrupt');
    stationSection.replaceChildren(heading(t('screen.station')), note, discard);
    goto('station', { focus });
  };

  const ui: StationUi = {
    showStation(_m, opts) {
      corrupt = false;
      stationSection.replaceChildren(heading(t('screen.station')));
      goto('station', opts);
    },
    showShift() {
      shiftSection.replaceChildren(heading(t('screen.shift')));
      goto('shift');
    },
    showEnd(m) {
      endSection.replaceChildren(heading(m.title));
      goto('end');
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
  const controller = createStationController({
    content: STATION_CONTENT,
    storage: host.storage,
    ui,
    newSeed: randomSeed,
  });

  return {
    get active() {
      return active;
    },
    show() {
      active = true;
      controller.start();
    },
    refreshText() {
      renderWarning();
      if (corrupt) renderCorrupt(false);
      else controller.refresh();
    },
    leave() {
      active = false;
      // Hide the box only when it holds this page's save notice (it is shared with Kinfall's save warning).
      if (box && warnReason !== null) box.hidden = true;
      warnReason = null;
    },
  };
}
