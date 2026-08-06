module.exports = {
  root: true,
  env: {
    es6: true,
    node: true,
  },
  extends: [
    "eslint:recommended",
    "plugin:import/errors",
    "plugin:import/warnings",
    "plugin:import/typescript",
    "google",
    "plugin:@typescript-eslint/recommended",
  ],
  parser: "@typescript-eslint/parser",
  parserOptions: {
    sourceType: "module",
    // Nie ustawiamy project tutaj - tylko w overrides dla .ts
  },
  ignorePatterns: [
    "/lib/**/*", // Ignore built files.
    "/generated/**/*", // Ignore generated files.
    "/memvocado-types/**/*", // Ignore synced types package.
    "jest.config.js",
    "/migration_scripts/*"
  ],
  plugins: ["@typescript-eslint", "import"],
  rules: {
    // Wyłączamy reguły formatowania, żeby nie kolidowały z Prettier
    "import/no-unresolved": 0,
    // Wyłączamy reguły formatowania, które kolidują z Prettier
    quotes: "off",
    indent: "off",
    "object-curly-spacing": "off",
    "array-bracket-spacing": "off",
    "operator-linebreak": "off",
    "max-len": "off",
    "comma-dangle": "off",
    semi: "off",
    "quote-props": "off", // Wyłączamy sprawdzanie spójności cudzysłowów w nazwach właściwości
    "import/no-commonjs": "off", // Wyłączamy ostrzeżenie o CommonJS dla pliku konfiguracyjnego
    "valid-jsdoc": "off", // Reguła przestarzała; nie wymagamy @param/@return w JSDoc
  },
  overrides: [
    {
      files: ["*.ts"],
      parserOptions: {
        project: ["tsconfig.json"],
      },
    },
    {
      // Tests live outside tsconfig.json's include, and intentionally use
      // loose casts to build partial fixtures. Keep the checks that catch real
      // mistakes (unused vars, undefined globals), drop the docs/style ones.
      files: ["__tests__/**/*.ts"],
      env: { jest: true, node: true },
      parserOptions: {
        project: ["tsconfig.test.json"],
      },
      rules: {
        "require-jsdoc": "off",
        "@typescript-eslint/no-explicit-any": "off",
        "@typescript-eslint/no-non-null-assertion": "off",
        camelcase: "off",
        // The in-memory fakes implement real repository interfaces, so empty
        // method bodies and unused `_`-prefixed params are the point.
        "@typescript-eslint/no-empty-function": "off",
        "@typescript-eslint/ban-types": "off",
        "@typescript-eslint/no-unused-vars": [
          "warn",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
      },
    },
    {
      files: ["*.js", ".eslintrc.js", "jest.config.js"],
      parser: "espree", // Domyślny parser ESLint dla JS (bez TypeScript)
      parserOptions: {
        ecmaVersion: 2020,
        sourceType: "module",
      },
    },
  ],
};
