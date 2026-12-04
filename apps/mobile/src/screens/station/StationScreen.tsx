// The Station route: opens the station session's save slot on mount (which waits for the writes of an earlier
// visit, then resumes the campaign, starts one or reports a corrupt save) and draws the view of its snapshot:
// loading, the plan or the corrupt save. A language change re-labels the visible screen through the session
// (`refresh`: the view, the selection and the focus stay). Each view handles Android back itself; while nothing
// is drawn yet, back leaves.
import { useEffect, useRef } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { useLang } from '../../platform/LangContext';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { CorruptView } from './CorruptView';
import { PlanView } from './PlanView';

export interface StationScreenProps {
  /** Leaves the station (back to the hub); the save stays. */
  onExit: () => void;
}

export function StationScreen({ onExit }: StationScreenProps) {
  const { session, snapshot } = useStationSession();
  const lang = useLang();
  const theme = useTheme();
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;

  useEffect(() => {
    void session.open();
  }, [session]);

  // Only a change of language re-labels (not the first render).
  const shownLang = useRef(lang);
  useEffect(() => {
    if (shownLang.current === lang) return;
    shownLang.current = lang;
    session.refresh();
  }, [lang, session]);

  const { view } = snapshot;
  const drawsOwnBack = view === 'station' || view === 'corrupt';
  useEffect(() => {
    if (drawsOwnBack) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onExitRef.current();
      return true;
    });
    return () => sub.remove();
  }, [drawsOwnBack]);

  let body;
  if (view === 'station') {
    // The build picker opens through onBuild and is drawn through PlanView's `sheet` (a sibling of its Screen).
    body = <PlanView onExit={onExit} onBuild={() => {}} />;
  } else if (view === 'corrupt') {
    body = <CorruptView onExit={onExit} />;
  } else {
    // Loading, or a view this route does not draw yet (the shift report and the end screen).
    body = <View style={[styles.fill, { backgroundColor: theme.bg }]} testID={view === 'loading' ? 'station-loading' : 'station-pending'} />;
  }
  return (
    <View style={[styles.fill, { backgroundColor: theme.bg }]} testID="station-screen">
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
