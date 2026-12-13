import {initializeApp, getApps, type FirebaseApp} from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

export const firebaseConfig = {
  apiKey: 'AIzaSyC7NFc2ffieZqbSmDtRsfbrAKjHatR4x9w',
  authDomain: 'mivtsaim-paris13.firebaseapp.com',
  databaseURL: 'https://mivtsaim-paris13-default-rtdb.firebaseio.com',
  projectId: 'mivtsaim-paris13',
  storageBucket: 'mivtsaim-paris13.firebasestorage.app',
  messagingSenderId: '1051680251280',
  appId: '1:1051680251280:web:f97c72850f7974c16c6715',
  measurementId: 'G-126VTYTHNE',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let firebaseApp: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;

if (isFirebaseConfigured) {
  try {
    firebaseApp =
      getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    try {
      firestoreDb = initializeFirestore(firebaseApp, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      firestoreDb = getFirestore(firebaseApp);
    }
  } catch (error) {
    console.warn('Initialisation Firebase impossible, bascule mode local:', error);
    firestoreDb = null;
  }
}

export {firebaseApp, firestoreDb};
