// The build picker for an empty slot: a sheet over the plan (not a route), listing every module the slot could take
// with its cost, power and crew need (from STATION_CONTENT; whether it can be built, and why not, comes from the
// snapshot's build orders). A module that cannot be built stays listed and pressable: it is disabled for screen
// readers, shows its reason (its accessibility hint too) and a press has the session announce it. The plan's message
// line is hidden from readers while the sheet is open, so the sheet says that announcement on its own polite line,
// pinned under the list (see Sheet.tsx, requirement b). On iOS the plan's line already speaks it.
//
// The sheet opens over the finger that pressed the cell, so a press on a module within BUILD_ARM_MS of opening is
// ignored, and so is a tap outside (it would close the sheet; Close and Android back work at once). Building applies
// the order and closes; if the session ignored it (its order guard) the sheet stays.
// Render it as a sibling of the Screen (PlanView's `sheet`), always mounted, with `slot` null while closed.
import type { SlotAction } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { STATION_CONTENT } from '@kinfall/core/station/content';
import type { ModuleId } from '@kinfall/core/station/types';
import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { useLang } from '../../platform/LangContext';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { FramePressable } from '../../ui/PixelFrame';
import { Sheet } from '../../ui/Sheet';
import { NOTE_SIZE, ORDER_SIZE, REASON_SIZE } from './planMetrics';

/** How long after the sheet opens a press on a module is ignored. */
export const BUILD_ARM_MS = 400;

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

interface ItemProps {
  id: ModuleId;
  action: SlotAction;
  onPress: (action: SlotAction) => void;
}

function Item({ id, action, onPress }: ItemProps) {
  const theme = useTheme();
  const off = !action.enabled;
  const name = moduleName(id);
  const detail = [t('station.build.cost', { n: STATION_CONTENT.modules[id].buildCost }), powerText(id), crewText(id)];
  return (
    <View style={styles.item}>
      <FramePressable
        onPress={() => onPress(action)}
        accessibilityLabel={[name, ...detail].join(', ')}
        accessibilityHint={off ? (action.reason ?? undefined) : undefined}
        // Disabled for screen readers only: a press still announces the reason.
        accessibilityState={{ disabled: off }}
        testID={`station-build-${id}`}
        style={styles.button}
      >
        {({ textColor }) => (
          <>
            <AppText style={[styles.name, { color: off ? theme.muted : textColor }]}>{name}</AppText>
            <AppText style={[styles.detail, { color: off ? theme.muted : textColor }]}>{detail.join(' · ')}</AppText>
          </>
        )}
      </FramePressable>
      {off && action.reason ? (
        // Read as the button's hint; shown for everyone.
        <AppText
          style={[styles.reason, { color: theme.muted }]}
          importantForAccessibility="no"
          accessibilityElementsHidden
          testID={`station-build-${id}-reason`}
        >
          {action.reason}
        </AppText>
      ) : null}
    </View>
  );
}

export interface BuildSheetProps {
  /** The empty slot (0-based) to build in, or null while closed. */
  slot: number | null;
  onClose(): void;
}

export function BuildSheet({ slot, onClose }: BuildSheetProps) {
  const { session, snapshot } = useStationSession();
  useLang();
  const theme = useTheme();

  /** This opening: when it happened and the last announcement made before it. Null while closed. */
  const opening = useRef<{ slot: number; at: number; since: number } | null>(null);
  if (slot === null) opening.current = null;
  else if (opening.current?.slot !== slot) opening.current = { slot, at: performance.now(), since: snapshot.announcement?.n ?? 0 };

  /** The list last shown: it stays while the closed sheet slides out. */
  const shown = useRef<{ slot: number; builds: SlotAction[] }>({ slot: 0, builds: [] });
  if (slot !== null) shown.current = { slot, builds: snapshot.actions.filter((a) => a.order.type === 'build' && a.order.slot === slot) };

  /** The announcement made while this opening is on screen (a refused module's reason). */
  const said = opening.current && snapshot.announcement && snapshot.announcement.n > opening.current.since ? snapshot.announcement : null;

  const press = (action: SlotAction) => {
    const o = opening.current;
    if (!o || performance.now() - o.at < BUILD_ARM_MS) return;
    const before = session.getSnapshot();
    session.act(action);
    // An unchanged snapshot is an ignored order: keep the sheet, nothing was built.
    if (action.enabled && session.getSnapshot() !== before) onClose();
  };

  const close = () => {
    // A reason already said here is not left for the plan's line to say again.
    if (said) session.clearAnnouncement();
    onClose();
  };

  const { builds } = shown.current;
  return (
    <Sheet
      visible={slot !== null}
      onClose={close}
      title={t('station.build.title', { n: shown.current.slot + 1 })}
      screen="station"
      scrimArmMs={BUILD_ARM_MS}
      testID="station-build"
      footer={
        // Mounted (with a height) before anything is said: Android speaks a live region when its content changes.
        <View style={styles.line} accessibilityLiveRegion="polite" testID="station-build-message">
          {said ? (
            <AppText key={said.n} style={[styles.said, { color: theme.text }]}>
              {said.text}
            </AppText>
          ) : null}
        </View>
      }
    >
      {builds.length === 0 ? <AppText style={[styles.said, { color: theme.text }]}>{t('station.build.none')}</AppText> : null}
      {builds.map((a) => (a.order.type === 'build' ? <Item key={a.order.moduleId} id={a.order.moduleId} action={a} onPress={press} /> : null))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { gap: 2 },
  button: { minHeight: 48, alignItems: 'stretch' },
  name: { fontSize: ORDER_SIZE, fontWeight: '700' },
  detail: { fontSize: REASON_SIZE },
  reason: { fontSize: REASON_SIZE },
  line: { minHeight: 20 },
  said: { fontSize: NOTE_SIZE },
});
