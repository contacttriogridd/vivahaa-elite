import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RELIGIONS, KONGU_KULAMS, SERVICE_CATEGORIES, usesKonguKulam, passwordSchema, indianMobileSchema,
  ageFromDob, partnerPreferenceSchema, basicSectionSchema, distanceKm, SERVICE_CITIES,
} from '../index';

test('taxonomy matches the reference audit', () => {
  assert.equal(RELIGIONS.length, 9);
  assert.equal(RELIGIONS.reduce((n, r) => n + r.castes.length, 0), 24);
  assert.equal(KONGU_KULAMS.length, 152);
  assert.equal(usesKonguKulam('hindu', 'kongu-vellalar-gounder'), true);
  assert.equal(usesKonguKulam('hindu', 'nadar'), false);
});

test('service categories keep the reference list and order', () => {
  assert.deepEqual(
    SERVICE_CATEGORIES.map((c) => c.name),
    ['Invitation', 'Venue', 'Catering', 'Photography', 'Decor', 'Makeup', 'Honeymoon', 'Iyer/Purohit',
      'Nadhaswaram-Vaathiyam', 'Hotel', 'Travel', 'Wedding Planner', 'DJ', 'Car Rental', 'Florist'],
  );
});

test('password policy requires upper, lower, digit and symbol', () => {
  assert.equal(passwordSchema.safeParse('weakpass').success, false);
  assert.equal(passwordSchema.safeParse('Weakpass1').success, false);
  assert.equal(passwordSchema.safeParse('Str0ng!Pass').success, true);
});

test('mobile numbers normalise to +91', () => {
  assert.equal(indianMobileSchema.parse('98765 43210'), '+919876543210');
  assert.equal(indianMobileSchema.safeParse('12345').success, false);
});

test('age is computed from date of birth', () => {
  assert.equal(ageFromDob(new Date('2000-06-15'), new Date('2026-06-14')), 25);
  assert.equal(ageFromDob(new Date('2000-06-15'), new Date('2026-06-15')), 26);
});

test('partner age range must be ordered', () => {
  assert.equal(partnerPreferenceSchema.safeParse({ ageMin: 30, ageMax: 25 }).success, false);
  assert.equal(partnerPreferenceSchema.safeParse({ ageMin: 25, ageMax: 30 }).success, true);
});

test('widowed members must confirm the declaration', () => {
  const base = {
    fullName: 'Test Member', gender: 'FEMALE', dateOfBirth: '1995-01-01', profileCreatedBy: 'SELF',
    heightCm: 160, motherTongue: 'Tamil', state: 'Tamil Nadu', city: 'Erode', hasChildren: false,
  };
  assert.equal(basicSectionSchema.safeParse({ ...base, maritalStatus: 'WIDOWED' }).success, false);
  assert.equal(basicSectionSchema.safeParse({ ...base, maritalStatus: 'WIDOWED', widowDeclarationConfirmed: true }).success, true);
  assert.equal(basicSectionSchema.safeParse({ ...base, dateOfBirth: '2015-01-01', maritalStatus: 'NEVER_MARRIED' }).success, false);
});

test('distance between Coimbatore and Erode is about 90 km', () => {
  const d = distanceKm(SERVICE_CITIES.Coimbatore, SERVICE_CITIES.Erode);
  assert.ok(d > 80 && d < 100, `got ${d}`);
});
