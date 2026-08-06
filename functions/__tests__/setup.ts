/**
 * Setup file for Cloud Functions tests
 * Configures firebase-functions-test and Firebase Admin
 */

import functionsTest from "firebase-functions-test";
import * as admin from "firebase-admin";
import * as net from "net";

const TEST_PROJECT_ID = "memvocado-test";
const DEFAULT_EMULATOR_HOST = "127.0.0.1:8080";

// CRITICAL: Set environment variables for emulator BEFORE initializing Firebase Admin
process.env.GCLOUD_PROJECT = TEST_PROJECT_ID;
// Use IPv4 instead of IPv6 for emulator connection
if (process.env.FIRESTORE_EMULATOR_HOST) {
  // Replace localhost with 127.0.0.1 to force IPv4
  process.env.FIRESTORE_EMULATOR_HOST =
    process.env.FIRESTORE_EMULATOR_HOST.replace("localhost", "127.0.0.1");
} else {
  process.env.FIRESTORE_EMULATOR_HOST = DEFAULT_EMULATOR_HOST;
}

// These tests create and delete documents indiscriminately. Refuse to run
// unless we are demonstrably pointed at an emulator on a test project.
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error(
    "FIRESTORE_EMULATOR_HOST is not set - refusing to run integration tests " +
      "against a real Firestore."
  );
}
if (!TEST_PROJECT_ID.endsWith("-test")) {
  throw new Error(
    `Refusing to run integration tests against project "${TEST_PROJECT_ID}": ` +
      "the project id must end with \"-test\"."
  );
}

// Initialize Firebase Admin for testing
// Must be done AFTER setting FIRESTORE_EMULATOR_HOST
if (!admin.apps.length) {
  admin.initializeApp({
    projectId: TEST_PROJECT_ID,
  });
}

// Initialize firebase-functions-test
// This must be called AFTER admin is initialized to avoid conflicts
const testEnv = functionsTest({
  projectId: TEST_PROJECT_ID,
});

/**
 * Fail fast with an actionable message when the emulator is not running.
 * Without this every test times out on an opaque gRPC deadline instead.
 * @return {Promise<void>} resolves when the emulator accepts a connection
 */
async function assertEmulatorReachable(): Promise<void> {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST as string).split(
    ":"
  );

  await new Promise<void>((resolve, reject) => {
    const socket = net
      .createConnection({ host, port: Number(port) })
      .setTimeout(2000)
      .once("connect", () => {
        socket.end();
        resolve();
      })
      .once("timeout", () => {
        socket.destroy();
        reject(new Error("timed out"));
      })
      .once("error", reject);
  }).catch(() => {
    throw new Error(
      `Firestore emulator is not reachable at ${process.env.FIRESTORE_EMULATOR_HOST}. ` +
        "Run integration tests with `npm run test:integration`, which starts " +
        "the emulator via `firebase emulators:exec`."
    );
  });
}

beforeAll(assertEmulatorReachable);

// Export test environment and admin
export { testEnv, admin };

// Cleanup function
export const cleanup = () => {
  testEnv.cleanup();
};
