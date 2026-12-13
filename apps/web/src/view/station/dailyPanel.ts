// The daily challenge's web screens: the panel (today, the saved attempt, a code) and what the end screen of a daily
// offers (the text card, share, copy, try again, back to the campaign).
import type { StationEndModel } from '@kinfall/core/models/station';
import type { DailyPanelModel } from '@kinfall/core/models/stationDaily';
import { t } from '@kinfall/core/platform/i18n';
import { confirmInline, el } from '../screens/dom';

export interface DailyPanelHandlers {
  /** Starts today or returns the action to run after confirmation. */
  playToday(): (() => void) | null;
  resume(date: string): void;
  /** Returns what is wrong with the code, or a request to confirm, or nothing when the code was taken. */
  code(text: string): { error: string } | { confirm: () => void } | null;
  back(): void;
  announce(message: string): void;
}

const button = (action: string, label: string, cls = 'secondary') =>
  el('button', { type: 'button', class: `${cls} station-order`, 'data-action': action }, label);

/** Asks before leaving an unfinished attempt. */
function ask(trigger: HTMLButtonElement, onYes: () => void): void {
  confirmInline(trigger, {
    question: t('station.daily.replaceAsk'),
    yes: t('station.daily.replaceYes'),
    no: t('station.save.keep'),
    yesAction: 'daily-yes',
    noAction: 'daily-no',
    onYes,
  });
}

export function renderDailyPanel(host: HTMLElement, model: DailyPanelModel, h: DailyPanelHandlers): void {
  // A redraw (a language change) keeps what was typed.
  const typed = host.querySelector<HTMLInputElement>('.daily-code input')?.value ?? '';

  const today = button('daily-play', t('station.daily.playToday'), 'primary');
  today.addEventListener('click', () => {
    const confirm = h.playToday();
    if (confirm) ask(today, confirm);
  });
  const rail = el('div', { class: 'screen-rail' }, today);
  for (const [action, entry] of [
    ['daily-continue', model.resume],
    ['daily-last', model.last],
  ] as const) {
    if (!entry) continue;
    const b = button(action, entry.label);
    b.addEventListener('click', () => h.resume(entry.date));
    rail.append(b);
  }
  const back = button('daily-back', t('station.daily.back'));
  back.addEventListener('click', () => h.back());
  rail.append(back);

  const input = el('input', { type: 'text', id: 'daily-code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '32', placeholder: 'KF-S1-…' });
  input.value = typed;
  const error = el('p', { class: 'station-reason', id: 'daily-error', hidden: true });
  const submit = el('button', { type: 'submit', class: 'secondary', 'data-action': 'daily-code' }, t('station.daily.codePlay'));
  const form = el('form', { class: 'daily-code' }, el('label', { for: 'daily-code' }, t('station.daily.codeLabel')), input, submit, error);
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    // While the question is open the button is not in the page: a second Enter must not replace it.
    if (!submit.isConnected) return;
    const r = h.code(input.value);
    const message = r && 'error' in r ? r.error : null;
    error.textContent = message ?? '';
    error.hidden = message === null;
    input.toggleAttribute('aria-invalid', message !== null);
    if (message !== null) {
      input.setAttribute('aria-describedby', 'daily-error');
      h.announce(message);
    } else {
      input.removeAttribute('aria-describedby');
      if (r && 'confirm' in r) ask(submit, r.confirm);
    }
  });

  const heading = el('h2', { class: 'screen-heading', 'data-screen-heading': true, tabindex: '-1' }, model.title);
  host.replaceChildren(el('div', { class: 'screen-primary daily-panel' }, heading, el('p', { class: 'station-status' }, model.todayLabel), form), rail);
}

/** Turns the shared end screen (already rendered in `host`) into the daily's. */
export function decorateDailyEnd(
  host: HTMLElement,
  model: StationEndModel,
  h: { retry(): void; back(): void; announce(message: string): void },
): void {
  const card = model.card ?? '';
  const status = el('p', { class: 'daily-feedback' });
  const say = (message: string) => {
    status.textContent = message;
    h.announce(message);
  };
  const actions: HTMLButtonElement[] = [];
  if (typeof navigator.share === 'function') {
    const share = button('card-share', t('station.daily.share'), 'primary');
    let sharing = false;
    share.addEventListener('click', () => {
      if (sharing) return;
      sharing = true;
      // A dismissed share sheet rejects: nothing to report.
      void navigator
        .share({ text: card })
        .catch(() => {})
        .finally(() => {
          sharing = false;
        });
    });
    actions.push(share);
  }
  const copy = button('card-copy', t('station.daily.copy'), actions.length === 0 ? 'primary' : 'secondary');
  copy.addEventListener('click', () => {
    const write = navigator.clipboard?.writeText(card) ?? Promise.reject(new Error('no clipboard'));
    void write.then(
      () => say(t('station.daily.copied')),
      () => say(t('station.daily.copyFailed')),
    );
  });
  const retry = button('daily-retry', t('station.daily.retry'));
  // The second click of a double press must not count a second attempt.
  retry.addEventListener('click', (e) => {
    if (e.detail <= 1) h.retry();
  });
  const back = button('daily-back', t('station.daily.back'));
  back.addEventListener('click', () => h.back());
  const rail = host.querySelector('.screen-rail')!;
  rail.classList.add('daily-end-rail');
  rail.replaceChildren(...actions, copy, retry, back);
  // The card carries the date, the outcome and the score, so the score line and the scene give it their room; the
  // cause stays for a loss.
  host.querySelector('.screen-primary')!.classList.add('daily-end');
  const note = host.querySelector('.end-note')!;
  note.replaceChildren(model.result === 'won' ? '' : model.cause);
  note.after(el('p', { class: 'daily-card' }, card), status);
}
