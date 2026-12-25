/**
 * Ten-porutham (Tamil horoscope compatibility) check computed ONLY from the nakshatra and rasi each
 * member stated. No planetary positions are estimated (reference rule: "Charts calculated from real
 * birth data, never estimated"). Results are traditional indicators, not predictions.
 */
import { NAKSHATRAS, RASIS } from '@vivahaa/shared';

export type PoruthamResult = 'match' | 'partial' | 'no';
export interface PoruthamItem {
  key: string;
  name: string;
  result: PoruthamResult;
  essential: boolean;
  detail: string;
}
export interface PoruthamReport {
  applicable: boolean;
  reason?: string;
  items: PoruthamItem[];
  score: number; // matches + 0.5 * partials, out of 10
  outOf: 10;
  status: 'Good' | 'Average' | 'Check Required' | 'Not applicable';
  disclaimer: string;
}

const DISCLAIMER =
  'Calculated from the nakshatra and rasi each member entered, using the traditional ten-porutham rules. It is not a prediction. Families usually consult a qualified astrologer before deciding.';

const idx = (n: string) => NAKSHATRAS.indexOf(n as (typeof NAKSHATRAS)[number]); // 0..26
const ridx = (r: string) => RASIS.indexOf(r as (typeof RASIS)[number]); // 0..11
/** Count from a to b inclusive, the way porutham tables are read (same star = 1). */
const countFrom = (from: number, to: number, mod: number) => ((to - from + mod) % mod) + 1;

const GANA: Record<string, 'Deva' | 'Manushya' | 'Rakshasa'> = {};
for (const n of ['Ashwini', 'Mrigashira', 'Punarvasu', 'Pushya', 'Hasta', 'Swati', 'Anuradha', 'Shravana', 'Revati']) GANA[n] = 'Deva';
for (const n of ['Bharani', 'Rohini', 'Ardra', 'Purva Phalguni', 'Uttara Phalguni', 'Purva Ashadha', 'Uttara Ashadha', 'Purva Bhadrapada', 'Uttara Bhadrapada']) GANA[n] = 'Manushya';
for (const n of ['Krittika', 'Ashlesha', 'Magha', 'Chitra', 'Vishakha', 'Jyeshtha', 'Mula', 'Dhanishta', 'Shatabhisha']) GANA[n] = 'Rakshasa';

const YONI: Record<string, [string, 'M' | 'F']> = {
  Ashwini: ['Horse', 'M'], Bharani: ['Elephant', 'M'], Krittika: ['Goat', 'F'], Rohini: ['Serpent', 'M'],
  Mrigashira: ['Serpent', 'F'], Ardra: ['Dog', 'F'], Punarvasu: ['Cat', 'F'], Pushya: ['Goat', 'M'],
  Ashlesha: ['Cat', 'M'], Magha: ['Rat', 'M'], 'Purva Phalguni': ['Rat', 'F'], 'Uttara Phalguni': ['Cow', 'M'],
  Hasta: ['Buffalo', 'F'], Chitra: ['Tiger', 'F'], Swati: ['Buffalo', 'M'], Vishakha: ['Tiger', 'M'],
  Anuradha: ['Deer', 'F'], Jyeshtha: ['Deer', 'M'], Mula: ['Dog', 'M'], 'Purva Ashadha': ['Monkey', 'M'],
  'Uttara Ashadha': ['Mongoose', 'M'], Shravana: ['Monkey', 'F'], Dhanishta: ['Lion', 'F'], Shatabhisha: ['Horse', 'F'],
  'Purva Bhadrapada': ['Lion', 'M'], 'Uttara Bhadrapada': ['Cow', 'F'], Revati: ['Elephant', 'F'],
};
const YONI_ENEMIES: [string, string][] = [
  ['Horse', 'Buffalo'], ['Elephant', 'Lion'], ['Goat', 'Monkey'], ['Serpent', 'Mongoose'], ['Dog', 'Deer'], ['Cat', 'Rat'], ['Cow', 'Tiger'],
];

const RAJJU: Record<string, string> = {};
for (const n of ['Ashwini', 'Ashlesha', 'Magha', 'Jyeshtha', 'Mula', 'Revati']) RAJJU[n] = 'Pada (feet)';
for (const n of ['Bharani', 'Pushya', 'Purva Phalguni', 'Anuradha', 'Purva Ashadha', 'Uttara Bhadrapada']) RAJJU[n] = 'Kati (waist)';
for (const n of ['Krittika', 'Punarvasu', 'Uttara Phalguni', 'Vishakha', 'Uttara Ashadha', 'Purva Bhadrapada']) RAJJU[n] = 'Nabhi (navel)';
for (const n of ['Rohini', 'Ardra', 'Hasta', 'Swati', 'Shravana', 'Shatabhisha']) RAJJU[n] = 'Kanta (neck)';
for (const n of ['Mrigashira', 'Chitra', 'Dhanishta']) RAJJU[n] = 'Siro (head)';

const VEDHA_PAIRS: [string, string][] = [
  ['Ashwini', 'Jyeshtha'], ['Bharani', 'Anuradha'], ['Krittika', 'Vishakha'], ['Rohini', 'Swati'], ['Ardra', 'Shravana'],
  ['Punarvasu', 'Uttara Ashadha'], ['Pushya', 'Purva Ashadha'], ['Ashlesha', 'Mula'], ['Magha', 'Revati'],
  ['Purva Phalguni', 'Uttara Bhadrapada'], ['Uttara Phalguni', 'Purva Bhadrapada'], ['Hasta', 'Shatabhisha'],
  ['Mrigashira', 'Dhanishta'], ['Chitra', 'Dhanishta'], ['Mrigashira', 'Chitra'],
];

const RASI_LORD: Record<string, string> = {
  Mesha: 'Mars', Vrishabha: 'Venus', Mithuna: 'Mercury', Kataka: 'Moon', Simha: 'Sun', Kanya: 'Mercury',
  Tula: 'Venus', Vrischika: 'Mars', Dhanus: 'Jupiter', Makara: 'Saturn', Kumbha: 'Saturn', Meena: 'Jupiter',
};
const RELATION: Record<string, { friends: string[]; enemies: string[] }> = {
  Sun: { friends: ['Moon', 'Mars', 'Jupiter'], enemies: ['Venus', 'Saturn'] },
  Moon: { friends: ['Sun', 'Mercury'], enemies: [] },
  Mars: { friends: ['Sun', 'Moon', 'Jupiter'], enemies: ['Mercury'] },
  Mercury: { friends: ['Sun', 'Venus'], enemies: ['Moon'] },
  Jupiter: { friends: ['Sun', 'Moon', 'Mars'], enemies: ['Mercury', 'Venus'] },
  Venus: { friends: ['Mercury', 'Saturn'], enemies: ['Sun', 'Moon'] },
  Saturn: { friends: ['Mercury', 'Venus'], enemies: ['Sun', 'Moon', 'Mars'] },
};
const relation = (a: string, b: string): 'friend' | 'neutral' | 'enemy' =>
  RELATION[a].friends.includes(b) ? 'friend' : RELATION[a].enemies.includes(b) ? 'enemy' : 'neutral';

const VASYA: Record<string, string[]> = {
  Mesha: ['Simha', 'Vrischika'], Vrishabha: ['Kataka', 'Tula'], Mithuna: ['Kanya'], Kataka: ['Vrischika', 'Dhanus'],
  Simha: ['Tula'], Kanya: ['Mithuna', 'Meena'], Tula: ['Kanya', 'Makara'], Vrischika: ['Kataka'], Dhanus: ['Meena'],
  Makara: ['Mesha', 'Kumbha'], Kumbha: ['Mesha'], Meena: ['Makara'],
};

export interface StarInput {
  nakshatra?: string | null;
  rasi?: string | null;
}

export function computePorutham(girl: StarInput, boy: StarInput): PoruthamReport {
  const na = (reason: string): PoruthamReport => ({ applicable: false, reason, items: [], score: 0, outOf: 10, status: 'Not applicable', disclaimer: DISCLAIMER });
  if (!girl.nakshatra || !boy.nakshatra || !girl.rasi || !boy.rasi) return na('Both members need to add their nakshatra and rasi.');
  const g = idx(girl.nakshatra), b = idx(boy.nakshatra), gr = ridx(girl.rasi), br = ridx(boy.rasi);
  if (g < 0 || b < 0 || gr < 0 || br < 0) return na('Unrecognised nakshatra or rasi.');

  const items: PoruthamItem[] = [];
  const starCount = countFrom(g, b, 27);

  // 1. Dina
  const dinaRem = starCount % 9;
  items.push({
    key: 'dina', name: 'Dina', essential: true,
    result: starCount === 1 ? 'partial' : [0, 2, 4, 6, 8].includes(dinaRem) ? 'match' : 'no',
    detail: starCount === 1 ? 'Same nakshatra — traditionally reviewed case by case.' : `Boy's star is ${starCount} from the girl's star.`,
  });

  // 2. Gana
  const gg = GANA[girl.nakshatra], bg = GANA[boy.nakshatra];
  let gana: PoruthamResult = 'no';
  if (gg === bg) gana = 'match';
  else if (gg === 'Deva' && bg === 'Manushya') gana = 'match';
  else if (gg === 'Manushya' && bg === 'Deva') gana = 'partial';
  items.push({ key: 'gana', name: 'Gana', essential: true, result: gana, detail: `Girl: ${gg}, boy: ${bg}.` });

  // 3. Mahendra
  items.push({
    key: 'mahendra', name: 'Mahendra', essential: false,
    result: [4, 7, 10, 13, 16, 19, 22, 25].includes(starCount) ? 'match' : 'no',
    detail: `Star count ${starCount}.`,
  });

  // 4. Stree Deergha
  items.push({
    key: 'streeDeergha', name: 'Stree Deergha', essential: false,
    result: starCount > 13 ? 'match' : starCount > 7 ? 'partial' : 'no',
    detail: `Star count ${starCount} (more than 13 is considered good).`,
  });

  // 5. Yoni
  const [ga, gs] = YONI[girl.nakshatra], [ba, bs] = YONI[boy.nakshatra];
  const enemy = YONI_ENEMIES.some(([x, y]) => (x === ga && y === ba) || (x === ba && y === ga));
  items.push({
    key: 'yoni', name: 'Yoni', essential: true,
    result: enemy ? 'no' : ga === ba || (bs === 'M' && gs === 'F') ? 'match' : 'partial',
    detail: `Girl: ${ga} (${gs === 'M' ? 'male' : 'female'}), boy: ${ba} (${bs === 'M' ? 'male' : 'female'})${enemy ? ' — opposing yonis' : ''}.`,
  });

  // 6. Rasi
  const rasiCount = countFrom(gr, br, 12);
  items.push({
    key: 'rasi', name: 'Rasi', essential: true,
    result: rasiCount === 1 ? 'partial' : [7, 9, 10, 11, 12].includes(rasiCount) ? 'match' : 'no',
    detail: `Boy's rasi is ${rasiCount} from the girl's rasi${rasiCount === 8 ? ' (6/8 position)' : ''}.`,
  });

  // 7. Rasyadhipati
  const gl = RASI_LORD[girl.rasi], bl = RASI_LORD[boy.rasi];
  let lord: PoruthamResult;
  if (gl === bl) lord = 'match';
  else {
    const r1 = relation(gl, bl), r2 = relation(bl, gl);
    lord = r1 === 'enemy' || r2 === 'enemy' ? 'no' : r1 === 'friend' || r2 === 'friend' ? 'match' : 'partial';
  }
  items.push({ key: 'rasyadhipati', name: 'Rasyadhipati', essential: false, result: lord, detail: `Rasi lords: ${gl} and ${bl}.` });

  // 8. Vasya
  const vasya = VASYA[girl.rasi].includes(boy.rasi) || VASYA[boy.rasi].includes(girl.rasi);
  items.push({ key: 'vasya', name: 'Vasya', essential: false, result: vasya ? 'match' : 'no', detail: vasya ? 'Rasis attract each other.' : 'No vasya relation.' });

  // 9. Rajju (essential)
  const sameRajju = RAJJU[girl.nakshatra] === RAJJU[boy.nakshatra];
  items.push({
    key: 'rajju', name: 'Rajju', essential: true, result: sameRajju ? 'no' : 'match',
    detail: sameRajju ? `Both in ${RAJJU[girl.nakshatra]} rajju.` : `${RAJJU[girl.nakshatra]} and ${RAJJU[boy.nakshatra]}.`,
  });

  // 10. Vedha
  const vedha = VEDHA_PAIRS.some(([x, y]) => (x === girl.nakshatra && y === boy.nakshatra) || (y === girl.nakshatra && x === boy.nakshatra));
  items.push({ key: 'vedha', name: 'Vedha', essential: true, result: vedha ? 'no' : 'match', detail: vedha ? 'The two stars are a vedha pair.' : 'No vedha.' });

  const score = items.reduce((s, i) => s + (i.result === 'match' ? 1 : i.result === 'partial' ? 0.5 : 0), 0);
  const essentialFail = items.some((i) => i.essential && i.result === 'no' && (i.key === 'rajju' || i.key === 'vedha'));
  const status = essentialFail ? 'Check Required' : score >= 7 ? 'Good' : score >= 5 ? 'Average' : 'Check Required';
  return { applicable: true, items, score, outOf: 10, status, disclaimer: DISCLAIMER };
}
