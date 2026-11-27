#!/usr/bin/env node
/**
 * Brama na drift między `types/` a zacommitowaną kopią w
 * `functions/memvocado-types/`.
 *
 * Kopia jest artefaktem builda, ale leży w repo, bo `functions/package.json`
 * zależy od niej przez `file:memvocado-types`. Dotąd nic nie weryfikowało, że
 * odpowiada źródłu: `prebuild` ją regenerował, ale testy jednostkowe nie, więc
 * backend mógł być testowany i zbudowany przeciwko schematom starszym niż te,
 * których używa aplikacja - a rozjazd schematu żądania to runtime'owy
 * `invalid-argument` widoczny dopiero na produkcji.
 *
 * Skrypt regeneruje kopię i pyta gita, czy coś się zmieniło. Zmieniło się
 * znaczy: ktoś edytował `types/` i nie zacommitował odświeżonej kopii.
 */

import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const functionsDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(functionsDir, "..");
const VENDORED = "functions/memvocado-types";

/**
 * Run a command, inheriting stdio, and return its exit status.
 * @param {string} command - executable to run
 * @param {string[]} args - arguments
 * @param {string} cwd - working directory
 * @return {number} exit status
 */
function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  return result.status ?? 1;
}

/**
 * Capture a command's stdout.
 * @param {string} command - executable to run
 * @param {string[]} args - arguments
 * @return {{status: number, stdout: string}} status and captured stdout
 */
function capture(command, args) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? "" };
}

const syncStatus = run("npm", ["run", "sync:types"], functionsDir);
if (syncStatus !== 0) {
  console.error("[check-types-sync] sync:types failed.");
  process.exit(syncStatus);
}

// `git status --porcelain` rather than `git diff`: a brand-new schema module
// lands as an untracked file, which `git diff` does not report at all - the
// one case where forgetting to commit is easiest and hurts most.
const status = capture("git", ["status", "--porcelain", "--", VENDORED]);
const changes = status.stdout.trimEnd();

if (status.status === 0 && changes === "") {
  console.log(`[check-types-sync] ${VENDORED} is in sync with types/.`);
  process.exit(0);
}

console.error(
  [
    "",
    `[check-types-sync] ${VENDORED} is stale.`,
    "",
    changes,
    "",
    "types/ changed but the vendored copy in functions/ was not committed.",
    "The backend would compile and test against older schemas than the app",
    "sends. Fix: commit the regenerated files this script just produced.",
    "",
  ].join("\n")
);
process.exit(1);
