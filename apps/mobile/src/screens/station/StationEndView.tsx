// The end of a station campaign in the console layout (screen id `end`), drawn from the session's snapshot (core's
// StationEndModel). HUD: the result as the heading (focused on arrival), Details (the sheet with the four score
// terms and their total) and Settings. Primary: the score on a plate and the cause; when the HUD has to cut the
// result (large text on a narrow window) it is written out above them, hidden from readers. Rail: New run (a new
// campaign over this one; nothing to confirm, the run is over) and Games (back to the hub; the save keeps this end,
// so re-opening shows it again).
//
// New run, Games and Android back do nothing for END_ARM_MS after the screen arrives: the report's Continue was
// just pressed, and its place may be under either button (New run where both screens are consoles, anything where
// the report was in the fallback), so the second tap of a double tap would start over, or leave, before the result
// was seen. Back is swallowed meanwhile: on the report it is Continue. After that, back leaves like Games (an open
// sheet handles it first). The new plan's End shift has its own wait (see PlanView).
//
// No page scroll: every size comes from planMetrics, which the fit tests prove for the contract's windows. As on the
// other station screens the primary region sits in a ScrollView whose content keeps its least height (resultNeed),
// for the system bars the contract ignores. In the fallback (200% text, small windows) the Screen scrolls it.
import { effectiveTextScale } from '@kinfall/core/layout/spec';
import type { StationEndModel } from '@kinfall/core/models/station';
import { t } from '@kinfall/core/platform/i18n';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useLang } from '../../platform/LangContext';
import { useTextSize } from '../../platform/textSizeSetting';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { fitText } from '../../ui/fitText';
import { Hud } from '../../ui/Hud';
import { Plate, usePlateText } from '../../ui/PixelFrame';
import { Screen } from '../../ui/Screen';
import { Sheet, useSheetBackdropProps } from '../../ui/Sheet';
import { useLayoutSpec } from '../../ui/useLayoutSpec';
import { useSettingsSheet } from '../../ui/useSettingsSheet';
import { SCORE_LABEL_SIZE, SCORE_VALUE_SIZE } from '../endMetrics';
import {
  CARD_LINES,
  CARD_PAD,
  CARD_SIZE,
  CAUSE_LINES,
  CAUSE_MIN_SCALE,
  CAUSE_SIZE,
  DAILY_CAUSE_LINES,
  RAIL_GAP,
  RAIL_PAD,
  RESULT_GAP,
  RESULT_PAD,
  RESULT_TITLE_LINES,
  RESULT_TITLE_SIZE,
  SCORE_GAP,
  SCORE_MIN_SCALE,
  dailyResultNeed,
  resultButtonHeight,
  resultNeed,
  resultTitleCut,
} from './planMetrics';
import { StationSaveBanner } from './PlanView';

/** New run, Games and Android back do nothing for this long after the end screen arrives. */
export const END_ARM_MS = 500;

type ViewRef = ComponentRef<typeof View>;

/** The result (only when `titled`: the HUD cuts it), the score on its plate and the cause of the end. */
function Result({ model, titled, consoleMode }: { model: StationEndModel; titled: boolean; consoleMode: boolean }) {
  const theme = useTheme();
  const ink = usePlateText();
  const label = t('station.score.title');
  return (
    <>
      {titled ? (
        // The HUD's heading already names the whole result to readers.
        <AppText
          style={[styles.title, { color: theme.text }]}
          {...fitText(consoleMode, RESULT_TITLE_LINES, CAUSE_MIN_SCALE)}
          importantForAccessibility="no"
          accessibilityElementsHidden
          testID="station-end-title"
        >
          {model.title}
        </AppText>
      ) : null}
      <Plate accessible accessibilityLabel={`${label}: ${model.score}`} testID="station-end-score">
        <View style={styles.score}>
          <AppText style={[styles.scoreLabel, { color: ink.text }]} {...fitText(consoleMode, 1, SCORE_MIN_SCALE)}>
            {label}
          </AppText>
          <AppText style={[styles.scoreValue, { color: ink.text }]} {...fitText(consoleMode, 1, SCORE_MIN_SCALE)}>
            {String(model.score)}
          </AppText>
        </View>
      </Plate>
      <AppText style={[styles.cause, { color: theme.text }]} {...fitText(consoleMode, CAUSE_LINES, CAUSE_MIN_SCALE)} testID="station-end-cause">
        {model.cause}
      </AppText>
    </>
  );
}

/** A daily's result: the card (selectable) in place of the score plate, and the cause of a loss. */
function DailyResult({ model, consoleMode }: { model: StationEndModel; consoleMode: boolean }) {
  const theme = useTheme();
  return (
    <>
      {model.result === 'lost' ? (
        <AppText style={[styles.cause, { color: theme.text }]} {...fitText(consoleMode, DAILY_CAUSE_LINES, CAUSE_MIN_SCALE)} testID="station-end-cause">
          {model.cause}
        </AppText>
      ) : null}
      <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.surface }]}>
        <AppText style={[styles.cardText, { color: theme.text }]} selectable {...fitText(consoleMode, CARD_LINES, CAUSE_MIN_SCALE)} testID="station-daily-card">
          {model.card}
        </AppText>
      </View>
    </>
  );
}

/** The Details sheet's content: the score term by term and the total. */
function Terms({ model }: { model: StationEndModel }) {
  const theme = useTheme();
  const text = [styles.term, { color: theme.text }];
  return (
    <>
      {model.lines.map((line, i) => (
        // Each label already spells its term out, with the points.
        <AppText key={i} style={text} testID={`station-end-line-${i}`}>
          {line.label}
        </AppText>
      ))}
      <AppText style={[text, styles.total]} testID="station-end-total">
        {t('station.score.total', { points: model.score })}
      </AppText>
    </>
  );
}

export function StationEndView({ onExit }: { onExit(): void }) {
  const { session, snapshot } = useStationSession();
  useLang();
  const theme = useTheme();
  const spec = useLayoutSpec('end');
  const { fontScale } = useWindowDimensions();
  const scale = effectiveTextScale(fontScale, useTextSize() / 100);
  const consoleMode = spec.mode === 'console';
  const model = snapshot.end;

  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsRef = useRef<ViewRef>(null);
  const titleRef = useRef<ComponentRef<typeof AppText>>(null);
  const settings = useSettingsSheet();
  const backdrop = useSheetBackdropProps(settings.visible || detailsOpen);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  const armed = useRef(false);
  useEffect(() => {
    const timer = setTimeout(() => (armed.current = true), END_ARM_MS);
    return () => clearTimeout(timer);
  }, []);
  /** One new campaign per end screen: a double tap never starts two. */
  const started = useRef(false);
  const newRun = () => {
    if (!armed.current || started.current) return;
    started.current = true;
    session.abandon();
  };

  /** One share sheet at a time. */
  const sharing = useRef(false);
  const share = () => {
    if (!armed.current || sharing.current || !model?.card) return;
    sharing.current = true;
    void Share.share({ message: model.card })
      .catch(() => {})
      .finally(() => (sharing.current = false));
  };
  const switchTo = (daily: boolean) => {
    if (armed.current) void (daily ? session.openDailyPanel() : session.open());
  };

  /** Games and Android back. Only refs are read, so any render's copy does the same. */
  const leave = useCallback(() => {
    if (armed.current) onExitRef.current();
  }, []);

  // Android back (an open sheet handles it first, with its own handler).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => sub.remove();
  }, [leave]);

  // A newly shown end (the last report left, or the station opened) takes the screen-reader focus on its heading.
  useEffect(() => {
    if (snapshot.arrival > 0 && titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, [snapshot.arrival]);

  if (!model) return null;

  const details = t('station.detail.open');
  const titled = resultTitleCut(spec.regions.content.width, consoleMode ? spec.regions.hud.height : undefined, scale, model.title, [details, t('hud.settings')]);
  const daily = model.daily !== undefined;
  const result = daily ? <DailyResult model={model} consoleMode={consoleMode} /> : <Result model={model} titled={titled} consoleMode={consoleMode} />;
  const main = consoleMode ? (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={[styles.main, styles.grow, { minHeight: daily ? dailyResultNeed(scale) : resultNeed(scale, titled) }]} testID="station-end-primary-scroll">
        {result}
      </ScrollView>
      <View style={styles.banner} pointerEvents="box-none">
        <StationSaveBanner />
      </View>
    </View>
  ) : (
    <>
      <StationSaveBanner />
      <View style={styles.main}>{result}</View>
    </>
  );

  const buttonStyle = consoleMode ? { height: resultButtonHeight(scale) } : { minHeight: resultButtonHeight(scale) };
  const button = (label: string, onPress: () => void, testID: string, primary = false) => (
    <Button label={label} onPress={onPress} variant={primary ? 'primary' : undefined} style={buttonStyle} fit={consoleMode} testID={testID} />
  );
  const first = daily
    ? button(t('station.daily.share'), share, 'station-daily-share', true)
    : button(t('station.end.again'), newRun, 'station-new-run', true);
  const second = daily ? button(t('station.daily.retry'), newRun, 'station-new-run') : button(t('station.daily.title'), () => switchTo(true), 'station-daily-open');
  const third = daily ? button(t('station.daily.backShort'), () => switchTo(false), 'station-daily-back') : button(t('hub.games'), leave, 'station-end-games');
  // Below the primary region the last two share a row, so three buttons take the height of two.
  const rail = (
    <View style={styles.rail}>
      {first}
      {spec.orientation === 'landscape' ? (
        <>
          {second}
          {third}
        </>
      ) : (
        <View style={styles.pair}>
          <View style={styles.half}>{second}</View>
          <View style={styles.half}>{third}</View>
        </View>
      )}
    </View>
  );

  const hud = (
    <Hud
      screen="end"
      zoneLabel={model.title}
      titleRef={titleRef}
      titleTestID="station-heading"
      onExtra={() => setDetailsOpen(true)}
      extraRef={detailsRef}
      extraLabel={details}
      extraTestID="station-details"
      onSettings={settings.open}
      settingsRef={settings.openerRef}
    />
  );

  return (
    <View style={[styles.fill, { backgroundColor: theme.bg }]}>
      <Screen screen="end" testID="station-end" hud={hud} primary={main} actions={rail} backdrop={backdrop} />
      {settings.sheet}
      <Sheet visible={detailsOpen} onClose={() => setDetailsOpen(false)} title={t('station.score.title')} screen="end" openerRef={detailsRef} testID="station-score-sheet">
        <Terms model={model} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  grow: { flexGrow: 1 },
  main: { padding: RESULT_PAD, gap: RESULT_GAP, justifyContent: 'center' },
  banner: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2 },
  title: { fontSize: RESULT_TITLE_SIZE, fontWeight: '700', textAlign: 'center' },
  score: { flexDirection: 'row', alignItems: 'center', gap: SCORE_GAP },
  scoreLabel: { fontSize: SCORE_LABEL_SIZE, fontWeight: '700', flex: 1 },
  scoreValue: { fontSize: SCORE_VALUE_SIZE, fontWeight: '700' },
  cause: { fontSize: CAUSE_SIZE, textAlign: 'center' },
  rail: { padding: RAIL_PAD, gap: RAIL_GAP },
  pair: { flexDirection: 'row', gap: RAIL_GAP },
  half: { flex: 1, minWidth: 0 },
  card: { borderWidth: 1, padding: CARD_PAD },
  cardText: { fontSize: CARD_SIZE },
  term: { fontSize: 15 },
  total: { fontWeight: '700' },
});
