// Shift report screen: the six ticks appear one line at a time (about 350 ms each), then the summary
// (resource changes, the event and how it went, crew lost, the next forecast). While it animates the list
// is silent and marked busy; when it ends one polite status carries the whole summary. Continue is the
// only control: pressed during the animation it shows the rest at once, pressed again it moves on.
// Reduced motion renders everything immediately.
import type { ShiftModel } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import { el } from '../screens/dom';

export interface ShiftHandlers {
  continue(): void;
}

/**
 * The page keeps the #reduce-motion checkbox in sync with the system preference and the player's own toggle, so
 * it is the single source of truth (the media query only decides without it, as in tests). Not shared with
 * art/motion.ts on purpose: importing it would split a shared chunk off the initial bundle's preload list.
 */
function reducedMotion(doc: Document): boolean {
  const box = doc.getElementById('reduce-motion');
  if (box instanceof HTMLInputElement) return box.checked;
  return doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Time between two ticks appearing. */
export const TICK_MS = 350;
/** Delay before the summary is put into the live region. */
export const ANNOUNCE_MS = 100;

const timers = new WeakMap<HTMLElement, number>();

/** Cancels the animation running in `host`, if any (a redraw, a language change or leaving the screen). */
export function stopShift(host: HTMLElement): void {
  const id = timers.get(host);
  if (id !== undefined) window.clearTimeout(id);
  timers.delete(host);
}

interface SummaryPart {
  text: string;
  forecast?: boolean;
}

function summaryParts(model: ShiftModel): SummaryPart[] {
  const out: SummaryPart[] = [];
  out.push({ text: model.deltas.length > 0 ? model.deltas.map((d) => d.label).join(', ') : t('station.report.noChange') });
  out.push({ text: model.event ? model.event.outcome : t('station.report.noEvent') });
  if (model.offlineLine) out.push({ text: model.offlineLine });
  out.push({ text: model.lostLine ?? t('station.report.noCrewLost') });
  if (model.next) out.push({ text: `${t('station.report.next')}: ${model.next.text}`, forecast: true });
  return out;
}

/** `instant` shows everything at once (a redraw after a language change must not replay the animation). */
export function renderShift(host: HTMLElement, model: ShiftModel, h: ShiftHandlers, opts: { instant?: boolean } = {}): void {
  stopShift(host);

  const list = el('ol', { class: 'shift-ticks', 'aria-label': t('station.report.title', { n: model.shift }) });
  const summaryBox = el('div', { class: 'shift-summary-slot' });
  // Landscape console: the summary is shown in the rail under Continue (CSS swaps the copies), so the six ticks have the
  // whole primary region. Only one copy is ever displayed, so it is read once.
  const asideBox = el('div', { class: 'shift-aside' });
  const status = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const parts = summaryParts(model);

  const addTick = (i: number): void => {
    const tk = model.ticks[i]!;
    list.append(
      el(
        'li',
        { class: 'shift-tick' },
        el('span', { class: 'shift-tick-n' }, t('station.tick', { n: tk.n })),
        // The values, then (only when something was dark) the offline count, which CSS sets beside the tick number.
        ...tk.lines.map((line, k) => el('span', { class: `shift-tick-line${k > 0 ? ' shift-tick-offline' : ''}` }, line)),
      ),
    );
  };

  let shown = 0;
  let finished = false;
  let continued = false;

  const finish = (): void => {
    if (finished) return;
    stopShift(host);
    while (shown < model.ticks.length) addTick(shown++);
    finished = true;
    list.removeAttribute('aria-busy');
    const summary = (): HTMLElement =>
      el(
        'div',
        { class: 'shift-summary' },
        ...parts.map((p) => el('p', p.forecast ? { class: 'station-forecast' } : {}, p.text)),
      );
    summaryBox.replaceChildren(summary());
    asideBox.replaceChildren(summary());
    // The summary can sit below the fold of a short screen: bring it into view (nearest: no jump when it already is).
    (asideBox.getClientRects().length > 0 ? asideBox : summaryBox).scrollIntoView?.({ block: 'nearest' });
    // One announcement of the whole summary, after the animation. The text goes in once the region is in the
    // page (a region that already holds text when it is inserted is not announced), and the parts are joined
    // with full stops so a screen reader pauses between them.
    const text = `${parts.map((p) => p.text.replace(/[.\s]+$/, '')).join('. ')}.`;
    timers.set(host, window.setTimeout(() => {
      timers.delete(host);
      if (status.isConnected) status.textContent = text;
    }, ANNOUNCE_MS));
  };

  const step = (): void => {
    addTick(shown++);
    if (shown >= model.ticks.length) finish();
    else timers.set(host, window.setTimeout(step, TICK_MS));
  };

  const go = el('button', { type: 'button', class: 'primary', 'data-action': 'continue' }, t('station.continue'));
  go.addEventListener('click', () => {
    if (!finished) {
      finish();
      return;
    }
    if (continued) return;
    continued = true;
    h.continue();
  });

  host.replaceChildren(
    el(
      'div',
      { class: 'screen-primary' },
      el('h2', { class: 'screen-heading', 'data-screen-heading': true, tabindex: '-1' }, model.daily ? `${t('station.report.title', { n: model.shift })} · ${model.daily.heading}` : t('station.report.title', { n: model.shift })),
      list,
      summaryBox,
      status,
    ),
    el('div', { class: 'screen-rail' }, go, asideBox),
  );

  if (opts.instant || reducedMotion(host.ownerDocument) || model.ticks.length === 0) {
    finish();
  } else {
    list.setAttribute('aria-busy', 'true');
    timers.set(host, window.setTimeout(step, TICK_MS));
  }
}
