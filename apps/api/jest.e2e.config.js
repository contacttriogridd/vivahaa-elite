/**
 * Integration tests: boot the Nest app against TEST_DATABASE_URL (migrated, emptied and seeded by test/global-setup.ts).
 * Run with --runInBand so suites share one database safely.
 */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: 'test/.*\\.e2e-spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
  globalSetup: '<rootDir>/test/global-setup.ts',
  testTimeout: 60000,
};
