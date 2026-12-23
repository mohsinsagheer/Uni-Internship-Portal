import { connectAuthEmulator } from 'firebase/auth';
import { initializeApp } from "firebase/app";
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  deleteUser,
} from "firebase/auth";
// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyA5Np7wPeAuw-a5DdBJ7QJClwSWmCDW3Tc",
  authDomain: "internsip-docs-portal.firebaseapp.com",
  projectId: "internsip-docs-portal",
  storageBucket: "internsip-docs-portal.firebasestorage.app",
  messagingSenderId: "598128029257",
  appId: "1:598128029257:web:becebe1cd9f9796f739998",
  measurementId: "G-7KY7BJEFMP"
};

// Initialize Firebase
const local = import.meta.env.DEV && import.meta.env.MODE !== 'live' &&
  (import.meta.env.MODE === 'test' || import.meta.env.VITE_EMULATORS !== 'false');
export const testStaffSignup = local;
const config = import.meta.env.VITE_FIREBASE_CONFIG ? JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG) : firebaseConfig;
// Use a separate client identity so a cached real login never enters the demo.
const app = local
  ? initializeApp({ apiKey: 'demo-portal', projectId: 'demo-portal', storageBucket: 'demo-portal.appspot.com' }, 'demo-portal')
  : initializeApp(config);

// Initialize Firebase Auth & Firestore
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});
if (local) connectAuthEmulator(auth, 'http://127.0.0.1:9099');

// Defer Firestore, Storage and Functions until a session needs them.
const loadData = () => import('./firebaseData');

// Authentication & Verification helper functions
export const firebaseSignup = async (email, password, displayName, profile) => {
  const staff = profile.role !== 'student';
  if (staff && !testStaffSignup) throw new Error('Staff registration requires test mode.');
  const { createProfile, portalAction } = await loadData();
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const { user } = credential;
  try {
    try {
      await updateProfile(user, { displayName });
      if (staff) {
        await portalAction('registerTestStaff', user.uid, {
          name: profile.name, regNo: profile.regNo, role: profile.role, campusId: profile.campusId,
        });
        return credential;
      }
      await createProfile(user.uid, profile);
    } catch (error) {
      // Only roll back an account created by this call and definitively rejected.
      if (staff || error.code === 'permission-denied') await deleteUser(user);
      throw error;
    }
    await sendEmailVerification(user);
    return credential;
  } finally {
    await signOut(auth);
  }
};

export const firebaseResendVerification = async (email, password = null) => {
  try {
    let targetUser = auth.currentUser;
    let shouldSignOut = false;
    if ((!targetUser || targetUser.email?.toLowerCase() !== email.toLowerCase()) && password) {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      targetUser = cred.user;
      shouldSignOut = true;
    }
    if (!targetUser) {
      return {
        success: false,
        error: "Unable to find active user session. Please enter your credentials to resend the verification link."
      };
    }
    await sendEmailVerification(targetUser);
    if (shouldSignOut) {
      await signOut(auth).catch(() => { });
    }
    return { success: true };
  } catch (err) {
    await signOut(auth).catch(() => { });
    return { success: false, error: formatFirebaseError(err) };
  }
};

export const firebaseLogin = async (email, password) => {
  return await signInWithEmailAndPassword(auth, email, password);
};

export const firebaseLogout = async () => {
  return await signOut(auth);
};

export const firebaseResetPassword = async (email) => {
  await sendPasswordResetEmail(auth, email);
  return { emulated: local };
};

export const formatFirebaseError = (error) => {
  if (!error) return 'An error occurred during authentication.';
  const code = error.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this personal email already exists in Firebase Auth.';
    case 'auth/invalid-email':
      return 'Invalid email address format.';
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
      return 'Invalid personal email or password. Please verify your credentials.';
    case 'auth/wrong-password':
      return 'Incorrect password. Please try again.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters for Firebase Auth.';
    case 'auth/user-disabled':
      return 'This user account has been disabled.';
    case 'auth/too-many-requests':
      return 'Access to this account has been temporarily disabled due to many failed login attempts.';
    default:
      return error.message || 'Firebase authentication failed.';
  }
};

export default app;

export const portalAction = async (...args) => (await loadData()).portalAction(...args);
export const uploadAsset = async (...args) => (await loadData()).uploadAsset(...args);
export const saveProfile = async (...args) => (await loadData()).saveProfile(...args);
export const getUserRoleFromFirestore = async (...args) => (await loadData()).getUserRoleFromFirestore(...args);
export const saveTemplateToFirestore = async (...args) => (await loadData()).saveTemplateToFirestore(...args);
export const deleteTemplateFromFirestore = async (...args) => (await loadData()).deleteTemplateFromFirestore(...args);

// An effect may unmount or the user may log out while the chunk loads.
function lazySubscription(subscribe) {
  return (...args) => {
    const onError = args[args.length - 1];
    let cancelled = false;
    let unsubscribe;
    loadData().then(data => {
      if (!cancelled) unsubscribe = subscribe(data, ...args);
    }).catch(error => {
      if (!cancelled) onError(error);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  };
}

export const subscribeProfile = lazySubscription((data, ...args) => data.subscribeProfile(...args));
export const subscribeRoster = lazySubscription((data, ...args) => data.subscribeRoster(...args));
export const subscribeTemplates = lazySubscription((data, ...args) => data.subscribeTemplates(...args));
