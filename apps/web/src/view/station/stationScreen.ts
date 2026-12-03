// Station planning screen: DOM rendering of the StationModel. The primary region holds the status line,
// the resource bars and the slot grid (5 columns by 4 rows, slot = row * 5 + column, like the state's slots).
// The rail holds Orders left, End shift, the orders for the selected slot, the pending event and the station, and
// Abandon campaign; the sheet store holds the slot detail, the mark legend, the crew list and the forecast.
// Everything is redrawn from the model on each change, and the focus is put back where it was (a cell, or the same
// order button) so keyboard and screen-reader users keep their place.
import type { SlotAction, SlotCell, StationModel } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { confirmInline, el, sheetStore } from '../screens/dom';
import type { SheetHandle } from '../sheet';
import { openBuildSheet } from './buildSheet';

export interface StationHandlers {
  select(slot: number | null): void;
  act(action: SlotAction): void;
  endPlan(): void;
  /** Drops the campaign in progress and starts a new one (asked for twice in the rail). */
  abandon(): void;
  selected(): number | null;
  actions(): SlotAction[];
}

const COLUMNS = 5;
const ROWS = 4;
const LOW = 10;
/** Where a bar is full. The bars are a glance aid only: the text beside them carries the value. */
const BAR_MAX = { power: 100, air: 100, supplies: 100, credits: 200 } as const;
/** Orders that belong to a slot (the rest are station-wide). */
const SLOT_ORDERS = new Set(['build', 'upgrade', 'repair', 'assign', 'mode']);

let nextId = 0;
/** A second activation of the same order this soon after the first is a double click or a held key, not a new order. */
const REPEAT_GUARD_MS = 400;
const lastActs = new WeakMap<HTMLElement, { key: string; at: number }>();
const sheets = new WeakMap<HTMLElement, SheetHandle>();
/** The abandon question ignores its yes this long: a second tap or a held key is not an answer to it. */
const ARM_MS = 500;

/**
 * Asks before dropping the campaign. The question takes the place of its trigger, so a double tap or double click
 * must not reach the destructive button: it opens away from the spot that was activated, and it only answers to a
 * single activation made once the question has been up for a moment.
 */
function askAbandon(trigger: HTMLButtonElement, onYes: () => void): void {
  const spot = trigger.getBoundingClientRect();
  const rail = trigger.closest('.screen-rail')!;
  const at = performance.now();
  confirmInline(trigger, {
    question: t('station.abandonAsk'),
    yes: t('station.abandonYes'),
    no: t('station.abandonNo'),
    yesAction: 'abandon-yes',
    noAction: 'abandon-no',
    onYes: (e) => {
      if (performance.now() - at >= ARM_MS && (e as MouseEvent).detail < 2) onYes();
    },
  });
  // Where the question lands depends on how the rail is anchored (scrolled to its end, centred or from the top).
  // Its buttons are stacked with at least the trigger's height between them, so in one of the two orders the
  // destructive one is clear of that spot.
  const yes = rail.querySelector<HTMLElement>('[data-action="abandon-yes"]')!;
  const no = rail.querySelector<HTMLElement>('[data-action="abandon-no"]')!;
  const row = yes.parentElement!;
  row.style.rowGap = `${spot.height + 8}px`;
  for (const order of [[yes, no], [no, yes]]) {
    row.append(...order);
    rail.scrollTop = rail.scrollHeight;
    no.focus();
    const r = yes.getBoundingClientRect();
    if (r.top >= spot.bottom || r.bottom <= spot.top) return;
  }
}

const moduleName = (id: string): string => t(`station.module.${id}.name` as StationStringKey);

/** Closes the build sheet of `host`, if one is open (a redraw, a language change or leaving the station). */
export function closeStationSheet(host: HTMLElement): void {
  sheets.get(host)?.close();
}

const VOWEL = /[aeiouyáéíóúü]/i;
/**
 * Long words get one soft hyphen near their middle, at a vowel followed by a consonant, so a name that does not
 * fit a narrow cell breaks like "Inverna-dero" and not anywhere. Only the visible text carries it: the cell's
 * aria-label is the plain name.
 */
export function softBreaks(text: string): string {
  const v = (ch: string | undefined): boolean => ch !== undefined && VOWEL.test(ch);
  return text.replace(/\p{L}{8,}/gu, (word) => {
    const mid = word.length / 2;
    // Preferred: before a consonant that starts a syllable (vowel, consonant, vowel); else between two consonants.
    const tiers = [(i: number) => v(word[i - 1]) && !v(word[i]) && v(word[i + 1]), (i: number) => !v(word[i - 1]) && !v(word[i])];
    for (const fits of tiers) {
      let best = -1;
      for (let i = 3; i <= word.length - 3; i++) if (fits(i) && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
      if (best >= 0) return `${word.slice(0, best)}\u00AD${word.slice(best)}`;
    }
    return word;
  });
}

function cellContent(cell: SlotCell): Node[] {
  if (cell.state === 'locked') {
    return [el('span', { class: 'cell-glyph', 'aria-hidden': 'true' }, 'x'), el('span', { class: 'cell-text' }, softBreaks(t('station.grid.locked')))];
  }
  if (cell.state === 'empty') {
    return [el('span', { class: 'cell-glyph', 'aria-hidden': 'true' }, '+'), el('span', { class: 'cell-text' }, softBreaks(t('station.grid.empty')))];
  }
  const name = moduleName(cell.moduleId!);
  const status = cell.offline ? t('station.cell.offline') : `${cell.health}%`;
  const parts: Node[] = [
    el('span', { class: 'cell-glyph', 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase()),
    el('span', { class: 'cell-text' }, softBreaks(name)),
    el('span', { class: 'cell-meta' }, `L${cell.level} · ${status}`),
  ];
  if (cell.crewNeeded! > 0 || cell.crew! > 0) {
    parts.push(el('span', { class: 'cell-meta' }, cell.crewNeeded! > 0 ? `${cell.crew}/${cell.crewNeeded}` : `${cell.crew}`));
  }
  // Shapes, not colours: the compact cell drops the numbers, so trouble keeps a mark of its own on the face
  // (offline, damaged, short of crew). The numbers stay in the cell's name and in the details sheet.
  const mark = cell.offline ? '×' : `${cell.health! < 100 ? '!' : ''}${cell.crew! < cell.crewNeeded! ? '○' : ''}`;
  if (mark) parts.push(el('span', { class: 'cell-mark', 'aria-hidden': 'true' }, mark));
  return parts;
}

function bars(model: StationModel): HTMLElement {
  const list = el('ul', { class: 'station-bars' });
  for (const r of model.resources) {
    const low = r.id !== 'credits' && r.value <= LOW;
    const fill = el('span', { class: 'station-bar-fill' });
    fill.style.setProperty('--fill', `${Math.max(0, Math.min(100, Math.round((r.value / BAR_MAX[r.id]) * 100)))}%`);
    const delta = r.delta !== null && r.delta !== 0 ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : '';
    list.append(
      el(
        'li',
        { class: `station-bar${low ? ' station-bar--low' : ''}`, 'data-resource': r.id },
        el('span', { class: 'station-bar-text' }, `${r.label}${delta}`, low ? ` · ${t('station.low')}` : null),
        el('span', { class: 'station-bar-track', 'aria-hidden': 'true' }, fill),
      ),
    );
  }
  return list;
}

function slotDetail(model: StationModel, selected: number | null): HTMLElement {
  const cell = selected === null ? undefined : model.slots[selected];
  const box = el('section', { class: 'station-detail' }, el('h3', {}, t('station.detail.slot')));
  const legend = el('p', { class: 'station-legend' }, t('station.detail.legend'));
  if (!cell) {
    box.append(el('p', {}, t('station.detail.none')), legend);
    return box;
  }
  box.append(el('p', {}, cell.label));
  if (cell.idle) box.append(el('p', {}, t('station.detail.idle')));
  if (cell.moduleId) box.append(el('p', {}, t(`station.module.${cell.moduleId}.desc` as StationStringKey)));
  if (cell.mode) box.append(el('p', {}, `${t('station.order.mode')}: ${t(`station.mode.${cell.mode}` as StationStringKey)}`));
  box.append(legend);
  return box;
}

function crewList(model: StationModel): HTMLElement {
  const box = el('section', { class: 'station-crew' }, el('h3', {}, t('station.crew.title')));
  if (model.crew.length === 0) {
    box.append(el('p', {}, t('station.crew.none')));
    return box;
  }
  box.append(
    el(
      'ul',
      {},
      ...model.crew.map((c) => el('li', {}, `${c.label}, ${c.slot === null ? t('station.crew.free') : t('station.crew.at', { n: c.slot + 1 })}`)),
    ),
  );
  return box;
}

/** Makes `slot` the grid's one tab stop and focuses it. */
function focusCell(host: HTMLElement, slot: number): void {
  const cells = [...host.querySelectorAll<HTMLElement>('[role="gridcell"]')];
  const target = cells[slot];
  if (!target) return;
  for (const c of cells) c.tabIndex = c === target ? 0 : -1;
  target.focus();
}

/** Renders `model` into `host` (the station section) and keeps the focus where the player had it. */
export function renderStation(host: HTMLElement, model: StationModel, h: StationHandlers): void {
  closeStationSheet(host);
  const doc = host.ownerDocument;
  const active = doc.activeElement instanceof HTMLElement && host.contains(doc.activeElement) ? doc.activeElement : null;
  const restoreKey = active?.dataset.key ?? null;
  const restoreSlot = active?.dataset.slot !== undefined ? Number(active.dataset.slot) : null;

  const selected = h.selected();
  const actions = h.actions();
  // The grid's previous tab stop is where the player last was, once the selection and the focused control are gone.
  const lastSlot = host.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')?.dataset.slot;
  const rovingSlot = restoreSlot ?? selected ?? Number(lastSlot ?? 0);

  // ---- the grid ----
  const cellEls: HTMLElement[] = model.slots.map((cell) => {
    const locked = cell.state === 'locked';
    const b = el(
      'button',
      {
        type: 'button',
        role: 'gridcell',
        class: `station-cell station-cell--${cell.state}${cell.offline ? ' station-cell--offline' : ''}`,
        'data-slot': String(cell.slot),
        'data-state': cell.state,
        'aria-label': cell.label,
        'aria-selected': selected === cell.slot ? 'true' : 'false',
        'aria-disabled': locked ? 'true' : undefined,
        tabindex: cell.slot === rovingSlot ? '0' : '-1',
      },
      ...cellContent(cell),
    );
    b.addEventListener('click', () => activate(cell.slot));
    return b;
  });
  const rows: HTMLElement[] = [];
  for (let r = 0; r < ROWS; r++) rows.push(el('div', { role: 'row', class: 'station-row' }, ...cellEls.slice(r * COLUMNS, (r + 1) * COLUMNS)));
  const grid = el('div', { role: 'grid', class: 'station-grid', 'aria-label': t('station.grid.label') }, ...rows);

  const moveTo = (slot: number): void => focusCell(host, slot);

  grid.addEventListener('keydown', (ev) => {
    const cell = ev.target instanceof HTMLElement ? ev.target.closest<HTMLElement>('[role="gridcell"]') : null;
    if (!cell) return;
    const slot = Number(cell.dataset.slot);
    const row = Math.floor(slot / COLUMNS);
    const col = slot % COLUMNS;
    let next: number | null = null;
    switch (ev.key) {
      case 'ArrowRight':
        next = row * COLUMNS + ((col + 1) % COLUMNS);
        break;
      case 'ArrowLeft':
        next = row * COLUMNS + ((col + COLUMNS - 1) % COLUMNS);
        break;
      case 'ArrowDown':
        next = Math.min(ROWS - 1, row + 1) * COLUMNS + col;
        break;
      case 'ArrowUp':
        next = Math.max(0, row - 1) * COLUMNS + col;
        break;
      case 'Home':
        next = row * COLUMNS;
        break;
      case 'End':
        next = row * COLUMNS + COLUMNS - 1;
        break;
      case 'Enter':
        // Handled here (not through the native click) so a held key cannot repeat the order.
        ev.preventDefault();
        if (!ev.repeat) activate(slot);
        return;
      default:
        return;
    }
    ev.preventDefault();
    moveTo(next);
  });

  /** Selects the slot; an empty one then opens the build picker. */
  function activate(slot: number): void {
    h.select(slot);
    const cell = host.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
    if (cell?.dataset.state === 'empty') openBuild(slot, cell);
  }

  function openBuild(slot: number, opener: HTMLElement): void {
    const handle = openBuildSheet(slot, h.actions(), (a) => h.act(a), opener);
    sheets.set(host, handle);
  }

  // ---- the rail ----
  let ended = false;
  // Not natively disabled: it stays focusable (so the focus restore cannot fall through) and says why in text.
  const endReasonId = `station-reason-${++nextId}`;
  const endShift = el(
    'button',
    {
      type: 'button',
      class: 'primary',
      'data-action': 'end-shift',
      'data-key': 'end-shift',
      'aria-disabled': model.canEndPlan ? undefined : 'true',
      'aria-describedby': model.canEndPlan ? undefined : endReasonId,
    },
    t('station.order.endPlan'),
  );
  endShift.addEventListener('click', () => {
    // The screen is replaced when the shift ends; until then a second activation must not run it again.
    if (!model.canEndPlan || ended) return;
    ended = true;
    h.endPlan();
  });

  const orderButton = (a: SlotAction): HTMLElement => {
    const reasonId = a.enabled ? null : `station-reason-${++nextId}`;
    const b = el(
      'button',
      {
        type: 'button',
        class: 'secondary station-order',
        'data-key': JSON.stringify(a.order),
        'aria-disabled': a.enabled ? undefined : 'true',
        'aria-describedby': reasonId ?? undefined,
      },
      a.label,
    );
    b.addEventListener('click', () => {
      const key = JSON.stringify(a.order);
      const now = performance.now();
      // The redrawn button receives the second click of a double click: let it through only once the guard has passed.
      const last = lastActs.get(host);
      if (a.enabled && last?.key === key && now - last.at < REPEAT_GUARD_MS) return;
      if (a.enabled) lastActs.set(host, { key, at: now });
      h.act(a);
    });
    return el('div', { class: 'station-order-item' }, b, reasonId ? el('p', { class: 'station-reason', id: reasonId }, a.reason ?? '') : null);
  };
  const group = (kind: string, title: string, items: HTMLElement[]): HTMLElement | null =>
    items.length === 0 ? null : el('div', { class: `station-group ${kind}`, role: 'group', 'aria-label': title }, el('h3', {}, title), ...items);

  const slotActions = actions.filter((a) => SLOT_ORDERS.has(a.order.type) && a.order.type !== 'build');
  const globalOrders = actions.filter((a) => a.order.type === 'hull' || a.order.type === 'recruit');
  const responses = actions.filter((a) => a.order.type === 'respond');
  const selectedCell = selected === null ? undefined : model.slots[selected];

  const buildOpen =
    selectedCell?.state === 'empty'
      ? el('div', { class: 'station-order-item' }, el('button', { type: 'button', class: 'secondary station-order', 'data-action': 'build-open', 'data-key': 'build-open' }, t('station.build.open')))
      : null;
  buildOpen?.querySelector('button')!.addEventListener('click', (ev) => openBuild(selected!, ev.currentTarget as HTMLElement));

  // The pending event: named in the heading, with what happens if nothing is done, or with the response given.
  const eventGroup = (): HTMLElement | null => {
    const r = model.response;
    if (!r) return null;
    const chosen = r.chosen !== null ? r.options.find((o) => o.id === r.chosen)?.label : undefined;
    const note =
      chosen !== undefined
        ? t('station.response.chosen', { name: chosen })
        : responses.length > 0 && r.defaultOutcome !== null
          ? t('station.response.default', { name: r.defaultOutcome })
          : null;
    const items = [...(note === null ? [] : [el('p', { class: 'station-note' }, note)]), ...responses.map(orderButton)];
    return group('station-response', t('station.response.heading', { event: r.event.name, n: r.event.severity }), items);
  };

  const abandon = el('button', { type: 'button', class: 'secondary station-order', 'data-action': 'abandon', 'data-key': 'abandon' }, t('station.abandon'));
  abandon.addEventListener('click', () => askAbandon(abandon, () => h.abandon()));

  const rail = el(
    'div',
    { class: 'screen-rail' },
    el('p', { class: 'station-orders' }, t('station.orders', { n: model.orders })),
    // Landscape console: the primary region has no room for it (CSS swaps this copy in for the primary one).
    model.forecast ? el('p', { class: 'station-forecast station-forecast--rail' }, model.forecast.text) : null,
    endShift,
    model.canEndPlan ? null : el('p', { class: 'station-reason', id: endReasonId }, t('station.order.endPlanBlocked')),
    // The selected slot first (it is what the player just asked for), then the new-campaign hint, the event and the station.
    selectedCell ? el('p', { class: 'station-selected' }, selectedCell.label) : null,
    buildOpen ? el('div', { class: 'station-group' }, buildOpen) : null,
    group('station-slot-orders', t('station.actions.slot'), slotActions.map(orderButton)),
    model.hint !== null ? el('p', { class: 'station-note station-hint' }, model.hint) : null,
    eventGroup(),
    group('station-global-orders', t('station.actions.global'), globalOrders.map(orderButton)),
    el('div', { class: 'station-group station-abandon' }, abandon),
  );

  // ---- the primary region ----
  const primary = el(
    'div',
    { class: 'screen-primary' },
    el('h2', { class: 'screen-heading', 'data-screen-heading': true, tabindex: '-1' }, t('screen.station')),
    el('p', { class: 'station-status' }, `${t('station.shift', { n: model.shift, total: model.shiftsTotal })} · ${t('station.tier', { n: model.tier })}`),
    bars(model),
    model.forecast ? el('p', { class: 'station-forecast' }, model.forecast.text) : null,
    grid,
  );

  const store = sheetStore(
    t('station.detail.title'),
    t('station.detail.open'),
    slotDetail(model, selected),
    crewList(model),
    model.forecast ? el('p', { class: 'station-forecast station-forecast--sheet' }, model.forecast.text) : null,
  );

  // Escape clears the selection from the grid or the rail (a sheet and an open question handle their own Escape).
  // From the rail the focus goes back to the cell that was selected.
  const onEscape = (ev: KeyboardEvent): void => {
    const was = h.selected();
    if (ev.key !== 'Escape' || ev.defaultPrevented || was === null) return;
    ev.preventDefault();
    const fromRail = rail.contains(ev.target as Node);
    h.select(null);
    if (fromRail) focusCell(host, was);
  };
  primary.addEventListener('keydown', onEscape);
  rail.addEventListener('keydown', onEscape);

  host.replaceChildren(primary, rail, store);

  // Put the focus back: the same order button, else the cell that held it, the selected one or the last tab stop.
  if (active) {
    const byKey = restoreKey !== null ? [...host.querySelectorAll<HTMLElement>('[data-key]')].find((n) => n.dataset.key === restoreKey) : undefined;
    (byKey ?? cellEls[rovingSlot] ?? cellEls[0])?.focus();
  }
}
