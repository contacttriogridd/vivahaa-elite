import { computePorutham } from './porutham';

describe('computePorutham', () => {
  it('is not applicable without both stars and rasis', () => {
    const r = computePorutham({ nakshatra: 'Ashwini', rasi: 'Mesha' }, { nakshatra: null, rasi: 'Simha' });
    expect(r.applicable).toBe(false);
    expect(r.status).toBe('Not applicable');
    expect(r.items).toHaveLength(0);
  });

  it('rejects unknown names instead of guessing', () => {
    const r = computePorutham({ nakshatra: 'Nope', rasi: 'Mesha' }, { nakshatra: 'Ashwini', rasi: 'Mesha' });
    expect(r.applicable).toBe(false);
  });

  it('returns all ten poruthams with a disclaimer', () => {
    const r = computePorutham({ nakshatra: 'Rohini', rasi: 'Vrishabha' }, { nakshatra: 'Hasta', rasi: 'Kanya' });
    expect(r.applicable).toBe(true);
    expect(r.items.map((i) => i.key)).toEqual([
      'dina', 'gana', 'mahendra', 'streeDeergha', 'yoni', 'rasi', 'rasyadhipati', 'vasya', 'rajju', 'vedha',
    ]);
    expect(r.outOf).toBe(10);
    expect(r.disclaimer).toMatch(/not a prediction/i);
  });

  it('flags same rajju and forces Check Required', () => {
    // Rohini and Hasta are both Kanta rajju
    const r = computePorutham({ nakshatra: 'Rohini', rasi: 'Vrishabha' }, { nakshatra: 'Hasta', rasi: 'Kanya' });
    expect(r.items.find((i) => i.key === 'rajju')!.result).toBe('no');
    expect(r.status).toBe('Check Required');
  });

  it('flags a vedha pair', () => {
    const r = computePorutham({ nakshatra: 'Ashwini', rasi: 'Mesha' }, { nakshatra: 'Jyeshtha', rasi: 'Vrischika' });
    expect(r.items.find((i) => i.key === 'vedha')!.result).toBe('no');
    expect(r.status).toBe('Check Required');
  });

  it('counts stars from the girl to the boy (inclusive)', () => {
    // Ashwini (1) -> Rohini (4): count 4 is a Mahendra position
    const r = computePorutham({ nakshatra: 'Ashwini', rasi: 'Mesha' }, { nakshatra: 'Rohini', rasi: 'Vrishabha' });
    expect(r.items.find((i) => i.key === 'mahendra')!.result).toBe('match');
    expect(r.items.find((i) => i.key === 'dina')!.detail).toContain('4 from');
  });

  it('keeps the score within 0..10 and consistent with item results', () => {
    const r = computePorutham({ nakshatra: 'Magha', rasi: 'Simha' }, { nakshatra: 'Uttara Ashadha', rasi: 'Makara' });
    const expected = r.items.reduce((s, i) => s + (i.result === 'match' ? 1 : i.result === 'partial' ? 0.5 : 0), 0);
    expect(r.score).toBe(expected);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(10);
  });
});
