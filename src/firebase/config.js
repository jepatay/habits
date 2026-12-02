import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  getPersistentCacheIndexManager,
  enablePersistentCacheIndexAutoCreation,
  connectFirestoreEmulator,
} from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const useEmulator = import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Persistent local cache gives the "view last-synced data offline" behavior
// for free - reads from onSnapshot/getDoc resolve from IndexedDB when the
// network is unavailable. No offline writes are needed per spec, so this is
// the only offline plumbing required.
export const db = initializeFirestore(app, {
  localCache: useEmulator ? undefined : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

// Without local indexes, every range query against the offline cache scans
// every cached entry (years of them after a Loop import) before the first
// snapshot fires. Let the SDK build client-side indexes as queries need them.
const cacheIndexManager = useEmulator ? null : getPersistentCacheIndexManager(db);
if (cacheIndexManager) enablePersistentCacheIndexAutoCreation(cacheIndexManager);

export const functions = getFunctions(app);

if (useEmulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
