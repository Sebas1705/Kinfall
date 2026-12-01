// Hub (game selection) strings. Merged into the main tables in strings.ts. The survival name is provisional.

export const hubEn = {
  'screen.hub': 'Games',
  'hub.title': 'Choose a game',
  'hub.play': 'Play',
  'hub.soon': 'Coming soon',
  'hub.soonAnnounce': '{game} is coming soon.',
  'hub.games': 'Games',
  'hub.loading': 'Loading…',
  'hub.loadFailed': 'Could not load. Try again.',
  'hub.game.kinfall.name': 'Kinfall',
  'hub.game.kinfall.tagline': 'A creature roguelike: build a team and survive the run.',
  'hub.game.simulator.name': 'Station',
  'hub.game.simulator.tagline': 'Run a space station: keep the power on, the air breathable and the crew alive.',
  'hub.game.survival.name': 'Survival',
  'hub.game.survival.tagline': 'Coming soon.',
} as const;

export const hubEs: Record<keyof typeof hubEn, string> = {
  'screen.hub': 'Juegos',
  'hub.title': 'Elige un juego',
  'hub.play': 'Jugar',
  'hub.soon': 'Próximamente',
  'hub.soonAnnounce': '{game} llegará pronto.',
  'hub.games': 'Juegos',
  'hub.loading': 'Cargando…',
  'hub.loadFailed': 'No se pudo cargar. Inténtalo de nuevo.',
  'hub.game.kinfall.name': 'Kinfall',
  'hub.game.kinfall.tagline': 'Un roguelike de criaturas: forma un equipo y sobrevive a la partida.',
  'hub.game.simulator.name': 'Estación',
  'hub.game.simulator.tagline': 'Dirige una estación espacial: mantén la energía, el aire respirable y a la tripulación con vida.',
  'hub.game.survival.name': 'Supervivencia',
  'hub.game.survival.tagline': 'Próximamente.',
};
