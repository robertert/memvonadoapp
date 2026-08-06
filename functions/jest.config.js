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
      statements: 37,
      branches: 36,
      functions: 31,
      lines: 36,
    },
  },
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
      testMatch: [
        "**/__tests__/integration/**/*.test.ts",
        "**/__tests__/*.test.ts",
      ],
      transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.test.json" }] },
      setupFilesAfterEnv: ["<rootDir>/__tests__/setup.ts"],
    },
  ],
};
