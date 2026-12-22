import { campusStudentsOnly } from '../utils/roster';
import React, { useContext, useState, useEffect, useMemo, useRef } from 'react';
import { CAMPUSES, NOTICES } from '../data/initialData';
import { optimizeImage } from '../utils/image';
import { signatures, statusFor } from '../../functions/workflow';
import {
  auth, testStaffSignup, firebaseSignup, firebaseLogin, firebaseLogout, firebaseResetPassword, firebaseResendVerification,
  formatFirebaseError, saveProfile, getUserRoleFromFirestore, subscribeRoster, subscribeTemplates,
  subscribeProfile, saveTemplateToFirestore, deleteTemplateFromFirestore, portalAction, uploadAsset,
} from '../firebase';

import { PortalContext } from './portal';

export const isOfficialUniversityEmail = (email) => {
  if (!email || typeof email !== 'string') return false;
  const lower = email.trim().toLowerCase();
  return (
    lower.endsWith('@comsats.edu.pk')
    || lower.endsWith('@isbstudent.comsats.edu.pk')
    || lower.endsWith('@isbstudents.comsats.edu.pk')
    || lower.endsWith('@isbfaculty.comsats.edu.pk')
  );
};

export const buildEmployeeOfficialEmail = (name, fallbackId = '') => {
  const stripped = (name || '')
    .trim()
    .replace(/^(?:(?:prof|dr|mr|mrs|ms|miss|engr|sir|madam)\.?\s+)+/i, '')
    .trim();
  const parts = stripped
    .split(/\s+/)
    .map((part) => part.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}.${parts[1]}@comsats.edu.pk`;
  }
  if (parts.length === 1) {
    return `${parts[0]}@comsats.edu.pk`;
  }
  const cleanFallback = (fallbackId || 'employee').toLowerCase().replace(/[^a-z0-9]/g, '') || 'employee';
  return `${cleanFallback}@comsats.edu.pk`;
};

export const isValidOfficialEmailForRole = (email, role) => {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  const lower = trimmed.toLowerCase();
  if (role === 'student') {
    return /^[^@\s]+@isbstudent\.comsats\.edu\.pk$/i.test(trimmed);
  }
  return (
    lower.endsWith('@comsats.edu.pk')
    && !lower.endsWith('@isbstudent.comsats.edu.pk')
    && !lower.endsWith('@isbstudents.comsats.edu.pk')
    && !lower.endsWith('@isbfaculty.comsats.edu.pk')
    && /^[^@\s]+@comsats\.edu\.pk$/i.test(trimmed)
  );
};

export const formatOfficialEmailForDisplay = (user) => {
  if (!user) return 'NULL';
  const rawEmail = (user.officialEmail || user.email || '').trim();
  const role = user.role || (user.id?.startsWith('std-') ? 'student' : 'employee');

  if (role === 'student') {
    if (isValidOfficialEmailForRole(rawEmail, 'student')) {
      return rawEmail;
    }
    const regNo = (user.regNo || (rawEmail.includes('@') ? rawEmail.split('@')[0] : '')).trim().toUpperCase();
    if (user.campusId && user.campusId !== 'isb') return rawEmail || 'NULL';
    return regNo ? `${regNo}@ISBSTUDENT.COMSATS.EDU.PK` : (rawEmail || 'NULL');
  }

  if (isValidOfficialEmailForRole(rawEmail, role)) {
    return rawEmail;
  }
  return buildEmployeeOfficialEmail(user.name, user.regNo);
};

const PROFILE_FIELDS = [
  'name',
  'phone',
  'program',
  'semester',
  'cgpa',
  'creditHoursCompleted',
  'internshipCompany',
  'internshipRole',
  'internshipMode',
  'internshipDuration',
  'department',
  'designation',
  'office',
  'email',
  'officialEmail',
  'personalEmail',
  'regNo',
  'employeeId',
  'campusId',
  'role',
  'profileCompleted',
];

const ACCOUNT_FIELDS = [
  ...PROFILE_FIELDS,
  'avatar',
  'signature',
  'documents',
  'notifications',
  'status',
  'assignedSupervisorId',
  'assignedSupervisorUid',
];

const getAccountFields = (data) => Object.fromEntries(
  ACCOUNT_FIELDS
    .filter((field) => data?.[field] !== undefined)
    .map((field) => [field, data[field]])
);

function account(data, user) {
  const role = data.role;
  return {
    ...getAccountFields(data), role, campusId: data.campusId, firebaseUid: user.uid,
    id: data.id || role.slice(0, 3) + '-' + user.uid, personalEmail: user.email,
    emailVerified: true, needsProfileCompletion: !data.profileCompleted,
    notifications: data.notifications || [], documents: data.documents || [],
  };
}

export const downloadTemplateFile = async (tpl) => {
  if (!tpl) return;
  const fileDataUrl = tpl.fileDataUrl;
  const link = document.createElement('a');
  if (fileDataUrl) {
    link.href = fileDataUrl;
    link.download = tpl.fileName || `${tpl.code || 'template'}_${tpl.title ? tpl.title.replace(/\s+/g, '_') : 'document'}`;
  } else {
    const metadata = `COMSATS UNIVERSITY ISLAMABAD\nOfficial Document Template\n\nTitle: ${tpl.title}\nCode: ${tpl.code}\nCategory: ${tpl.category}\nVersion: ${tpl.version || 'v1.0'}\nPublished By: ${tpl.uploadedBy || 'Internship Incharge'}\nDate: ${tpl.updatedDate || '2026'}`;
    const file = new Blob([metadata], { type: 'text/plain;charset=utf-8' });
    link.href = URL.createObjectURL(file);
    link.download = `${tpl.code || 'DOC'}_${tpl.title ? tpl.title.replace(/\s+/g, '_') : 'document'}.txt`;
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const PortalProvider = ({ children }) => {
  const [selectedCampus, setSelectedCampus] = useState(() => localStorage.getItem('cui_portal_campus') || 'isb');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [supervisors, setSupervisors] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [templatesReady, setTemplatesReady] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const inchargeUsers = currentUser?.role === 'incharge' ? [currentUser] : [];
  const hodUsers = currentUser?.role === 'hod' ? [currentUser] : [];
  const [inchargeRoster, setInchargeRoster] = useState({ students: [], supervisors: [], loaded: false });
  const [inchargeRosterLoading, setInchargeRosterLoading] = useState(false);
  const [firebaseAuthUid, setFirebaseAuthUid] = useState(() => auth.currentUser?.uid || null);
  const [authInitialized, setAuthInitialized] = useState(() => Boolean(auth.currentUser));

  const explicitLoginInProgress = useRef(false);

  const [submissionFilter, setSubmissionFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSupervisorFilter, setSelectedSupervisorFilter] = useState('all');
  const [signatureModalConfig, setSignatureModalConfig] = useState(null);
  const [viewingDocument, setViewingDocument] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);



  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('cui_portal_campus', selectedCampus);
  }, [selectedCampus]);

  useEffect(() => {
    let generation = 0;
    const unsubscribe = auth.onAuthStateChanged(async user => {
      const attempt = ++generation;
      setAuthInitialized(true);
      setFirebaseAuthUid(user?.uid || null);
      setCurrentUser(null);
      setSupervisors([]);
      setTemplates([]);
      setTemplatesReady(false);
      setInchargeRoster({ students: [], supervisors: [], loaded: false });
      setViewingDocument(null);
      setSignatureModalConfig(null);
      if (!user?.emailVerified || explicitLoginInProgress.current) return;
      try {
        const data = await getUserRoleFromFirestore(user.uid);
        if (!data || attempt !== generation) return;
        setCurrentUser(account(data, user));
        setSelectedCampus(data.campusId);
      } catch {
        if (attempt === generation) showToast('Unable to restore your account. Please sign in again.', 'error');
      }
    });
    return () => { generation++; unsubscribe(); };
  }, []);

  useEffect(() => {
    const uid = currentUser?.firebaseUid;
    if (!uid || uid !== auth.currentUser?.uid) return;
    const user = auth.currentUser;
    return subscribeProfile(uid, data => {
      if (auth.currentUser?.uid !== uid) return;
      if (!data) return setCurrentUser(null);
      const profile = account(data, user);
      setCurrentUser(profile);
    }, () => {
      setCurrentUser(null);
      showToast('Profile unavailable. Sign in again.', 'error');
    });
  }, [currentUser?.firebaseUid]);

  const showToast = (message, type = 'success') => {
    const toast = { message, type, id: Date.now() };
    setToastMessage(toast);
    setTimeout(() => setToastMessage(active => active === toast ? null : active), 5000);
  };

  useEffect(() => {
    if (currentUser?.role !== 'student') return;
    let cancelled = false;
    setSupervisors([]);
    if (currentUser.assignedSupervisorUid) {
      portalAction('mentor', currentUser.firebaseUid).then(mentor => {
        if (!cancelled && mentor) setSupervisors([mentor]);
      }).catch(() => {
        if (!cancelled) showToast('Could not load supervisor details.', 'error');
      });
    }
    return () => { cancelled = true; };
  }, [currentUser?.firebaseUid, currentUser?.role, currentUser?.assignedSupervisorUid]);

  const inchargeCampus = currentUser?.campusId || selectedCampus;
  useEffect(() => {
    if (!currentUser || currentUser.role === 'student') {
      setInchargeRoster({ students: [], supervisors: [], loaded: false });
      setInchargeRosterLoading(false);
      return undefined;
    }

    if (!authInitialized || !firebaseAuthUid) {
      setInchargeRosterLoading(!authInitialized);
      return undefined;
    }

    let cancelled = false;
    setInchargeRosterLoading(true);

    let latestRemoteStudents = null;
    let latestRemoteSupervisors = null;

    const isCampusSupervisor = user => user.role === 'supervisor' && user.campusId === inchargeCampus;

    const syncRosterFromSnapshots = () => {
      if (cancelled || latestRemoteStudents === null || latestRemoteSupervisors === null) return;

      const mergedSupervisors = latestRemoteSupervisors.filter(isCampusSupervisor).map(remote => ({
        ...remote,
        id: remote.id || `sup-${remote.firebaseUid}`,
      }));

      const supervisorByUid = new Map(
        mergedSupervisors.map((supervisor) => [supervisor.firebaseUid, supervisor])
      );
      const supervisorIds = new Set(mergedSupervisors.map((supervisor) => supervisor.id));

      const remoteStudents = campusStudentsOnly(latestRemoteStudents, inchargeCampus, [currentUser, ...mergedSupervisors]);
      const mergedStudents = remoteStudents.map((remote) => {
        const assignedSupervisorId = remote.assignedSupervisorUid
          ? supervisorByUid.get(remote.assignedSupervisorUid)?.id || ''
          : (remote.assignedSupervisorId || '');
        return {
          ...remote,
          id: remote.id || `std-${remote.firebaseUid}`,
          notifications: remote.notifications || [],
          documents: remote.documents || [],
          assignedSupervisorId: supervisorIds.has(assignedSupervisorId) ? assignedSupervisorId : '',
        };
      });

      setSupervisors(mergedSupervisors);
      setInchargeRoster({ students: mergedStudents, supervisors: mergedSupervisors, loaded: true });
      setInchargeRosterLoading(false);
    };

    const unsubStudents = subscribeRoster(currentUser,
      'student',
      (list) => {
        latestRemoteStudents = Array.isArray(list) ? list : [];
        syncRosterFromSnapshots();
      },
      () => {
        if (!cancelled) {
          showToast('Unable to load the campus roster.', 'error');
          setInchargeRoster({ students: [], supervisors: [], loaded: false });
          setInchargeRosterLoading(false);
        }
      }
    );

    const unsubSupervisors = subscribeRoster(currentUser,
      'supervisor',
      (list) => {
        latestRemoteSupervisors = Array.isArray(list) ? list : [];
        syncRosterFromSnapshots();
      },
      () => {
        if (cancelled) return;
        latestRemoteSupervisors = null;
        setInchargeRoster({ students: [], supervisors: [], loaded: false });
        setInchargeRosterLoading(false);
        showToast('Cannot verify the student roster. Reload the page to retry.', 'error');
      }
    );

    return () => {
      cancelled = true;
      unsubStudents();
      unsubSupervisors();
    };
    // Local arrays are read through refs so local changes do not repeatedly query Firebase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.role, currentUser?.personalEmail, inchargeCampus, firebaseAuthUid, authInitialized]);

  useEffect(() => {
    setTemplatesReady(false);
    setTemplates([]);
    if (!currentUser) return;
    return subscribeTemplates(currentUser.campusId, list => {
      setTemplates(list.map(t => ({ ...t, requiredSignatures: signatures })));
      setTemplatesReady(true);
    }, () => {
      setTemplatesReady(false);
      showToast('Could not load campus requirements. Clearance is unavailable.', 'error');
    });
  }, [currentUser?.firebaseUid, currentUser?.campusId]);

  const viewCampus = currentUser?.campusId || selectedCampus;
  const campusStudents = useMemo(() => {
    if (!currentUser) return [];
    const roster = currentUser.role === 'student' ? [currentUser] : inchargeRoster.students;
    return campusStudentsOnly(roster, viewCampus).map(student => ({
      ...student,
      status: statusFor(student.documents, templatesReady ? templates : null, viewCampus),
    }));
  }, [currentUser, inchargeRoster.students, templatesReady, templates, viewCampus]);

  const campusSupervisors = useMemo(() => {
    const activeCampus = (currentUser?.campusId || viewCampus || 'isb').toLowerCase();
    const pool = (currentUser && currentUser.role !== 'student' && inchargeRoster.loaded)
      ? (inchargeRoster.supervisors || [])
      : (supervisors.length > 0 ? supervisors : (inchargeRoster.supervisors || []));
    return pool.filter((s) => {
      const sCampus = (s.campusId || 'isb').toLowerCase();
      return sCampus === activeCampus || (sCampus.startsWith('isb') && activeCampus.startsWith('isb')) || !s.campusId;
    });
  }, [currentUser, supervisors, inchargeRoster.supervisors, inchargeRoster.loaded, viewCampus]);

  const campusTemplates = useMemo(
    () => templates,
    [templates]
  );
  const campusIncharges = useMemo(
    () => inchargeUsers.filter((u) => (u.campusId || 'isb') === viewCampus),
    [inchargeUsers, viewCampus]
  );
  const campusHods = useMemo(
    () => hodUsers.filter((u) => (u.campusId || 'isb') === viewCampus),
    [hodUsers, viewCampus]
  );

  const inchargeUser = currentUser?.role === 'incharge'
    ? currentUser
    : (campusIncharges[0] || inchargeUsers[0] || null);
  const hodUser = currentUser?.role === 'hod'
    ? currentUser
    : (campusHods[0] || hodUsers[0] || null);

  const getStudentOverallStatus = (docs, campusId) => statusFor(docs, templatesReady ? templates : null, campusId);
  const isStudentFullyCleared = student => getStudentOverallStatus(student?.documents, student?.campusId) === 'completed';

  const ROLE_NAMES = {
    student: 'Student',
    supervisor: 'Faculty Supervisor',
    incharge: 'Internship Incharge',
    hod: 'Head of Department (HOD)',
  };

  const logout = async () => {
    try {
      await firebaseLogout();
    } catch (err) {
      return showToast(formatFirebaseError(err), 'error');
    }
    setInchargeRoster({ students: [], supervisors: [], loaded: false });
    setSubmissionFilter('all');
    setSearchQuery('');
    setSelectedSupervisorFilter('all');
    setCurrentUser(null);
    showToast('Logged out successfully.');
  };

  const login = async (personalEmail, password, selectedRole = 'student') => {
    if (!password || !password.trim()) {
      return { success: false, error: 'Please enter your password.' };
    }
    if (!personalEmail || !personalEmail.trim()) {
      return { success: false, error: 'Please enter your personal email address.' };
    }

    const cleanEmail = personalEmail.trim().toLowerCase();
    if (isOfficialUniversityEmail(cleanEmail)) {
      return { success: false, error: 'Please sign in with your personal email address, not your university email.' };
    }

    let fbUser;
    explicitLoginInProgress.current = true;
    try {
      const credential = await firebaseLogin(cleanEmail, password);
      fbUser = credential.user;
    } catch (err) {
      explicitLoginInProgress.current = false;
      return { success: false, error: formatFirebaseError(err) };
    }

    if (!fbUser.emailVerified) {
      await firebaseLogout();
      explicitLoginInProgress.current = false;
      return {
        success: false,
        requiresVerification: true,
        email: cleanEmail,
        password,
        error: 'Your email address is not verified yet. Please check your inbox and click the verification link before logging in.'
      };
    }

    let firestoreData = null;
    try {
      firestoreData = await getUserRoleFromFirestore(fbUser.uid, 5000);
    } catch (err) {
      explicitLoginInProgress.current = false;
      await firebaseLogout();
      return { success: false, error: formatFirebaseError(err) };
    }
    if (!firestoreData || auth.currentUser?.uid !== fbUser.uid) {
      await firebaseLogout();
      explicitLoginInProgress.current = false;
      return {
        success: false,
        error: 'No registered account found for this email address. Please create an account first by clicking "Create Account".'
      };
    }

    // Determine role and enforce cross-role checks
    const userRole = firestoreData.role;
    if (userRole && userRole !== selectedRole) {
      await firebaseLogout();
      explicitLoginInProgress.current = false;
      const actualRoleName = ROLE_NAMES[userRole] || userRole;
      const attemptedRoleName = ROLE_NAMES[selectedRole] || selectedRole;
      return {
        success: false,
        error: `Cross-Role Access Denied: Your account is registered as "${actualRoleName}". You cannot log in as "${attemptedRoleName}".`
      };
    }

    // ── CAMPUS VERIFICATION CHECK: Firestore & User Record Campus Enforcement ──
    const registeredCampusId = firestoreData.campusId;
    if (registeredCampusId && registeredCampusId !== selectedCampus) {
      await firebaseLogout();
      explicitLoginInProgress.current = false;
      const registeredCampusObj = CAMPUSES.find((c) => c.id === registeredCampusId);
      const selectedCampusObj = CAMPUSES.find((c) => c.id === selectedCampus);
      const registeredCampusName = registeredCampusObj ? registeredCampusObj.name : registeredCampusId;
      const selectedCampusName = selectedCampusObj ? selectedCampusObj.name : selectedCampus;
      return {
        success: false,
        error: `Campus Mismatch Error: Your account is registered under "${registeredCampusName}". You selected "${selectedCampusName}". Please select your correct campus to log in.`
      };
    }

    const updatedUser = account(firestoreData, fbUser);
    setSubmissionFilter('all');
    setSearchQuery('');
    setSelectedSupervisorFilter('all');
    setSelectedCampus(registeredCampusId);
    setCurrentUser(updatedUser);

    explicitLoginInProgress.current = false;
    showToast(`Welcome back, ${updatedUser.name}! Logged in as ${ROLE_NAMES[selectedRole] || selectedRole}.`);
    return { success: true };
  };

  const signup = async (userData) => {
    if (!userData.regNo?.trim() || !userData.name?.trim()) {
      return { success: false, error: 'Please enter your name and registration/employee ID.' };
    }
    const rawInput = userData.regNo.trim();
    const personalEmail = userData.personalEmail?.trim().toLowerCase() || '';
    const isStudent = userData.role === 'student';
    const campusId = userData.campusId || selectedCampus;

    if (!personalEmail) {
      return { success: false, error: 'Please enter your personal email address.' };
    }
    if (isOfficialUniversityEmail(personalEmail)) {
      return { success: false, error: 'Please use a personal email address, not your university email.' };
    }

    if (!isStudent && !testStaffSignup) return { success: false, error: 'Staff accounts require university approval.' };
    const cleanRegNo = rawInput.toUpperCase();
    const officialEmail = isStudent && campusId === 'isb' ? cleanRegNo + '@ISBSTUDENT.COMSATS.EDU.PK' : null;
    const newRecord = {
      regNo: cleanRegNo,
      personalEmail,
      officialEmail,
      email: officialEmail,
      name: userData.name.trim(),
      campusId,
      department: userData.department || (isStudent ? 'Department of Computer Science' : null),
      program: userData.program || null,
      semester: userData.semester || null,
      internshipCompany: userData.internshipCompany || null,
      internshipRole: userData.internshipRole || null,
      role: userData.role,
    };

    try {
      await firebaseSignup(
        personalEmail,
        userData.password,
        userData.name,
        newRecord
      );

    } catch (fbErr) {
      console.error('Firebase signup error:', fbErr);
      return { success: false, error: formatFirebaseError(fbErr) };
    }

    if (!isStudent) return { success: true, email: personalEmail };
    showToast(`Verification link sent to ${personalEmail}. Please verify your email before signing in.`, 'info');
    return {
      success: true,
      requiresVerification: true,
      email: personalEmail,
      password: userData.password,
    };
  };

  const resendEmailVerification = async (email = null, password = null) => {
    try {
      const targetEmail = email || auth.currentUser?.email;
      if (!targetEmail) {
        return { success: false, error: 'Email address is required to resend verification.' };
      }
      const res = await firebaseResendVerification(targetEmail, password);
      if (res.success) {
        showToast(`Verification link sent to ${targetEmail}! Please check your inbox.`, 'info');
        return { success: true };
      }
      const errMsg = res.error || 'Failed to send verification email.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    } catch (err) {
      const errMsg = formatFirebaseError(err) || 'Failed to send verification email.';
      showToast(errMsg, 'error');
      return { success: false, error: errMsg };
    }
  };

  const requestPasswordReset = async (email) => {
    if (!email || !email.trim()) {
      return { success: false, error: 'Please enter your personal email address.' };
    }

    const cleanEmail = email.trim().toLowerCase();
    if (isOfficialUniversityEmail(cleanEmail)) {
      return { success: false, error: 'Please use the personal email address associated with your account.' };
    }
    try {
      const { emulated } = await firebaseResetPassword(cleanEmail);
      return { success: true, email: cleanEmail, emulated };
    } catch (error) {
      const errors = {
        'auth/too-many-requests': 'Too many requests. Wait a while before requesting another reset link.',
        'auth/network-request-failed': 'Could not reach the email service. Check your connection and retry.',
        'auth/quota-exceeded': 'The email service has reached its sending limit. Contact the portal administrator.',
        'auth/invalid-email': 'Enter a valid signup email address.',
      };
      return { success: false, error: errors[error.code] || 'Unable to request a password reset. Try again later or contact your department.' };
    }
  };

  const deleteAccount = async (_id, uid) => {
    try {
      await portalAction('delete', uid);
      if (uid === currentUser.firebaseUid) await firebaseLogout();
      showToast('Account removed.');
      return { success: true };
    } catch (error) {
      const message = 'Deletion could not be confirmed. Sign in again or contact the administrator. ' + formatFirebaseError(error);
      showToast(message, 'error');
      return { success: false, error: message };
    }
  };

  const updateUserProfile = async (updatedFields) => {
    if (!currentUser) return;
    if (!currentUser.firebaseUid) {
      showToast('Your signed-in Firebase account is missing. Sign in again before saving changes.', 'error');
      return;
    }

    const sanitizedFields = Object.fromEntries(
      Object.entries(updatedFields || {}).map(([key, value]) => [key, value === '' ? null : value])
    );

    // Keep email and officialEmail in sync
    if (sanitizedFields.officialEmail && !sanitizedFields.email) {
      sanitizedFields.email = sanitizedFields.officialEmail;
    } else if (sanitizedFields.email && !sanitizedFields.officialEmail) {
      sanitizedFields.officialEmail = sanitizedFields.email;
    }

    try {
      await saveProfile(currentUser.firebaseUid, { ...sanitizedFields, profileCompleted: true });
      showToast('Profile saved.');
      return true;
    } catch (error) {
      showToast(formatFirebaseError(error), 'error');
      return false;
    }
  };

  const updateUserAvatar = async (newAvatarUrl) => {
    if (!currentUser) return;

    let optimizedAvatar = newAvatarUrl;
    try {
      optimizedAvatar = await optimizeImage(newAvatarUrl, 400, 400, 0.85);
    } catch {
      optimizedAvatar = newAvatarUrl;
    }

    try {
      const avatar = await uploadAsset('avatar', optimizedAvatar);
      await saveProfile(currentUser.firebaseUid, { avatar });
      showToast('Profile photo updated.');
    } catch (error) {
      showToast(formatFirebaseError(error), 'error');
    }
  };

  const run = async (task, success) => {
    try {
      await task();
      if (success) showToast(success);
      return true;
    } catch (error) {
      showToast(formatFirebaseError(error), 'error');
      return false;
    }
  };

  const change = (studentId, action, fields, message) => run(async () => {
    const student = campusStudents.find(item => item.id === studentId);
    if (!student?.firebaseUid) throw new Error('Student unavailable. Refresh the roster.');
    await portalAction(action, student.firebaseUid, await fields());
  }, message);

  const assignSupervisor = (studentId, supervisorId) => change(studentId, 'assign', () => {
    const supervisor = supervisors.find(s => s.id === supervisorId || s.firebaseUid === supervisorId);
    if (supervisorId && !supervisor) throw new Error('Select a registered supervisor.');
    return { supervisorUid: supervisor?.firebaseUid || null };
  }, 'Supervisor assignment saved.');

  const uploadStudentDocument = (studentId, data) => change(studentId, 'submit', async () => ({
    docId: crypto.randomUUID(), templateId: data.templateId, title: data.title,
    fileName: data.fileName, fileSize: data.fileSize,
    file: await uploadAsset('document', data.fileDataUrl),
    signature: await uploadAsset('signature', data.studentSignatureDataUrl),
  }), 'Signed submission saved.');

  const deleteStudentDocument = (studentId, docId) => change(studentId, 'withdraw', () => ({ docId }), 'Submission withdrawn.');

  const signDocument = (studentId, docId, _role, signature, note = '') =>
    change(studentId, 'approve', async () => ({ docId, signature: await uploadAsset('signature', signature), note }), 'Approval saved.');

  const returnDocument = (studentId, docId, note) =>
    change(studentId, 'return', () => ({ docId, note }), 'Correction requested.');

  const addTemplate = async (templateData) => {
    const newTpl = {
      id: crypto.randomUUID(),
      campusId: currentUser?.campusId || selectedCampus,
      code: templateData.code || `CUI-INT-FORM-0${campusTemplates.length + 1}`,
      title: templateData.title,
      category: templateData.category || 'General',
      description: templateData.description || 'Official document template issued by the Internship Incharge Office.',
      version: templateData.version || 'v1.0 (2026)',
      fileName: templateData.fileName || `${templateData.title || 'template'}.pdf`,
      fileSize: templateData.fileSize || '380 KB',
      fileType: templateData.fileType || 'application/octet-stream',
      fileDataUrl: templateData.fileDataUrl || null,
      updatedDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      uploadedBy: currentUser?.name || 'Internship Incharge Office',
      requiredSignatures: signatures,
    };
    return run(() => saveTemplateToFirestore(newTpl), 'Template published.');
  };

  const deleteTemplate = templateId => run(() =>
    deleteTemplateFromFirestore(templates.find(t => t.id === templateId)), 'Template removed.');

  const getSupervisorForStudent = (student) => {
    if (!student || (!student.assignedSupervisorId && !student.assignedSupervisorUid)) return null;
    const availableSupervisors = (inchargeRoster.supervisors && inchargeRoster.supervisors.length > 0)
      ? inchargeRoster.supervisors
      : (campusSupervisors.length > 0 ? campusSupervisors : supervisors);
    return availableSupervisors.find((s) =>
      (student.assignedSupervisorId && (s.id === student.assignedSupervisorId || s.firebaseUid === student.assignedSupervisorId)) ||
      (student.assignedSupervisorUid && s.firebaseUid === student.assignedSupervisorUid)
    ) || null;
  };

  const getStudentLiveStatus = (student) => {
    if (!student) return 'pending_submission';
    return getStudentOverallStatus(Array.isArray(student.documents) ? student.documents : [], student.campusId);
  };

  const sendReminder = (studentId, message) => change(studentId, 'remind',
    () => ({ message: message || 'Please submit your internship documents.' }), 'Reminder sent.');
  const markNotificationsRead = studentId => change(studentId, 'read', () => ({}));

  const getFilteredStudents = (forSupervisorId = null) => {
    return campusStudents.filter((student) => {
      const liveStatus = getStudentLiveStatus(student);

      if (forSupervisorId && student.assignedSupervisorId !== forSupervisorId) {
        return false;
      }

      if (selectedSupervisorFilter !== 'all' && student.assignedSupervisorId !== selectedSupervisorFilter) {
        return false;
      }

      if (submissionFilter === 'pending_submission') {
        const hasSubmittedDocs = student.documents && student.documents.length > 0;
        if (hasSubmittedDocs && liveStatus !== 'pending_submission') return false;
      } else if (submissionFilter === 'pending_supervisor') {
        if (liveStatus !== 'pending_supervisor') return false;
      } else if (submissionFilter === 'pending_incharge') {
        if (liveStatus !== 'pending_incharge') return false;
      } else if (submissionFilter === 'pending_hod') {
        if (liveStatus !== 'pending_hod') return false;
      } else if (submissionFilter === 'completed') {
        if (!isStudentFullyCleared(student)) return false;
      } else if (submissionFilter === 'supervisor_endorsed') {
        if (!['pending_incharge', 'pending_hod', 'completed'].includes(liveStatus)) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = (student.name || '').toLowerCase().includes(q);
        const matchReg = (student.regNo || '').toLowerCase().includes(q);
        const matchCompany = (student.internshipCompany || '').toLowerCase().includes(q);
        const sup = getSupervisorForStudent(student);
        const matchSupervisor = sup ? sup.name.toLowerCase().includes(q) : false;
        if (!matchName && !matchReg && !matchCompany && !matchSupervisor) {
          return false;
        }
      }

      return true;
    });
  };

  const stats = {
    totalStudents: campusStudents.length,
    pendingSubmission: campusStudents.filter((s) => {
      const status = getStudentLiveStatus(s);
      return (!s.documents || s.documents.length === 0) || status === 'pending_submission';
    }).length,
    pendingSupervisor: campusStudents.filter((s) => getStudentLiveStatus(s) === 'pending_supervisor').length,
    pendingIncharge: campusStudents.filter((s) => getStudentLiveStatus(s) === 'pending_incharge').length,
    pendingHod: campusStudents.filter((s) => getStudentLiveStatus(s) === 'pending_hod').length,
    completed: campusStudents.filter((s) => isStudentFullyCleared(s)).length,
    supervisorEndorsed: campusStudents.filter((s) => ['pending_incharge', 'pending_hod', 'completed'].includes(getStudentLiveStatus(s))).length,
  };

  return (
    <PortalContext.Provider
      value={{
        selectedCampus,
        testStaffSignup,
        setSelectedCampus,
        campuses: CAMPUSES,
        currentUser,
        supervisors: currentUser ? (campusSupervisors.length > 0 ? campusSupervisors : inchargeRoster.supervisors) : [],
        students: campusStudents,
        inchargeRosterLoading,
        templates: campusTemplates,
        notices: NOTICES,
        inchargeUser,
        hodUser,
        inchargeUsers: campusIncharges,
        hodUsers: campusHods,
        isOnline,
        login,
        signup,
        logout,
        requestPasswordReset,
        resendEmailVerification,
        updateUserProfile,
        assignSupervisor,
        uploadStudentDocument,
        deleteStudentDocument,
        updateUserAvatar,
        signDocument,
        returnDocument,
        addTemplate,
        deleteTemplate,
        downloadTemplateFile,
        getSupervisorForStudent,
        getFilteredStudents,
        isStudentFullyCleared,
        sendReminder,
        markNotificationsRead,
        stats,
        submissionFilter,
        setSubmissionFilter,
        searchQuery,
        setSearchQuery,
        selectedSupervisorFilter,
        setSelectedSupervisorFilter,
        signatureModalConfig,
        setSignatureModalConfig,
        viewingDocument,
        setViewingDocument,
        toastMessage,
        showToast,
        deleteAccount,
      }}
    >
      {children}
    </PortalContext.Provider>
  );
};

export const usePortal = () => useContext(PortalContext);
