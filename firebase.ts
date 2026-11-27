import { initializeApp, FirebaseApp } from "firebase/app";
import { getAnalytics, Analytics } from "firebase/analytics";
import { getAuth, initializeAuth, Auth } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import {
  getStorage,
  FirebaseStorage,
  connectStorageEmulator,
} from "firebase/storage";
import {
  getFirestore,
  Firestore,
  connectFirestoreEmulator,
} from "firebase/firestore";
import Constants from "expo-constants";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";

const firebaseConfig = {
  apiKey: Constants.expoConfig?.extra?.FIREBASE_API_KEY,
  authDomain: Constants.expoConfig?.extra?.FIREBASE_AUTH_DOMAIN,
  projectId: Constants.expoConfig?.extra?.FIREBASE_PROJECT_ID,
  storageBucket: Constants.expoConfig?.extra?.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: Constants.expoConfig?.extra?.FIREBASE_MESSAGING_SENDER_ID,
  appId: Constants.expoConfig?.extra?.FIREBASE_APP_ID,
  measurementId: Constants.expoConfig?.extra?.FIREBASE_MEASUREMENT_ID,
};

let getReactNativePersistenceFn: ((storage: any) => any) | null = null;
try {
  // Try to get RN persistence from main auth export (some versions expose it here)
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const authMod = require("firebase/auth");
  if (authMod && authMod.getReactNativePersistence) {
    getReactNativePersistenceFn = authMod.getReactNativePersistence as (
      storage: any
    ) => any;
  }
} catch (error) {
  // Not fatal: getAuth() below is the fallback. Logged so that losing session
  // persistence does not look like a mystery when it happens.
  console.warn("firebase/auth does not expose getReactNativePersistence", error);
}

// Initialize Firebase
const app: FirebaseApp = initializeApp(firebaseConfig);
const analytics: Analytics | undefined =
  Platform.OS === "web" ? getAnalytics(app) : undefined;

// Initialize Auth with proper error handling
let auth: Auth;
try {
  if (getReactNativePersistenceFn) {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistenceFn(AsyncStorage),
    });
  } else {
    // Fallback to getAuth if persistence function is not available
    auth = getAuth(app);
  }
} catch (error) {
  console.error("Error initializing auth:", error);
  // Final fallback
  auth = getAuth(app);
}

export { auth };
export const storage: FirebaseStorage = getStorage(app);
export const db: Firestore = getFirestore(app);
export { app };

/**
 * Opt-in connection to the local Firebase emulators.
 *
 * The switch used to be a hardcoded `const isDev = false`, which made
 * `connectEmulatorsIfNeeded()` - correctly called from app/_layout.tsx - a
 * no-op. There was no way to run the app against the emulators at all, so
 * every manual test wrote to the production backend.
 *
 * Enable it per run, never in a build:
 *   firebase emulators:start --only firestore,functions
 *   EXPO_PUBLIC_USE_EMULATORS=1 npm run ios:sim
 *
 * `EXPO_PUBLIC_EMULATOR_HOST` overrides the host for a physical device on the
 * same network (the loopback defaults only work in a simulator).
 */
const useEmulators =
  String(Constants.expoConfig?.extra?.EXPO_PUBLIC_USE_EMULATORS ?? "") === "1";

const FIRESTORE_EMULATOR_PORT = 8080;
const FUNCTIONS_EMULATOR_PORT = 5001;

let emulatorsConnected = false;

const connectToEmulators = (): void => {
  if (!useEmulators || emulatorsConnected) return;

  const host =
    (Constants.expoConfig?.extra?.EXPO_PUBLIC_EMULATOR_HOST as
      | string
      | undefined) ?? (Platform.OS === "android" ? "10.0.2.2" : "127.0.0.1");

  // Mark as connected before the calls: connectFirestoreEmulator throws if the
  // instance has already been used, and retrying would throw every time.
  emulatorsConnected = true;

  try {
    connectFirestoreEmulator(db, host, FIRESTORE_EMULATOR_PORT);
    connectFunctionsEmulator(
      getFunctions(app, "europe-west1"),
      host,
      FUNCTIONS_EMULATOR_PORT
    );
    connectStorageEmulator(storage, host, 9199);
    console.log(`Firebase emulators connected at ${host}`);
  } catch (error) {
    // A wrong host or an already-initialised instance must not take the app
    // down - but it must be loud, because the app is now silently talking to
    // production while the developer believes otherwise.
    console.error(
      "Failed to connect Firebase emulators; falling back to production",
      error
    );
  }
};

export const connectEmulatorsIfNeeded = connectToEmulators;
