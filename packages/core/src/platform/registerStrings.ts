// Run-time registration of lazily loaded strings. In its own module, not in i18n.ts, so that its body
// ships with whoever calls it (the station chunk, the mobile app) and not with the web's initial load.
import { STRINGS } from './strings';

/**
 * Adds lazily loaded strings (the station chunk) to the shared tables. Idempotent: registering the
 * same keys with the same text again is a no-op. A key that already exists with different text throws.
 */
export function registerStrings(en: Record<string, string>, es: Record<string, string>): void {
  for (const [table, add] of [[STRINGS.en, en], [STRINGS.es, es]] as const) {
    const current = table as Record<string, string>;
    for (const [key, value] of Object.entries(add)) {
      if (key in current && current[key] !== value) throw new Error(`registerStrings: key already defined with another text: ${key}`);
    }
  }
  Object.assign(STRINGS.en, en);
  Object.assign(STRINGS.es, es);
}
