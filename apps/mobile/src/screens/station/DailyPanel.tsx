// The daily challenge's panel in the console layout (screen id `station`): today's date and a field for a code in the
// primary region; Play today, the saved attempt and the way back to the campaign in the rail. Leaving an unfinished
// attempt is confirmed in the rail. Android back drops the question, else returns to the campaign.
import { t } from '@kinfall/core/platform/i18n';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { useAnnounce } from '../../platform/announce';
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

export function DailyPanel() {
  const { session, snapshot } = useStationSession();
  const theme = useTheme();
  const spec = useLayoutSpec('station');
  const consoleMode = spec.mode === 'console';
  const model = snapshot.panel;

  const [code, setCode] = useState('');
  // The latest refusal. Only a refused code is announced on the panel; a re-label (a language change) drops it.
  const refusal = snapshot.announcement;
  /** What a yes would do, while the question is open. */
  const [confirming, setConfirming] = useState<(() => void) | null>(null);
  const confirmingRef = useRef(confirming);
  confirmingRef.current = confirming;
  const titleRef = useRef<ComponentRef<typeof AppText>>(null);
  const settings = useSettingsSheet();
  const backdrop = useSheetBackdropProps(settings.visible);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmingRef.current) setConfirming(null);
      else void session.open();
      return true;
    });
    return () => sub.remove();
  }, [session]);

  useEffect(() => {
    if (snapshot.arrival > 0 && titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
  }, [snapshot.arrival]);

  // iOS has no live regions: speak each refusal there.
  useAnnounce(refusal?.n ?? null, refusal?.text ?? '');

  if (!model) return null;

  const submit = () => {
    if (confirming) return;
    const result = session.submitCode(code);
    if (result && 'confirm' in result) setConfirming(() => result.confirm);
  };
  const playToday = () => {
    // The date is read at the press: the panel may have been open across midnight.
    const play = () => session.playDaily(session.today(), true);
    if (model.needsConfirm) setConfirming(() => play);
    else play();
  };

  const hud = (
    <Hud screen="station" zoneLabel={model.title} titleRef={titleRef} titleTestID="station-heading" onSettings={settings.open} settingsRef={settings.openerRef} />
  );
  const main = (
    <View style={styles.fill}>
      <StationSaveBanner />
      <ScrollView style={consoleMode ? styles.fill : null} contentContainerStyle={styles.main} keyboardShouldPersistTaps="handled">
        <AppText style={[styles.text, { color: theme.text }]} testID="station-daily-today">
          {model.todayLabel}
        </AppText>
        <TextInput
          style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface }]}
          value={code}
          onChangeText={setCode}
          onSubmitEditing={submit}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={32}
          placeholder="KF-S1-…"
          placeholderTextColor={theme.muted}
          accessibilityLabel={t('station.daily.codeLabel')}
          testID="station-daily-input"
        />
        <Button label={t('station.daily.codePlay')} onPress={submit} testID="station-daily-code" />
        {/* Always there, so a new text is a change Android speaks; a new `n` re-mounts it, so a repeat is read again. */}
        <View accessibilityLiveRegion="polite" testID="station-daily-message">
          {refusal ? (
            <AppText key={refusal.n} style={[styles.text, { color: theme.text }]} testID="station-daily-error">
              {refusal.text}
            </AppText>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );

  const buttons = confirming ? (
    <ConfirmPanel
      question={t('station.daily.replaceAsk')}
      yes={t('station.daily.replaceYes')}
      no={t('station.save.keep')}
      onYes={() => {
        setConfirming(null);
        confirming();
      }}
      onNo={() => setConfirming(null)}
      testID="station-daily-confirm"
    />
  ) : (
    <View style={styles.buttons}>
      <Button label={t('station.daily.playToday')} onPress={playToday} variant="primary" testID="station-daily-play" />
      {model.resume ? <Button label={model.resume.label} onPress={() => session.playDaily(model.resume!.date, false)} testID="station-daily-continue" /> : null}
      {model.last ? <Button label={model.last.label} onPress={() => session.playDaily(model.last!.date, false)} testID="station-daily-last" /> : null}
      <Button label={t('station.daily.back')} onPress={() => void session.open()} testID="station-daily-back" />
    </View>
  );
  const rail = consoleMode ? (
    <RevealScroll style={styles.fill} contentPadding={RAIL_INSETS} maxWidth={spec.regions.content.width}>
      {buttons}
    </RevealScroll>
  ) : (
    <View style={styles.rail}>{buttons}</View>
  );

  return (
    <View style={[styles.fill, { backgroundColor: theme.bg }]}>
      <Screen screen="station" testID="station-daily-panel" hud={hud} primary={main} actions={rail} backdrop={backdrop} />
      {settings.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minHeight: 0 },
  main: { padding: 12, gap: 8 },
  text: { fontSize: 15, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 2, paddingHorizontal: 10, fontSize: 17 },
  rail: { padding: RAIL_PAD, gap: RAIL_GAP },
  buttons: { gap: RAIL_GAP },
});
