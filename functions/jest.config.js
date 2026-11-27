/**
 * Konfiguracja testów backendu.
 *
 * Cztery projekty, rozdzielone po tym, czego wymagają do uruchomienia:
 *   unit        - bez emulatora, bez sieci; gate, który musi być szybki
 *   integration - dispatchery + serwisy przeciwko emulatorowi Firestore
 *   e2e         - pełne przebiegi sesji nauki
 *   rules       - firestore.rules oczami klienta, bez admin SDK (który omija
 *                 reguły); patrz __tests__/rules/setup.ts
 */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  moduleFileExtensions: ["ts", "tsx", "js", "jsx", "json"],
  transform: {
    "^.+\\.ts$": "ts-jest",
  },
  collectCoverageFrom: ["src/**/*.ts", "!src/**/*.d.ts", "!src/index.ts"],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "lcov", "html"],
  // Ratchet, not a target. Calibrated to the unit-only run (`test:coverage`),
  // which is what CI gates on. Raise these as coverage grows; never lower them
  // to make a red build green.
  coverageThreshold: {
    global: {
      statements: 44,
      branches: 39,
      functions: 39,
      lines: 44,
    },
  },
  // Root-level and inherited by every project below (verified: Jest rejects
  // `testTimeout` inside `projects` as an unknown option, and a root value does
  // reach them). Sized for the emulator-backed projects.
  testTimeout: 60000,
  verbose: true,
  projects: [
    {
      displayName: "unit",
      preset: "ts-jest",
      testEnvironment: "node",
      testMatch: ["**/__tests__/unit/**/*.test.ts"],
      transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }] },
    },
    {
      displayName: "integration",
      preset: "ts-jest",
      testEnvironment: "node",
      testMatch: ["**/__tests__/integration/**/*.test.ts"],
      transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }] },
      setupFilesAfterEnv: ["<rootDir>/__tests__/setup.ts"],
    },
    {
      displayName: "e2e",
      preset: "ts-jest",
      testEnvironment: "node",
      testMatch: ["**/__tests__/e2e/**/*.test.ts"],
      transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }] },
      setupFilesAfterEnv: ["<rootDir>/__tests__/setup.ts"],
    },
    {
      displayName: "rules",
      preset: "ts-jest",
      testEnvironment: "node",
      testMatch: ["**/__tests__/rules/**/*.test.ts"],
      transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }] },
    },
  ],
};
