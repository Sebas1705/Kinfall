// The build picker for an empty slot: a sheet over the station (not a route), listing every module the
// slot could take with its cost, power and crew need. An order that cannot be given stays in the list,
// aria-disabled and focusable, with its reason as text and as the accessible description.
import type { SlotAction } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import type { ModuleId } from '@kinfall/core/station/types';
import { el } from '../screens/dom';
import { openSheet } from '../sheet';
import type { SheetHandle } from '../sheet';

let nextId = 0;

const moduleName = (id: ModuleId): string => t(`station.module.${id}.name` as StationStringKey);

/** "Uses 3 kW" or "Makes 8 kW" (a negative use produces power) at level 1. */
function powerText(id: ModuleId): string {
  const use = STATION_CONTENT.modules[id].powerUse[0] ?? 0;
  return use < 0 ? t('station.build.makes', { n: -use }) : t('station.build.power', { n: use });
}

function crewText(id: ModuleId): string {
  const n = STATION_CONTENT.modules[id].crewNeeded;
  return n === 0 ? t('station.build.noCrew') : n === 1 ? t('station.build.crewOne') : t('station.build.crew', { n });
}

/**
 * Opens the picker for `slot` (0-based). `actions` are the slot's build orders (from the controller);
 * picking an enabled one closes the sheet and then calls `onPick`, so the focus is back on `opener`
 * before the screen redraws. A disabled one does nothing (its reason is on screen).
 */
export function openBuildSheet(slot: number, actions: SlotAction[], onPick: (action: SlotAction) => void, opener: HTMLElement): SheetHandle {
  const builds = actions.filter((a) => a.order.type === 'build');
  const list = el('ul', { class: 'build-list' });
  let handle: SheetHandle | null = null;
  for (const a of builds) {
    if (a.order.type !== 'build') continue;
    const id = a.order.moduleId;
    const reasonId = `build-reason-${++nextId}`;
    const detail = [t('station.build.cost', { n: STATION_CONTENT.modules[id].buildCost }), powerText(id), crewText(id)].join(' · ');
    const button = el(
      'button',
      {
        type: 'button',
        class: 'secondary build-item',
        'data-module': id,
        'aria-disabled': a.enabled ? undefined : 'true',
        'aria-describedby': a.enabled ? undefined : reasonId,
      },
      el('span', { class: 'build-name' }, moduleName(id)),
      el('span', { class: 'build-detail' }, detail),
    );
    button.addEventListener('click', () => {
      if (!a.enabled) return;
      handle?.close();
      onPick(a);
    });
    list.append(el('li', {}, button, a.enabled ? null : el('p', { class: 'station-reason', id: reasonId }, a.reason ?? '')));
  }
  const content = el('div', { class: 'build-sheet' }, builds.length > 0 ? list : el('p', {}, t('station.build.none')));
  handle = openSheet({ title: t('station.build.title', { n: slot + 1 }), content, opener });
  return handle;
}
