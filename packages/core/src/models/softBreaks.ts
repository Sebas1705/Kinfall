// Soft hyphenation of the visible names in narrow station cells, shared by the clients.

const VOWEL = /[aeiouyáéíóúü]/i;
/**
 * Long words get one soft hyphen near their middle, at a vowel followed by a consonant, so a name that does not
 * fit a narrow cell breaks like "Inverna-dero" and not anywhere. Only the visible text carries it: the cell's
 * aria-label is the plain name.
 */
export function softBreaks(text: string): string {
  const v = (ch: string | undefined): boolean => ch !== undefined && VOWEL.test(ch);
  return text.replace(/\p{L}{8,}/gu, (word) => {
    const mid = word.length / 2;
    // Preferred: before a consonant that starts a syllable (vowel, consonant, vowel); else between two consonants.
    const tiers = [(i: number) => v(word[i - 1]) && !v(word[i]) && v(word[i + 1]), (i: number) => !v(word[i - 1]) && !v(word[i])];
    for (const fits of tiers) {
      let best = -1;
      for (let i = 3; i <= word.length - 3; i++) if (fits(i) && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
      if (best >= 0) return `${word.slice(0, best)}\u00AD${word.slice(best)}`;
    }
    return word;
  });
}
