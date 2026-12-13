// The shift report in the console layout (screen id `shift`), drawn from the session's snapshot (core's ShiftModel).
// HUD: "Shift N report" (focused on arrival) and Settings, which also holds Games (back to the hub; re-opening
// shows the next plan). Primary: the six ticks in two columns of three, appearing one every TICK_MS; while they do
// the list says nothing (it is not marked busy: Android would keep saying "busy" once it is done). Rail: Continue pinned, then the summary (resource changes, the event and
// how it went, the offline modules, the crew lost, the next forecast), scrolling inside the rail in the console.
//
// Continue (and Android back, unless a sheet is open) shows the rest at once during the animation and moves to the
// next plan after it. It does nothing for CONTINUE_ARM_MS after the report arrives (the second tap of a double tap on
// End shift lands here), again after a press showed the rest, and again when the ticks finish by themselves (a press
// meant to skip them that arrives just after must not leave the report). Reduced motion shows everything at once. The
// simulation never waits for this screen: the shift is already resolved and saved; only the drawing is paced.
//
// Announcements: the summary enters a polite live region once complete (and at least ANNOUNCE_MS after arriving, so
// the region was committed empty first), so Android reads it once as a whole; iOS is told the same text once. The ticks are no live region. A language change re-labels everything in place: the ticks
// shown stay (the animation goes on from there), and a summary already announced is redrawn outside the live region
// (removing text from a live region says nothing), so it is not read again.
//
// No page scroll: every size comes from shiftMetrics, which the fit tests prove for the contract's windows. As on the
// plan, the primary region sits in a ScrollView whose content keeps its least height (ticksNeed), for the system
// bars the contract ignores. In the fallback (200% text, small windows) the Screen scrolls the primary region itself.
import { effectiveTextScale } from '@kinfall/core/layout/spec';
import type { ShiftModel } from '@kinfall/core/models/station';
import { t, type Lang } from '@kinfall/core/platform/i18n';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useAnnounce } from '../../platform/announce';
import { useLang } from '../../platform/LangContext';
import { useReducedMotion } from '../../platform/motionSetting';
import { useTextSize } from '../../platform/textSizeSetting';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { fitText } from '../../ui/fitText';
import { Hud } from '../../ui/Hud';
import { Screen } from '../../ui/Screen';
import { useSheetBackdropProps } from '../../ui/Sheet';
import { useLayoutSpec } from '../../ui/useLayoutSpec';
import { useSettingsSheet } from '../../ui/useSettingsSheet';
import { StationSaveBanner } from './PlanView';
import {
  ANNOUNCE_MS,
  CONTINUE_ARM_MS,
  HEAD_MIN_SCALE,
  HEAD_SIZE,
  RAIL_GAP,
  RAIL_PAD,
  SHIFT_PAD,
  SUMMARY_GAP,
  SUMMARY_SIZE,
  TICK_BORDER,
  TICK_COLUMNS,
  TICK_GAP,
  TICK_MS,
  TICK_PAD_X,
  TICK_PAD_Y,
  TICK_ROWS,
  VALUE_LINES,
  VALUE_MIN_SCALE,
  VALUE_SIZE,
  summaryParts,
  summaryText,
  tickHead,
  tickHeight,
  ticksNeed,
} from './shiftMetrics';

type Tick = ShiftModel['ticks'][number];

function TickBox({ tick, fixedHeight }: { tick: Tick; fixedHeight: number | null }) {
  const theme = useTheme();
  const head = t('station.tick', { n: tick.n });
  // The head line the fit proof measures: the number (bold), then " · Offline: n" when some modules were dark.
  const rest = tickHead(tick).slice(head.length);
  const consoleMode = fixedHeight !== null;
  return (
    <View
      style={[styles.tick, { borderColor: theme.border, backgroundColor: theme.surface }, consoleMode ? { height: fixedHeight } : null]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={[head, ...tick.lines].join(', ')}
      testID={`station-tick-${tick.n}`}
    >
      <AppText style={[styles.head, { color: theme.muted }]} {...fitText(consoleMode, 1, HEAD_MIN_SCALE)}>
        <AppText style={styles.headNumber}>{head}</AppText>
        {rest || null}
      </AppText>
      <AppText style={[styles.values, { color: theme.text }]} {...fitText(consoleMode, VALUE_LINES, VALUE_MIN_SCALE)}>
        {tick.lines[0]}
      </AppText>
    </View>
  );
}

/** The six ticks in two columns, filled column by column; a tick not shown yet keeps its room. */
function Ticks({ ticks, shown, fixedHeight }: { ticks: Tick[]; shown: number; fixedHeight: number | null }) {
  const columns = Array.from({ length: TICK_COLUMNS }, (_, c) => ticks.slice(c * TICK_ROWS, (c + 1) * TICK_ROWS).map((tk, r) => [tk, c * TICK_ROWS + r] as const));
  return (
    // No busy state: React Native's Android view manager never takes "busy" out of the description again.
    <View style={[styles.columns, fixedHeight !== null ? styles.fill : null]} testID="station-ticks">
      {columns.map((col, c) => (
        <View key={c} style={styles.column}>
          {col.map(([tk, i]) =>
            i < shown ? (
              <TickBox key={tk.n} tick={tk} fixedHeight={fixedHeight} />
            ) : (
              <View key={tk.n} style={fixedHeight !== null ? { height: fixedHeight } : null} importantForAccessibility="no-hide-descendants" />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

function Summary({ model }: { model: ShiftModel }) {
  const theme = useTheme();
  return (
    <View style={styles.summary} accessible accessibilityRole="text" accessibilityLabel={summaryText(model)} testID="station-summary">
      {summaryParts(model).map((p, i) => (
        <AppText key={i} style={[styles.summaryText, { color: p.forecast ? theme.muted : theme.text }]}>
          {p.text}
        </AppText>
      ))}
    </View>
  );
}

/** Which session last spoke the summary of which arrival on iOS (a re-mount must not speak it again). */
const spokenArrival = new WeakMap<object, number>();

export function ShiftView({ onExit }: { onExit: () => void }) {
  const { session, snapshot } = useStationSession();
  const lang = useLang();
  const theme = useTheme();
  const spec = useLayoutSpec('shift');
  const { fontScale } = useWindowDimensions();
  const scale = effectiveTextScale(fontScale, useTextSize() / 100);
  const consoleMode = spec.mode === 'console';
  const reduced = useReducedMotion();
  const model = snapshot.shift;
  const total = model?.ticks.length ?? 0;

  // ---- the animation ----
  const [shown, setShown] = useState(() => (reduced ? total : 0));
  const complete = shown >= total;
  useEffect(() => {
    if (reduced && !complete) setShown(total);
  }, [reduced, complete, total]);
  // One interval for the whole animation (not a timer per tick): the pace does not depend on when React commits.
  useEffect(() => {
    if (complete) return undefined;
    const timer = setInterval(() => setShown((n) => Math.min(total, n + 1)), TICK_MS);
    return () => clearInterval(timer);
  }, [complete, total]);

  // ---- Continue: armed CONTINUE_ARM_MS after arriving, again after a press showed the rest, and again when the
  // ticks finish by themselves (a press meant to skip them may arrive just after) ----
  const armed = useRef(false);
  const [armEpoch, setArmEpoch] = useState(0);
  useEffect(() => {
    armed.current = false;
    const timer = setTimeout(() => (armed.current = true), CONTINUE_ARM_MS);
    return () => clearTimeout(timer);
  }, [armEpoch]);
  /** True once a press showed the rest (that press re-armed already). */
  const skipped = useRef(false);
  /** Complete on the first render (reduced motion) is covered by the arrival's arm. */
  const wasComplete = useRef(complete);
  const rearm = useRef(false);
  if (complete && !wasComplete.current) {
    wasComplete.current = true;
    if (!skipped.current) {
      // Disarmed in the render that completes, so no press slips in before the effect restarts the wait.
      armed.current = false;
      rearm.current = true;
    }
  }
  useEffect(() => {
    if (!rearm.current) return;
    rearm.current = false;
    setArmEpoch((e) => e + 1);
  }, [complete]);
  const completeRef = useRef(complete);
  completeRef.current = complete;
  const continued = useRef(false);
  const onContinue = useCallback(() => {
    if (!armed.current || continued.current) return;
    if (!completeRef.current) {
      skipped.current = true;
      armed.current = false;
      setShown(total);
      setArmEpoch((e) => e + 1);
      return;
    }
    continued.current = true;
    session.continue();
  }, [session, total]);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;

  // Android back is Continue (an open sheet handles it first, with its own handler).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onContinueRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  // ---- the announcement: once, in the language the summary completed in ----
  const doneLang = useRef<Lang | null>(null);
  const spent = useRef(false);
  if (complete && doneLang.current === null) doneLang.current = lang;
  if (doneLang.current !== null && doneLang.current !== lang) spent.current = true;
  const fresh = complete && !spent.current && model !== null;
  // The live region must be committed empty before the summary enters it (a report shown at once, with reduced motion,
  // is complete on its first commit). Until then the summary is drawn outside it: one copy either way.
  const [liveReady, setLiveReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLiveReady(true), ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, []);
  const inLive = fresh && liveReady;
  const text = model ? summaryText(model) : '';
  const speakKey = fresh && spokenArrival.get(session) !== snapshot.arrival ? snapshot.arrival : null;
  useAnnounce(speakKey, text);
  useEffect(() => {
    if (speakKey !== null) spokenArrival.set(session, speakKey);
  }, [speakKey, session]);

  // ---- the HUD and Settings ----
  const titleRef = useRef<ComponentRef<typeof AppText>>(null);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const closeSettings = useRef<() => void>(() => {});
  const extra = useMemo(
    () => (
      <Button
        label={t('hub.games')}
        onPress={() => {
          closeSettings.current();
          onExitRef.current();
        }}
        testID="station-games"
      />
    ),
    // `lang` rebuilds the label.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lang],
  );
  const settings = useSettingsSheet({ extra });
  closeSettings.current = settings.close;
  const backdrop = useSheetBackdropProps(settings.visible);

  // A newly shown report takes the screen-reader focus on its heading.
  useEffect(() => {
    if (snapshot.arrival > 0 && titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, [snapshot.arrival]);

  if (!model) return null;

  const fixedHeight = consoleMode ? tickHeight(scale) : null;
  const ticks = <Ticks ticks={model.ticks} shown={shown} fixedHeight={fixedHeight} />;
  const main = consoleMode ? (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={[styles.main, styles.grow, { minHeight: ticksNeed(scale) }]} testID="station-shift-primary-scroll">
        {ticks}
      </ScrollView>
      <View style={styles.banner} pointerEvents="box-none">
        <StationSaveBanner />
      </View>
    </View>
  ) : (
    <>
      <StationSaveBanner />
      <View style={styles.main}>{ticks}</View>
    </>
  );

  const summary = (
    <View style={styles.summaryBlock}>
      {/* Always mounted, so the summary entering it is a change Android reads; empty again once it is spent. */}
      <View accessibilityLiveRegion="polite" testID="station-summary-live">
        {inLive ? <Summary model={model} /> : null}
      </View>
      {complete && !inLive ? <Summary model={model} /> : null}
    </View>
  );
  const rail = (
    <View style={[styles.rail, consoleMode ? styles.fill : null]} testID="station-shift-rail">
      <Button label={t('station.continue')} onPress={onContinue} variant="primary" fit={consoleMode} testID="station-continue" />
      {consoleMode ? (
        <ScrollView style={styles.fill} contentContainerStyle={styles.scrollContent} testID="station-summary-scroll">
          {summary}
        </ScrollView>
      ) : (
        summary
      )}
    </View>
  );

  const hud = (
    <Hud
      screen="shift"
      zoneLabel={model.daily ? `${t('station.report.title', { n: model.shift })} · ${model.daily.heading}` : t('station.report.title', { n: model.shift })}
      titleRef={titleRef}
      titleTestID="station-heading"
      onSettings={settings.open}
      settingsRef={settings.openerRef}
    />
  );

  return (
    <View style={[styles.fill, { backgroundColor: theme.bg }]}>
      <Screen screen="shift" testID="station-shift" hud={hud} primary={main} actions={rail} backdrop={backdrop} />
      {settings.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  grow: { flexGrow: 1 },
  main: { padding: SHIFT_PAD },
  banner: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2 },
  columns: { flexDirection: 'row', gap: TICK_GAP },
  column: { flex: 1, minWidth: 0, gap: TICK_GAP },
  tick: { borderWidth: TICK_BORDER, paddingHorizontal: TICK_PAD_X, paddingVertical: TICK_PAD_Y, overflow: 'hidden' },
  head: { fontSize: HEAD_SIZE },
  headNumber: { fontWeight: '700' },
  values: { fontSize: VALUE_SIZE },
  rail: { padding: RAIL_PAD, gap: RAIL_GAP },
  scrollContent: { paddingBottom: RAIL_PAD },
  summaryBlock: { gap: SUMMARY_GAP },
  summary: { gap: SUMMARY_GAP },
  summaryText: { fontSize: SUMMARY_SIZE },
});
