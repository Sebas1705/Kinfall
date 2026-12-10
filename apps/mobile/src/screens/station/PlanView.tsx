// The station's planning screen in the console layout (screen id `station`), drawn from the session's snapshot
// (core's StationModel and the orders of the selection). HUD: "shift · tier", Details (the sheet with the shift and tier
// again, the selected slot, the mark legend, the crew and the forecast) and Settings, which also holds Games (back to the hub, the save
// stays) and Abandon campaign with its inline confirmation. Primary: the four resource bars (two by two in
// portrait, one row in landscape), the forecast (landscape; the info band in portrait) and the 5x4 grid. Rail:
// OrderRail. Pressing a cell selects it; an empty one also opens the build picker (`onBuild`).
//
// No page scroll: every size comes from planMetrics, which the fit tests prove for the contract's windows. The
// contract ignores the system bars, though, so the primary region sits in a ScrollView whose content keeps its
// least height (planMetrics.primaryNeed): it only scrolls when the insets leave less than that, and the bottom
// row of the grid stays reachable. In the fallback (200% text, small windows) the Screen scrolls the primary
// region itself and pins the rail.
//
// End shift waits END_SHIFT_ARM_MS after a plan arrives (see planMetrics): a press carried over from the screen
// before never ends a shift. The wait belongs to the arrival, so redraws and a layout flip do not start it again.
// Orders have the same protection in the session (ORDER_GUARD_MS from every plan's arrival, see session.ts).
//
// Android back: closes an open sheet (the sheet's own handler), then drops the abandon question, then the
// selection, then leaves (`onExit`; the save stays). It never asks to abandon.
import { effectiveTextScale } from '@kinfall/core/layout/spec';
import type { StationModel } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import type { StationStringKey } from '@kinfall/core/platform/strings.station';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useLang } from '../../platform/LangContext';
import { useTextSize } from '../../platform/textSizeSetting';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { ConfirmPanel } from '../../ui/ConfirmPanel';
import { fitText } from '../../ui/fitText';
import { Hud } from '../../ui/Hud';
import { SaveWarningBox } from '../../ui/SaveBanner';
import { Screen } from '../../ui/Screen';
import { Sheet, useSheetBackdropProps } from '../../ui/Sheet';
import { useLayoutSpec } from '../../ui/useLayoutSpec';
import { useSettingsSheet } from '../../ui/useSettingsSheet';
import { lineHeight } from '../battleMetrics';
import { OrderRail } from './OrderRail';
import {
  BAR_GAP_X,
  BAR_GAP_Y,
  BAR_INNER_GAP,
  BAR_MAX,
  BAR_MIN_SCALE,
  BAR_SIZE,
  BAR_TRACK,
  END_SHIFT_ARM_MS,
  FORECAST_MIN_SCALE,
  FORECAST_SIZE,
  INFO_LINES,
  INFO_PAD_X,
  MAIN_GAP,
  MAIN_PAD,
  TOUCH_MIN,
  barColumns,
  barText,
  cellMinHeight,
  isLow,
  primaryNeed,
} from './planMetrics';
import { SlotGrid } from './SlotGrid';

type ViewRef = ComponentRef<typeof View>;
type Resource = StationModel['resources'][number];

/** The station's save warning (the storage's text in the station's sentence), over the primary region. */
export function StationSaveBanner() {
  const { session, snapshot } = useStationSession();
  useLang();
  const warning = snapshot.saveWarning;
  const text = warning !== null ? t('station.saveFailed', { reason: warning.replace(/[.\s]+$/, '') }) : '';
  return <SaveWarningBox warningKey={warning} text={text} onDismiss={() => session.dismissSaveWarning()} testID="station-save-warning" />;
}

/** The HUD heading: "Shift 3 of 20 · Hull tier 1". */
export function planTitle(model: StationModel): string {
  if (model.daily) return `${t('station.shift', { n: model.shift, total: model.shiftsTotal })} · ${model.daily.heading}`;
  return `${t('station.shift', { n: model.shift, total: model.shiftsTotal })} · ${t('station.tier', { n: model.tier })}`;
}

function Bar({ r, landscape, fixed }: { r: Resource; landscape: boolean; fixed: boolean }) {
  const theme = useTheme();
  const low = isLow(r);
  const fill = Math.max(0, Math.min(100, Math.round((r.value / BAR_MAX[r.id]) * 100)));
  const delta = r.delta !== null && r.delta !== 0 ? ` (${r.delta > 0 ? '+' : ''}${r.delta})` : '';
  return (
    <View
      style={styles.bar}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${r.label}${delta}${low ? `, ${t('station.low')}` : ''}`}
      testID={`station-bar-${r.id}`}
    >
      {barText(r, landscape).map((line, i) => (
        <AppText key={i} style={[styles.barText, { color: low ? theme.danger : theme.text }]} {...fitText(fixed, 1, BAR_MIN_SCALE)}>
          {line}
        </AppText>
      ))}
      {/* A low value also says "low" in its text; the dashed track is a second cue that is not colour. */}
      <View style={[styles.track, { borderColor: low ? theme.danger : theme.border, borderStyle: low ? 'dashed' : 'solid', backgroundColor: theme.surface2 }]}>
        <View style={[styles.barFill, { width: `${fill}%`, backgroundColor: low ? theme.danger : theme.accent }]} />
      </View>
    </View>
  );
}

function Bars({ resources, landscape, fixed }: { resources: Resource[]; landscape: boolean; fixed: boolean }) {
  const n = barColumns(landscape);
  const rows: Resource[][] = [];
  for (let i = 0; i < resources.length; i += n) rows.push(resources.slice(i, i + n));
  return (
    <View style={styles.bars} testID="station-bars">
      {rows.map((row, i) => (
        <View key={i} style={styles.barRow}>
          {row.map((r) => (
            <Bar key={r.id} r={r} landscape={landscape} fixed={fixed} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** The Details sheet's content: the shift and hull tier, the selected slot, the mark legend, the crew and the forecast. */
function Details({ model, selected }: { model: StationModel; selected: number | null }) {
  const theme = useTheme();
  const cell = selected === null ? undefined : model.slots[selected];
  const text = [styles.detailText, { color: theme.text }];
  const head = [styles.detailHead, { color: theme.text }];
  return (
    <>
      {/* The shift and the hull tier (the goal) again: the HUD heading may be cut short (360x640 at 130% text). */}
      <AppText style={head} testID="station-detail-shift">
        {planTitle(model)}
      </AppText>
      <AppText style={head} accessibilityRole="header">
        {t('station.detail.slot')}
      </AppText>
      {cell ? (
        <>
          <AppText style={text} testID="station-detail-label">
            {cell.label}
          </AppText>
          {cell.idle ? <AppText style={text}>{t('station.detail.idle')}</AppText> : null}
          {cell.moduleId ? <AppText style={text}>{t(`station.module.${cell.moduleId}.desc` as StationStringKey)}</AppText> : null}
          {cell.mode ? <AppText style={text}>{`${t('station.order.mode')}: ${t(`station.mode.${cell.mode}` as StationStringKey)}`}</AppText> : null}
        </>
      ) : (
        <AppText style={text}>{t('station.detail.none')}</AppText>
      )}
      <AppText style={[styles.detailText, { color: theme.muted }]} testID="station-legend">
        {t('station.detail.legend')}
      </AppText>
      <AppText style={head} accessibilityRole="header">
        {t('station.crew.title')}
      </AppText>
      {model.crew.length === 0 ? (
        <AppText style={text}>{t('station.crew.none')}</AppText>
      ) : (
        model.crew.map((c) => (
          <AppText key={c.id} style={text}>
            {`${c.label}, ${c.slot === null ? t('station.crew.free') : t('station.crew.at', { n: c.slot + 1 })}`}
          </AppText>
        ))
      )}
      {model.forecast ? <AppText style={text}>{model.forecast.text}</AppText> : null}
    </>
  );
}

export interface PlanViewProps {
  /** Leaves the station (Games, or Android back with nothing to undo); the save stays. */
  onExit: () => void;
  /** Opens the build picker for an empty slot (pressed, or Build here in the rail). */
  onBuild: (slot: number) => void;
  /**
   * A sheet the route draws over the plan (the build sheet). It is rendered as a SIBLING of the Screen, and while
   * `visible` the plan is hidden from screen readers (see Sheet.tsx).
   */
  sheet?: { visible: boolean; node: ReactNode };
}

export function PlanView({ onExit, onBuild, sheet }: PlanViewProps) {
  const { session, snapshot } = useStationSession();
  const lang = useLang();
  const theme = useTheme();
  const spec = useLayoutSpec('station');
  const { fontScale } = useWindowDimensions();
  const scale = effectiveTextScale(fontScale, useTextSize() / 100);
  const landscape = spec.orientation === 'landscape';
  const consoleMode = spec.mode === 'console';

  const [confirming, setConfirming] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<ViewRef>(null);
  const titleRef = useRef<ComponentRef<typeof AppText>>(null);
  const cellRef = useRef<ViewRef>(null);
  const buildRef = useRef<ViewRef>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const confirmingRef = useRef(confirming);
  confirmingRef.current = confirming;
  const closeSettings = useRef<() => void>(() => {});

  const daily = snapshot.daily;
  const leave = useCallback(() => {
    closeSettings.current();
    onExitRef.current();
  }, []);
  const abandon = useCallback(() => {
    // Closing the sheet drops the question (its onClose); the new campaign arrives with the focus.
    closeSettings.current();
    session.abandon();
  }, [session]);

  // Memoised, so the Settings sheet's own memo holds between renders.
  const extra = useMemo(
    () => (
      <>
        <Button label={t('hub.games')} onPress={leave} testID="station-games" />
        {daily ? null : confirming ? (
          <ConfirmPanel
            question={t('station.abandonAsk')}
            yes={t('station.abandonYes')}
            no={t('station.abandonNo')}
            onYes={abandon}
            onNo={() => setConfirming(false)}
            testID="station-abandon-confirm"
          />
        ) : (
          <Button label={t('station.abandon')} onPress={() => setConfirming(true)} testID="station-abandon" />
        )}
      </>
    ),
    // `lang` rebuilds the labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [confirming, leave, abandon, daily, lang],
  );
  // Closing the sheet (Close, back, a tap outside) with the question open drops it.
  const settings = useSettingsSheet({ extra, onClose: () => setConfirming(false) });
  closeSettings.current = settings.close;
  const covered = settings.visible || detailsOpen || (sheet?.visible ?? false);
  const backdrop = useSheetBackdropProps(covered);

  // Android back (an open sheet handles it first, with its own handler).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmingRef.current) setConfirming(false);
      else if (session.getSnapshot().selected !== null) session.select(null);
      else onExitRef.current();
      return true;
    });
    return () => sub.remove();
  }, [session]);

  // A newly shown plan (opened, resumed, a new campaign) takes the screen-reader focus on its heading.
  useEffect(() => {
    if (snapshot.arrival > 0 && titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, [snapshot.arrival]);

  /** The arrival whose wait is over: End shift works only on that one. */
  const endShiftArrival = useRef<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => (endShiftArrival.current = snapshot.arrival), END_SHIFT_ARM_MS);
    return () => clearTimeout(timer);
  }, [snapshot.arrival]);
  const endShift = () => {
    if (endShiftArrival.current === session.getSnapshot().arrival) session.endPlan();
  };

  // The route's sheet opens from a cell or from Build here. When it closes with a slot still selected, the focus goes
  // back there (to the cell once the slot is built, as Build here is gone). A new campaign selects nothing.
  const fromBuildHere = useRef(false);
  const sheetWasVisible = useRef(false);
  const sheetVisible = sheet?.visible ?? false;
  useEffect(() => {
    const closed = sheetWasVisible.current && !sheetVisible;
    sheetWasVisible.current = sheetVisible;
    if (!closed || session.getSnapshot().selected === null) return;
    const target = (fromBuildHere.current ? buildRef.current : null) ?? cellRef.current;
    if (target) AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }, [sheetVisible, session]);

  const model = snapshot.station;
  if (!model) return null;
  const selected = snapshot.selected;

  const pick = (slot: number) => {
    session.select(slot);
    if (session.getSnapshot().station?.slots[slot]?.state !== 'empty') return;
    fromBuildHere.current = false;
    onBuild(slot);
  };
  const buildHere = (slot: number) => {
    fromBuildHere.current = true;
    onBuild(slot);
  };

  const forecastText = model.forecast?.text ?? '';
  const forecastLine = landscape ? (
    <View style={consoleMode ? { height: lineHeight(FORECAST_SIZE, scale) } : null}>
      <AppText style={[styles.forecast, { color: theme.muted }]} {...fitText(consoleMode, 1, FORECAST_MIN_SCALE)} testID="station-forecast">
        {forecastText}
      </AppText>
    </View>
  ) : null;
  const content = (
    <View style={[styles.main, consoleMode ? styles.fill : null]}>
      <Bars resources={model.resources} landscape={landscape} fixed={consoleMode} />
      {forecastLine}
      <SlotGrid slots={model.slots} selected={selected} selectedRef={cellRef} onPress={pick} fixed={consoleMode} cellMinHeight={consoleMode ? cellMinHeight(scale) : TOUCH_MIN} />
    </View>
  );
  const main = consoleMode ? (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={[styles.grow, { minHeight: primaryNeed(landscape, scale) }]} testID="station-primary-scroll">
        {content}
      </ScrollView>
      <View style={styles.banner} pointerEvents="box-none">
        <StationSaveBanner />
      </View>
    </View>
  ) : (
    <>
      <StationSaveBanner />
      {content}
    </>
  );
  const info =
    !landscape && model.forecast ? (
      <View style={[styles.info, consoleMode ? styles.fill : null]}>
        <AppText style={[styles.forecast, { color: theme.muted }]} {...fitText(consoleMode, INFO_LINES, FORECAST_MIN_SCALE)} testID="station-forecast">
          {forecastText}
        </AppText>
      </View>
    ) : undefined;

  const hud = (
    <Hud
      screen="station"
      zoneLabel={planTitle(model)}
      titleRef={titleRef}
      titleTestID="station-heading"
      onExtra={() => setDetailsOpen(true)}
      extraRef={detailsRef}
      extraLabel={t('station.detail.open')}
      extraTestID="station-details"
      onSettings={settings.open}
      settingsRef={settings.openerRef}
    />
  );
  const rail = (
    <OrderRail
      model={model}
      actions={snapshot.actions}
      selected={selected}
      announcement={snapshot.announcement}
      covered={covered}
      buildRef={buildRef}
      fixed={consoleMode}
      scale={scale}
      onAct={(a) => session.act(a)}
      onEndPlan={endShift}
      onBuild={buildHere}
      onSwitch={() => void (daily ? session.open() : session.openDailyPanel())}
    />
  );

  return (
    <View style={styles.fill}>
      <Screen screen="station" testID="station-plan" hud={hud} primary={main} actions={rail} info={info} backdrop={backdrop} />
      {settings.sheet}
      <Sheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} title={t('station.detail.title')} screen="station" openerRef={detailsRef} testID="station-detail-sheet">
        <Details model={model} selected={selected} />
      </Sheet>
      {sheet?.node}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  grow: { flexGrow: 1 },
  main: { padding: MAIN_PAD, gap: MAIN_GAP },
  banner: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2 },
  bars: { gap: BAR_GAP_Y },
  barRow: { flexDirection: 'row', gap: BAR_GAP_X },
  bar: { flex: 1, minWidth: 0, gap: BAR_INNER_GAP },
  barText: { fontSize: BAR_SIZE },
  track: { height: BAR_TRACK, borderWidth: 1, overflow: 'hidden' },
  barFill: { height: '100%' },
  forecast: { fontSize: FORECAST_SIZE },
  info: { justifyContent: 'center', paddingHorizontal: INFO_PAD_X },
  detailHead: { fontSize: 16, fontWeight: '700' },
  detailText: { fontSize: 15 },
});
