// The Station route: opens the station session's save slot on mount (which waits for the writes of an earlier
// visit, then resumes the campaign, starts one or reports a corrupt save; until that open has begun it draws
// loading, never the snapshot an earlier visit left) and draws the view of its snapshot:
// loading, the plan, the shift report, the end of the campaign or the corrupt save. It also holds the build sheet
// over the plan, which closes by itself when the plan it was opened on is gone (another screen, a new campaign, a
// reopened slot). A language change re-labels the visible screen through the session (`refresh`: the view, the
// selection and the focus stay).
// Each view handles Android back itself; while nothing is drawn yet (loading), back leaves.
import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { useLang } from '../../platform/LangContext';
import { useStationSession } from '../../station/useStationSession';
import { useTheme } from '../../theme';
import { BuildSheet } from './BuildSheet';
import { CorruptView } from './CorruptView';
import { DailyPanel } from './DailyPanel';
import { PlanView } from './PlanView';
import { ShiftView } from './ShiftView';
import { StationEndView } from './StationEndView';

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

  // The session outlives the route: until this visit's open has begun (it turns the view to loading at once),
  // what an earlier visit left there is never drawn, focused or spoken.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    void session.open();
    setOpened(true);
  }, [session]);

  // Only a change of language re-labels (not the first render).
  const shownLang = useRef(lang);
  useEffect(() => {
    if (shownLang.current === lang) return;
    shownLang.current = lang;
    session.refresh();
  }, [lang, session]);

  const { arrival, selected } = snapshot;
  const view = opened ? snapshot.view : 'loading';

  // The slot being built in, and the arrival it was asked on: another screen or campaign is another arrival.
  const [building, setBuilding] = useState<{ slot: number; arrival: number } | null>(null);
  const buildSlot = building && view === 'station' && building.arrival === arrival && building.slot === selected ? building.slot : null;
  // A closed-by-itself request is dropped, so it can never come back.
  useEffect(() => {
    if (building && buildSlot === null) setBuilding(null);
  }, [building, buildSlot]);
  const openBuild = (slot: number) => setBuilding({ slot, arrival: session.getSnapshot().arrival });

  const drawsOwnBack = view !== 'loading';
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
    const sheet = { visible: buildSlot !== null, node: <BuildSheet slot={buildSlot} onClose={() => setBuilding(null)} /> };
    body = <PlanView onExit={onExit} onBuild={openBuild} sheet={sheet} />;
  } else if (view === 'shift') {
    // A new report (another arrival) starts its own animation; a redraw (a language change) keeps it.
    body = <ShiftView key={arrival} onExit={onExit} />;
  } else if (view === 'end') {
    body = <StationEndView onExit={onExit} />;
  } else if (view === 'panel') {
    body = <DailyPanel />;
  } else if (view === 'corrupt') {
    body = <CorruptView onExit={onExit} />;
  } else {
    body = <View style={[styles.fill, { backgroundColor: theme.bg }]} testID="station-loading" />;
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
