// The daily challenge's view-models: the panel and the text result card. Needs the station strings registered.
import { t } from '../platform/i18n';
import type { DailyBook } from '../platform/stationDaily';
import type { StationStringKey } from '../platform/strings.station';
import { seedDate, shareCode, type CodeError } from '../station/daily';
import { stationScore } from '../station/score';
import type { StationState } from '../station/state';
import type { StationContent } from '../station/types';

export interface DailyPanelModel {
  title: string;
  today: string;
  todayLabel: string;
  /** The unfinished attempt, if there is one. */
  resume: { date: string; label: string } | null;
  /** The finished attempt still in the slot, whose card can be reopened. */
  last: { date: string; label: string } | null;
  /** "Play today" would replace an unfinished attempt, so it asks first. */
  needsConfirm: boolean;
}

export function buildDailyPanel(book: DailyBook, today: string): DailyPanelModel {
  const saved = book.saved();
  const entry = (key: StationStringKey) => (saved ? { date: saved.date, label: t(key, { date: saved.date }) } : null);
  return {
    title: t('station.daily.title'),
    today,
    todayLabel: t('station.daily.today', { date: today }),
    resume: saved && !saved.ended ? entry('station.daily.continue') : null,
    last: saved?.ended ? entry('station.daily.last') : null,
    needsConfirm: saved !== null && !saved.ended,
  };
}

/** What an accepted code does: resume its day's unfinished attempt, ask before leaving another, or start. */
export function codeIntent(book: DailyBook, date: string): 'resume' | 'confirm' | 'new' {
  const saved = book.saved();
  if (!saved || saved.ended) return 'new';
  return saved.date === date ? 'resume' : 'confirm';
}

export function codeErrorText(error: CodeError): string {
  return t(`station.daily.code.${error}`);
}

/** The text card of a finished daily: date and attempt, outcome and score, what was left, and the code. */
export function resultCard(state: StationState, content: StationContent, attempt: number): string {
  const date = seedDate(state.seed) ?? '';
  const survived = state.result === 'lost' ? state.shift - 1 : state.shift;
  const crew = state.crew.length;
  return [
    t('station.card.head', { date, n: attempt }),
    t(state.result === 'won' ? 'station.card.won' : 'station.card.lost', { points: stationScore(state, content) }),
    [
      t(survived === 1 ? 'station.card.shiftOne' : 'station.card.shifts', { n: survived }),
      t(crew === 1 ? 'station.card.crewOne' : 'station.card.crew', { n: crew }),
      t('station.card.hull', { n: state.tier }),
    ].join(' · '),
    t('station.card.code', { code: shareCode(date) }),
  ].join('\n');
}
