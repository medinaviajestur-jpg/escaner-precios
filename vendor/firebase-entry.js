// Se empaqueta en vendor/firebase.js (ver README).
export { initializeApp, deleteApp } from 'firebase/app';
export { initializeAuth, indexedDBLocalPersistence, inMemoryPersistence, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from 'firebase/auth';
export { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, CACHE_SIZE_UNLIMITED, connectFirestoreEmulator, collection, doc,
  query, where, onSnapshot, getDocsFromCache, getDocFromCache, setDoc, updateDoc, writeBatch, serverTimestamp, increment, arrayUnion, Timestamp,
  waitForPendingWrites, terminate, clearIndexedDbPersistence } from 'firebase/firestore';
