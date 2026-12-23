import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'firebase/functions';
import { connectFirestoreEmulator } from 'firebase/firestore';
import { connectStorageEmulator } from 'firebase/storage';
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

import app, { auth, testStaffSignup as local } from './firebase';

export const db = getFirestore(app);
const storage = getStorage(app);

const functions = getFunctions(app);
if (local) {
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

export function createProfile(uid, profile) {
  return setDoc(doc(db, 'users', uid), { ...profile, uid });
}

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

if (!local && typeof window !== 'undefined') {
  import('firebase/analytics').then(async ({ getAnalytics, isSupported }) => {
    if (await isSupported()) getAnalytics(app);
  }).catch(() => {});
}
