import data from './data/taxonomy.json';

/**
 * Religion → caste → subcaste taxonomy and the Kongu Vellalar Gounder kulam list, extracted
 * from the reference site (see docs/01-reference-content-inventory.md §8).
 */
export interface CasteEntry {
  id: string;
  label: string;
  attestedBy?: string[];
  subcastes: { id: string; label: string }[];
  kulamModule?: 'kongu';
}
export interface ReligionEntry {
  id: string;
  label: string;
  castes: CasteEntry[];
  skipsCaste?: boolean;
}
export interface KulamEntry {
  id: string;
  name: string;
  tamil?: string;
  aliases?: string[];
}

export const RELIGIONS = data.religions as ReligionEntry[];
export const KONGU_KULAMS = data.kongu_kulams as KulamEntry[];

export const findReligion = (id?: string | null) => RELIGIONS.find((r) => r.id === id);
export const findCaste = (religionId?: string | null, casteId?: string | null) =>
  findReligion(religionId)?.castes.find((c) => c.id === casteId);
export const castesFor = (religionId?: string | null) => findReligion(religionId)?.castes ?? [];
export const subcastesFor = (religionId?: string | null, casteId?: string | null) =>
  findCaste(religionId, casteId)?.subcastes ?? [];
export const usesKonguKulam = (religionId?: string | null, casteId?: string | null) =>
  findCaste(religionId, casteId)?.kulamModule === 'kongu';
export const kulamLabel = (k: KulamEntry) => (k.tamil ? `${k.name} (${k.tamil})` : k.name);

/** reference wording, kept in meaning */
export const KULAM_NOTICE =
  'Marriage within the same kulam/koottam is traditionally prohibited in this community. We show this for your information only — it does not restrict who you can view or contact on Vivahaa Elite.';
