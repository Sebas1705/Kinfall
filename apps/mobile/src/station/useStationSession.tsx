// React side of the station session: one session per app, handed down by context and read with
// useSyncExternalStore so every station screen re-renders on a new snapshot (and only then).
import { createContext, useContext, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';

import type { StationSession, StationSnapshot } from './session';

const SessionContext = createContext<StationSession | null>(null);

export function StationSessionProvider({ session, children }: { session: StationSession; children: ReactNode }): ReactElement {
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

export function useStationSession(): { session: StationSession; snapshot: StationSnapshot } {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useStationSession needs a StationSessionProvider');
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return { session, snapshot };
}
