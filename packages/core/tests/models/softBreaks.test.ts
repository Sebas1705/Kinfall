import { describe, expect, it } from 'vitest';
import { softBreaks } from '../../src/models/softBreaks';

describe('softBreaks', () => {
  it('long words get one soft hyphen at a syllable-like place', () => {
    expect(softBreaks('Invernadero')).toBe('Inverna­dero');
    expect(softBreaks('Greenhouse')).toBe('Green­house');
    expect(softBreaks('bloqueado')).toBe('blo­queado');
  });

  it('short words are left alone', () => {
    expect(softBreaks('Carga')).toBe('Carga');
    expect(softBreaks('Life support')).toBe('Life support');
    expect(softBreaks('Hábitat')).toBe('Hábitat');
  });
});
