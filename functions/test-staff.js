import { reviewers } from './workflow.js'

// Require the Functions emulator and both local data services before any admin write.
export function testStaffEnabled(env, project) {
  const local = /^(127\.0\.0\.1|localhost):\d+$/
  return project === 'demo-portal' && env.FUNCTIONS_EMULATOR === 'true' &&
    local.test(env.FIREBASE_AUTH_EMULATOR_HOST) && local.test(env.FIRESTORE_EMULATOR_HOST)
}

export function staffProfile(uid, email, data) {
  if (!email || !reviewers.includes(data.role) ||
      !['isb','lhr','abt','wah','atk','swl','vhr'].includes(data.campusId) ||
      ![data.name, data.regNo].every(value => typeof value === 'string' && value.trim() && value.length <= 100)) {
    return null
  }
  return {
    uid, personalEmail: email, role: data.role, campusId: data.campusId,
    name: data.name.trim(), regNo: data.regNo.trim().toUpperCase(),
    department: 'Department of Computer Science',
  }
}
