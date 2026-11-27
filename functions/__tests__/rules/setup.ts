/**
 * Setup dla testów reguł Firestore.
 *
 * Świadomie **nie** współdzieli `__tests__/setup.ts`: tamten inicjalizuje
 * Firebase Admin, a admin SDK omija reguły bezpieczeństwa. Test reguł, który
 * omija reguły, przechodzi zawsze i nie znaczy nic. Tutaj jedynym klientem
 * jest `@firebase/rules-unit-testing`, który mówi do emulatora jak zwykły
 * klient - z tokenem albo bez.
 */

const TEST_PROJECT_ID = "memvocado-rules-test";
const DEFAULT_EMULATOR_HOST = "127.0.0.1:8080";

process.env.GCLOUD_PROJECT = TEST_PROJECT_ID;
process.env.FIRESTORE_EMULATOR_HOST = (
  process.env.FIRESTORE_EMULATOR_HOST ?? DEFAULT_EMULATOR_HOST
).replace("localhost", "127.0.0.1");

export { TEST_PROJECT_ID };
