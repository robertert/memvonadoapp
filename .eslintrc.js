/**
 * Lint frontendu.
 *
 * Do przeglądu lintowany był tylko katalog `functions/`, a aplikacja - 28 tys.
 * linii - nie miała żadnej konfiguracji. Dlatego przeszły niezauważone:
 * niezaczekane obietnice (`sendPasswordResetEmail` bez `await`, przez co
 * użytkownik widział sukces przy porażce), zmienna `wrongAttempts` przypisana
 * i nigdy nieużyta razem z dwiema pustymi gałęziami `if`, oraz efekt
 * `useCallback` czytający stary stan z domknięcia.
 *
 * Zestaw reguł jest celowo wąski: dobrany pod te klasy błędów, a nie
 * przepisany z `recommended`. Włączanie wszystkiego naraz w istniejącym
 * projekcie daje tysiąc ostrzeżeń, które nikt nie czyta, i nic nie łapie.
 *
 * Reguły z istniejącym długiem są ustawione na `warn`, a `npm run lint` jedzie
 * z `--max-warnings 275` - tyle ich zostało po ostatnim sprzątaniu.
 * To zapadka, nie cel: liczba może spadać i nigdy nie rosnąć, więc nowy kod
 * nie dokłada do długu, a stary da się sprzątać stopniowo. Ten sam wzorzec, co
 * progi pokrycia w `functions/jest.config.js`. Po sprzątnięciu partii warto
 * obniżyć liczbę w `package.json`; nigdy jej nie podnosić, żeby zazielenić build.
 *
 * Pierwsze uruchomienie tej konfiguracji znalazło realny błąd, którego nie
 * widział ani typecheck, ani testy: `app/(auth)/login.tsx` sprawdzał
 * `if (!AppleAuthentication.isAvailableAsync())` bez `await`, czyli negował
 * obiekt Promise. Guard nigdy nie zadziałał.
 */

module.exports = {
  root: true,
  parser: "@typescript-eslint/parser",
  parserOptions: {
    // Type-aware linting: no-floating-promises cannot work without it.
    project: "./tsconfig.json",
    tsconfigRootDir: __dirname,
    ecmaFeatures: { jsx: true },
  },
  plugins: ["@typescript-eslint", "react-hooks"],
  env: { es2022: true, node: true },
  rules: {
    // A dropped rejection is invisible: the UI moves on as if the call had
    // succeeded (see resetPassword, which reported success on a failed send).
    // Warning, not error, only because of the pre-existing backlog: the lint
    // script carries a --max-warnings ratchet, so the count can fall and never
    // rise. `void expr` is the explicit opt-out where firing and forgetting is
    // genuinely intended.
    "@typescript-eslint/no-floating-promises": "warn",
    "@typescript-eslint/no-misused-promises": [
      "error",
      { checksVoidReturn: false },
    ],

    // Stale closures inside hooks were the root cause of the All in One
    // session silently reverting an answer.
    "react-hooks/exhaustive-deps": "warn",

    // react-hooks/rules-of-hooks is deliberately NOT enabled. Expo Router
    // screens are default-exported functions named after their route file
    // (`resetPassword`, `deckSettings`, ...), and the rule requires component
    // names to start with an uppercase letter - so it reports all 213 hook
    // calls in the app as violations. Renaming every screen is a separate
    // refactor with its own risk; enabling the rule now would only teach
    // everyone to ignore the linter.

    // Caught the dead `let wrongAttempts` that made undo lie about statistics.
    // Also a ratchet (see above): the barrel files in types/ re-export through
    // separate statements, which this rule cannot see through.
    "@typescript-eslint/no-unused-vars": [
      "warn",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
      },
    ],

    // Two empty if/else branches holding only a comment is how the undo bug
    // hid in plain sight.
    "no-empty": ["error", { allowEmptyCatch: false }],
  },
  ignorePatterns: [
    "node_modules/",
    "functions/",
    "types/dist/",
    "coverage/",
    "android/",
    "ios/",
    "web-fallback/",
    ".expo/",
    ".tamagui/",
    "**/*.js",
    "**/*.jsx",
  ],
};
