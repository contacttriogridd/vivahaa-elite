import { computeCompatibility, MatchSide } from './compatibility';

const NOW = new Date('2026-12-07T00:00:00Z');
const openPrefs = (): NonNullable<MatchSide['prefs']> => ({
  ageMin: 21, ageMax: 40, heightMinCm: null, heightMaxCm: null, maritalStatuses: [], educationLevels: [], professions: [],
  minIncomeBracket: null, cities: [], religionIds: [], casteIds: [], motherTongues: [], foodPreferences: [],
  acceptsSmoking: false, acceptsDrinking: false, familyTypes: [], familyValues: [], horoscopeMatchRequired: false,
});
const side = (over: Partial<MatchSide> = {}): MatchSide => ({
  gender: 'FEMALE', dateOfBirth: new Date('1998-05-01'), heightCm: 160, maritalStatus: 'NEVER_MARRIED', city: 'Coimbatore',
  cityLat: 11.0168, cityLng: 76.9558, religionId: 'hindu', casteId: 'vellalar', motherTongue: 'TAMIL',
  educationLevel: 'GRADUATE', profession: 'Software Engineer', incomeBracket: '10_20L', foodPreference: 'VEGETARIAN',
  smoking: 'NO', drinking: 'NO', familyType: 'NUCLEAR', familyValues: 'MODERATE', nakshatra: null, rasi: null,
  prefs: openPrefs(), ...over,
});

describe('computeCompatibility', () => {
  it('excludes unstated preferences instead of counting them as matches', () => {
    const a = side();
    const b = side({ gender: 'MALE', dateOfBirth: new Date('1995-01-01') });
    const r = computeCompatibility(a, b, NOW);
    const loc = r.forViewer.criteria.find((c) => c.key === 'location')!;
    expect(loc.status).toBe('no_preference');
    // only age (20) + habits (4) are considered when everything else is open
    expect(r.forViewer.consideredWeight).toBe(24);
    expect(r.limitedPreferences).toBe(true);
  });

  it('never includes community criteria unless the member set them', () => {
    const r = computeCompatibility(side(), side({ gender: 'MALE', religionId: 'christian', casteId: 'other' }), NOW);
    const keys = r.forViewer.criteria.map((c) => c.key);
    expect(keys).not.toContain('religion');
    expect(keys).not.toContain('caste');
    expect(keys).not.toContain('motherTongue');
  });

  it('scores community only against what the member chose', () => {
    const a = side({ prefs: { ...openPrefs(), religionIds: ['hindu'] } });
    const r = computeCompatibility(a, side({ gender: 'MALE', religionId: 'christian' }), NOW);
    expect(r.forViewer.criteria.find((c) => c.key === 'religion')!.status).toBe('no_match');
  });

  it('is two-way: averages each side’s view', () => {
    const strict = side({ prefs: { ...openPrefs(), ageMin: 30, ageMax: 32 } });
    const other = side({ gender: 'MALE', dateOfBirth: new Date('2000-01-01') }); // 26
    const r = computeCompatibility(strict, other, NOW);
    expect(r.forViewer.criteria.find((c) => c.key === 'age')!.status).toBe('no_match');
    expect(r.forOther.score).toBe(100);
    expect(r.score).toBe(Math.round(((r.forViewer.score ?? 0) + 100) / 2));
  });

  it('gives partial credit just outside the age range', () => {
    const a = side({ prefs: { ...openPrefs(), ageMin: 30, ageMax: 32 } });
    const b = side({ gender: 'MALE', dateOfBirth: new Date('1992-01-01') }); // 34
    const age = computeCompatibility(a, b, NOW).forViewer.criteria.find((c) => c.key === 'age')!;
    expect(age.status).toBe('partial');
  });

  it('treats a nearby city as partial when the preferred city is a known service city', () => {
    const a = side({ prefs: { ...openPrefs(), cities: ['Coimbatore'] } });
    const b = side({ gender: 'MALE', city: 'Tirupur', cityLat: 11.1085, cityLng: 77.3411 });
    const loc = computeCompatibility(a, b, NOW).forViewer.criteria.find((c) => c.key === 'location')!;
    expect(loc.status).toBe('partial');
  });

  it('marks missing data as unknown and leaves it out of the score', () => {
    const a = side({ prefs: { ...openPrefs(), heightMinCm: 170 } });
    const b = side({ gender: 'MALE', heightCm: null });
    const r = computeCompatibility(a, b, NOW);
    expect(r.forViewer.criteria.find((c) => c.key === 'height')!.status).toBe('unknown');
    expect(r.forViewer.consideredWeight).toBe(24);
  });

  it('uses porutham only when horoscope matching is required and stars are known', () => {
    const a = side({ nakshatra: 'Ashwini', rasi: 'Mesha', prefs: { ...openPrefs(), horoscopeMatchRequired: true } });
    const noStars = computeCompatibility(a, side({ gender: 'MALE' }), NOW);
    expect(noStars.forViewer.criteria.find((c) => c.key === 'horoscope')!.status).toBe('unknown');
    const withStars = computeCompatibility(a, side({ gender: 'MALE', nakshatra: 'Jyeshtha', rasi: 'Vrischika' }), NOW);
    expect(withStars.forViewer.criteria.find((c) => c.key === 'horoscope')!.status).toBe('no_match'); // vedha
  });

  it('returns null score when neither side has preferences', () => {
    const r = computeCompatibility(side({ prefs: null }), side({ gender: 'MALE', prefs: null }), NOW);
    expect(r.score).toBeNull();
    expect(r.disclaimer).toMatch(/never uses photographs/);
  });

  it('rejects smokers only when the member does not accept smoking', () => {
    const b = side({ gender: 'MALE', smoking: 'YES' });
    expect(computeCompatibility(side(), b, NOW).forViewer.criteria.find((c) => c.key === 'habits')!.status).toBe('no_match');
    const tolerant = side({ prefs: { ...openPrefs(), acceptsSmoking: true } });
    expect(computeCompatibility(tolerant, b, NOW).forViewer.criteria.find((c) => c.key === 'habits')!.status).toBe('match');
  });
});
