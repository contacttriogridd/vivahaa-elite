import { containsContactDetails, lifestyleSectionSchema } from '@vivahaa/shared';

describe('contact details in public profile text', () => {
  it.each([
    'Call me on 98765 43210 anytime',
    'WhatsApp +91-98765-43210',
    'Landline (044) 2345 6789',
    'Mail me at arun.k@gmail.com',
    'arun (at) gmail (dot) com',
    'See www.example.com for my photos',
    'https://instagram.com/someone',
  ])('flags %p', (text) => expect(containsContactDetails(text)).toBe(true));

  it.each([
    'Calm, family oriented, enjoys music.',
    'Born in 1994, graduated in 2016, height 175 cm.',
    'Earning 10-20 lakh per annum.',
    'Please contact me through the app.',
    'நான் ஒரு மென்பொருள் பொறியாளர்.',
  ])('allows %p', (text) => expect(containsContactDetails(text)).toBe(false));

  it('is enforced by the lifestyle section schema', () => {
    expect(lifestyleSectionSchema.safeParse({ foodPreference: 'VEGETARIAN', aboutMe: 'Ring 9876543210' }).success).toBe(false);
    expect(lifestyleSectionSchema.safeParse({ foodPreference: 'VEGETARIAN', aboutMe: 'Loves Carnatic music' }).success).toBe(true);
  });
});
