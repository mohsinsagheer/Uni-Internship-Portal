import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'firebase/functions';
import { connectAuthEmulator } from 'firebase/auth';
import { connectFirestoreEmulator } from 'firebase/firestore';
import { connectStorageEmulator } from 'firebase/storage';
// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics, isSupported } from "firebase/analytics";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  deleteUser,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  setDoc,
  getDocFromServer,
  deleteDoc,
  collection,
  query,
  where,
  updateDoc,
  onSnapshot,
} from "firebase/firestore";
import {
  getStorage,
  ref,
  uploadString,
  getDownloadURL,
  deleteObject,
} from "firebase/storage";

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
export const auth = getAuth(app);
export const db = getFirestore(app);
const storage = getStorage(app);

const functions = getFunctions(app);
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

// Initialize Analytics (supported in browser environment)
export let analytics;
if (!local && typeof window !== "undefined") {
  isSupported().then((supported) => {
    if (supported) {
      analytics = getAnalytics(app);
    }
  }).catch(() => { });
}

// Authentication & Verification helper functions
export const firebaseSignup = async (email, password, displayName, profile) => {
  const staff = profile.role !== 'student';
  if (staff && !testStaffSignup) throw new Error('Staff registration requires test mode.');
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
      await setDoc(doc(db, 'users', user.uid), { ...profile, uid: user.uid });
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

const invoke = httpsCallable(functions, 'portalAction');

export async function uploadAsset(kind, data) {
  const key = crypto.randomUUID();
  const file = ref(storage, `assets/${auth.currentUser.uid}/${kind}/${key}`);
  await uploadString(file, data, 'data_url');
  return kind === 'avatar' ? getDownloadURL(file) : key;
}

export async function portalAction(action, studentUid, fields = {}) {
  const result = await invoke({ action, studentUid, ...fields });
  return result.data;
}

export async function saveProfile(uid, fields) {
  await updateDoc(doc(db, 'users', uid), { ...fields, updatedAt: new Date().toISOString() });
}

export async function getUserRoleFromFirestore(uid) {
  return (await getDocFromServer(doc(db, 'users', uid))).data();
}

export function subscribeRoster(user, role, onData, onError) {
  if (user.role === 'supervisor' && role === 'supervisor') {
    onData([user]);
    return () => {};
  }
  const filters = [where('campusId', '==', user.campusId), where('role', '==', role)];
  if (user.role === 'supervisor') filters.push(where('assignedSupervisorUid', '==', user.firebaseUid));
  return onSnapshot(query(collection(db, 'users'), ...filters), snapshot => {
    onData(snapshot.docs.map(d => ({ ...d.data(), firebaseUid: d.id })));
  }, onError);
}

export function subscribeProfile(uid, onData, onError) {
  return onSnapshot(doc(db, 'users', uid), snapshot => onData(snapshot.data()), onError);
}

export function subscribeTemplates(campusId, onData, onError) {
  return onSnapshot(query(collection(db, 'templates'), where('campusId', '==', campusId)),
    snapshot => onData(snapshot.docs.map(d => ({ ...d.data(), id: d.id }))), onError);
}

export async function saveTemplateToFirestore(template) {
  const file = ref(storage, `campuses/${template.campusId}/templates/${template.id}/file`);
  await uploadString(file, template.fileDataUrl, 'data_url');
  const fileDataUrl = await getDownloadURL(file);
  await setDoc(doc(db, 'templates', template.id), { ...template, fileDataUrl });
}

export async function deleteTemplateFromFirestore(template) {
  await deleteDoc(doc(db, 'templates', template.id));
  if (template.fileDataUrl) {
    try {
      await deleteObject(ref(storage, `campuses/${template.campusId}/templates/${template.id}/file`));
    } catch (error) {
      if (error.code !== 'storage/object-not-found') throw new Error('Template removed. File cleanup needs administrator attention.');
    }
  }
}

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
