import { EDUCATION_LEVELS, EMPLOYMENT_TYPES, FAMILY_TYPES, FAMILY_VALUES, FOOD_PREFERENCES, INCOME_BRACKETS, labelOf, MARITAL_STATUSES, ASSET_RANGES } from '@vivahaa/shared';
import { footnote, header, keyValues, renderPdf, sectionTitle } from '../../common/pdf';
import type { ProjectedProfile } from './projection';

const height = (cm: number | null) => {
  if (!cm) return null;
  const inches = Math.round(cm / 2.54);
  return `${cm} cm (${Math.floor(inches / 12)}' ${inches % 12}")`;
};

/** Printable biodata built only from the already privacy-filtered projection. */
export function biodataPdf(p: ProjectedProfile, generatedFor: string) {
  return renderPdf(
    (doc) => {
      header(doc, 'MATRIMONIAL BIODATA', [['Profile ID', p.profileCode], ['Generated', new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })]]);
      doc.font('Times-Bold').fontSize(18).fillColor('#242124').text(p.name);
      doc.font('Helvetica').fontSize(10).fillColor('#6B6468').text([p.age ? `${p.age} years` : null, height(p.heightCm), p.location.city].filter(Boolean).join('  ·  '));
      if (p.isVerified) doc.fillColor('#641C32').text('Verified by Vivahaa Elite');

      sectionTitle(doc, 'Personal');
      keyValues(doc, [
        ['Marital status', labelOf(MARITAL_STATUSES, p.maritalStatus)],
        ['Mother tongue', p.motherTongue],
        ['Religion', p.religion?.name],
        ['Community', [p.caste?.name, p.subcaste].filter(Boolean).join(', ')],
        ['Kulam', p.kulam],
        ['Gothram', p.gothram],
        ['Location', [p.location.city, p.location.district, p.location.state].filter(Boolean).join(', ')],
        ['About', p.aboutMe],
      ]);
      if (p.education || p.profession) {
        sectionTitle(doc, 'Education & career');
        keyValues(doc, [
          ['Education', p.education ? `${labelOf(EDUCATION_LEVELS, p.education.highestQualification)} — ${p.education.course}` : null],
          ['Institution', p.education?.institution],
          ['Employment', labelOf(EMPLOYMENT_TYPES, p.profession?.employmentType)],
          ['Profession', p.profession?.profession],
          ['Organisation', p.profession?.company],
          ['Income', 'incomeBracket' in (p.profession ?? {}) ? labelOf(INCOME_BRACKETS, (p.profession as { incomeBracket?: string }).incomeBracket) : null],
        ]);
      }
      if (p.family) {
        sectionTitle(doc, 'Family');
        keyValues(doc, [
          ['Father', [p.family.fatherName, p.family.fatherOccupation].filter(Boolean).join(' — ')],
          ['Mother', [p.family.motherName, p.family.motherOccupation].filter(Boolean).join(' — ')],
          ['Family type', labelOf(FAMILY_TYPES, p.family.familyType)],
          ['Family values', labelOf(FAMILY_VALUES, p.family.familyValues)],
          ['Native place', p.family.familyLocation],
          ['Background', p.family.familyBackground],
        ]);
      }
      if (p.lifestyle) {
        sectionTitle(doc, 'Lifestyle');
        keyValues(doc, [
          ['Food', labelOf(FOOD_PREFERENCES, p.lifestyle.foodPreference)],
          ['Hobbies', p.lifestyle.hobbies.join(', ')],
          ['Languages', p.lifestyle.languagesKnown.join(', ')],
        ]);
      }
      if (p.horoscope) {
        sectionTitle(doc, 'Horoscope');
        keyValues(doc, [
          ['Nakshatra', p.horoscope.nakshatra],
          ['Rasi', p.horoscope.rasi],
          ['Dosham', p.horoscope.dosham],
          ['Birth time', p.horoscope.birthTime],
          ['Birth place', p.horoscope.birthPlace],
        ]);
      }
      if (p.assets) {
        sectionTitle(doc, 'Assets');
        keyValues(doc, [['Total assets', labelOf(ASSET_RANGES, p.assets)]]);
      }
      footnote(doc, `Generated for ${generatedFor}. Shared details follow the member's privacy settings. Contact details are not included in this document.`);
    },
    { title: `Biodata ${p.profileCode}` },
  );
}
