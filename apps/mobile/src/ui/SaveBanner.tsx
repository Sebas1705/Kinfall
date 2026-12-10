import { t } from '@kinfall/core/platform/i18n';
import { StyleSheet, View } from 'react-native';
import { AppText } from './AppText';

import { useAnnounce } from '../platform/announce';
import { useLang } from '../platform/LangContext';
import { useRunSession } from '../run/useRunSession';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Plate, usePlateText } from './PixelFrame';

/** Non-blocking "could not save" warning: once per failure streak, dismissible, gone after a good save. */
export function SaveBanner() {
  const { session, snapshot } = useRunSession();
  useLang();
  const warning = snapshot.saveWarning;
  const text = warning ? t('save.failed', { reason: warning.error.replace(/[.\s]+$/, '') }) : '';
  return <SaveWarningBox warningKey={warning} text={text} onDismiss={() => session.dismissSaveWarning()} testID="save-warning" />;
}

export interface SaveWarningBoxProps {
  /** The warning being shown (null hides the box); a new one is announced once on iOS. */
  warningKey: unknown;
  text: string;
  onDismiss: () => void;
  /** testIDs `${testID}` and `${testID}-dismiss`. */
  testID: string;
}

/** The look of a save warning (Kinfall's run and the station): a plate with a warning stripe, the sentence and Dismiss. */
export function SaveWarningBox({ warningKey, text, onDismiss, testID }: SaveWarningBoxProps) {
  const theme = useTheme();
  const ink = usePlateText();
  useAnnounce(warningKey, text);
  if (warningKey === null || warningKey === undefined) return null;
  return (
    <Plate style={styles.box} testID={testID}>
      {/* Warning stripe; the words say what happened. */}
      <View style={[styles.stripe, { backgroundColor: theme.danger }]} />
      <AppText style={[styles.text, { color: ink.text }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {text}
      </AppText>
      <Button label={t('save.dismiss')} onPress={onDismiss} testID={`${testID}-dismiss`} />
    </Plate>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, paddingLeft: 22 },
  stripe: { position: 'absolute', left: 12, top: 12, bottom: 12, width: 5 },
  text: { fontSize: 16 },
});
