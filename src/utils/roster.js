function loginAddress(user) {
  return (user.personalEmail || user.email || '').trim().toLowerCase();
}

// Legacy profiles can outlive their Auth account when an address is re-registered.
export function campusStudentsOnly(users, campusId, staff = []) {
  if (!campusId) return [];
  const staffLogins = new Set(staff.map(loginAddress).filter(Boolean));
  const staffIds = new Set(staff.map(user => user.firebaseUid || user.uid).filter(Boolean));
  return users.filter(user =>
    user?.role === 'student' && user.campusId === campusId &&
    !user.disabled && !user.archived &&
    !staffIds.has(user.firebaseUid || user.uid) && !staffLogins.has(loginAddress(user))
  );
}
