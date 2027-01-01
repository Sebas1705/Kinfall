// The station's save could not be read (it failed validation): the save is left in place, and the only way on is
// to discard it, confirmed inline (the rail's Discard it turns into the question; a yes just after it opened is
// ignored, see ConfirmPanel), after which a new campaign starts. Games (in Settings) and Android back leave with the
// save untouched; back first drops an open question.
import { t } from '@kinfall/core/platform/i18n';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, View } from 'react-native';

import { useLang } from '../../platform/LangContext';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { AppText } from '../../ui/AppText';
import { Button } from '../../ui/Button';
import { ConfirmPanel } from '../../ui/ConfirmPanel';
import { Hud } from '../../ui/Hud';
import { RevealScroll, Screen } from '../../ui/Screen';
import { useSheetBackdropProps } from '../../ui/Sheet';
import { useLayoutSpec } from '../../ui/useLayoutSpec';
import { useSettingsSheet } from '../../ui/useSettingsSheet';
import { RAIL_GAP, RAIL_PAD } from './planMetrics';
import { StationSaveBanner } from './PlanView';

const RAIL_INSETS = { top: RAIL_PAD, bottom: RAIL_PAD, left: RAIL_PAD, right: RAIL_PAD };

export function CorruptView({ onExit }: { onExit: () => void }) {
  const { session, snapshot } = useStationSession();
  const lang = useLang();
  const theme = useTheme();
  const spec = useLayoutSpec('station');
  const consoleMode = spec.mode === 'console';
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(confirming);
  confirmingRef.current = confirming;
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const titleRef = useRef<ComponentRef<typeof AppText>>(null);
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

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmingRef.current) setConfirming(false);
      else onExitRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (snapshot.arrival > 0 && titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, [snapshot.arrival]);

  const hud = (
    <Hud screen="station" zoneLabel={t('screen.station')} titleRef={titleRef} titleTestID="station-heading" onSettings={settings.open} settingsRef={settings.openerRef} />
  );
  const main = (
    <View style={styles.main}>
      <StationSaveBanner />
      <AppText style={[styles.text, { color: theme.text }]} testID="station-corrupt-text">
        {t('station.save.corrupt')}
      </AppText>
    </View>
  );
  const choice = confirming ? (
    <ConfirmPanel
      question={t('station.save.discardAsk')}
      yes={t('station.save.discard')}
      no={t('station.save.keep')}
      onYes={() => {
        setConfirming(false);
        session.discardSave();
      }}
      onNo={() => setConfirming(false)}
      testID="station-discard-confirm"
    />
  ) : (
    <View style={styles.choices}>
      <Button label={t('station.save.discard')} onPress={() => setConfirming(true)} testID="station-discard" />
      {/* A damaged daily save can be left as it is. */}
      {snapshot.daily ? <Button label={t('station.daily.back')} onPress={() => void session.open()} testID="station-daily-back" /> : null}
    </View>
  );
  // The question can outgrow a console rail (large text, Spanish): the rail then scrolls, and the panel reveals
  // itself there (ConfirmPanel asks its scroll area), so yes and no are never left below the fold.
  const rail = consoleMode ? (
    <RevealScroll style={styles.fill} contentPadding={RAIL_INSETS} maxWidth={spec.regions.content.width} testID="station-corrupt-rail">
      {choice}
    </RevealScroll>
  ) : (
    <View style={styles.rail}>{choice}</View>
  );

  return (
    <View style={styles.fill}>
      <Screen screen="station" testID="station-corrupt" hud={hud} primary={main} actions={rail} backdrop={backdrop} />
      {settings.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  main: { flex: 1, justifyContent: 'center', padding: 16, gap: 12 },
  text: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  rail: { padding: RAIL_PAD, gap: RAIL_GAP },
  choices: { gap: RAIL_GAP },
});
