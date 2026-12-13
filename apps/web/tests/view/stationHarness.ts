// Shared jsdom harness for the station screen tests: the real index.html body, the station strings and a real
// controller wired to the real screens (the page does the same, minus the router).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { registerStrings } from '@kinfall/core/platform/registerStrings';
import type { StorageLike } from '@kinfall/core/platform/runStorage';
import { createStationController } from '@kinfall/core/models/stationController';
import type { StationController, StationUi } from '@kinfall/core/models/stationController';
import { stationEn, stationEs } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import { renderShift, stopShift } from '../../src/view/station/shiftScreen';
import { renderStation } from '../../src/view/station/stationScreen';

const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
export const pageBody = /<body>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/g, '');

export function memory(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

export function mount(storage: StorageLike | null = memory()): {
  controller: StationController;
  station: HTMLElement;
  shift: HTMLElement;
  announced: string[];
} {
  document.body.innerHTML = pageBody;
  registerStrings(stationEn, stationEs);
  const station = document.getElementById('screen-station')!;
  const shift = document.getElementById('screen-shift')!;
  station.hidden = false;
  shift.hidden = false;
  const announced: string[] = [];
  const handlers = {
    select: (slot: number | null) => controller.select(slot),
    act: (a: Parameters<StationController['act']>[0]) => controller.act(a),
    endPlan: () => controller.endPlan(),
    abandon: () => controller.newCampaign(), openDaily: () => {}, back: () => {},
    selected: () => controller.selected(),
    actions: () => controller.actions(),
  };
  const ui: StationUi = {
    showStation(m) {
      renderStation(station, m, handlers);
    },
    showShift(m) {
      stopShift(shift);
      renderShift(shift, m, { continue: () => controller.continue() });
    },
    showEnd() {},
    showSavePrompt() {},
    announce: (m) => void announced.push(m),
    saveFailed() {},
  };
  const controller = createStationController({ content: STATION_CONTENT, storage, ui, newSeed: () => 'seed-1' });
  return { controller, station, shift, announced };
}
