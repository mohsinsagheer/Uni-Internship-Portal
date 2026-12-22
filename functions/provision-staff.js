// Run locally with Application Default Credentials after independent staff verification.
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { reviewers } from './workflow.js'

const [projectId, uid, role, campusId, name, flag] = process.argv.slice(2)
if (!projectId || !uid || !reviewers.includes(role) ||
  !['isb','lhr','abt','wah','atk','swl','vhr'].includes(campusId) || !name?.trim() || name.length > 100) {
  throw new Error('Expected PROJECT UID ROLE CAMPUS "FULL NAME" [--apply]')
}
initializeApp({ projectId })
const auth = getAuth()
const db = getFirestore()
const user = await auth.getUser(uid)
if (user.disabled || !user.emailVerified || !user.email) throw new Error('Use an enabled, verified email account.')
const profile = db.collection('users').doc(uid)
const existing = (await profile.get()).data()
if (existing && (existing.uid !== uid || existing.role !== role || existing.campusId !== campusId)) {
  throw new Error('Existing profile differs. Review it manually before changing roles or campuses.')
}
console.log({ projectId, uid, email: user.email, role, campusId, name, apply: flag === '--apply' })
if (flag === '--apply') {
  if (!existing) await profile.create({ uid, role, campusId, name, personalEmail: user.email })
  await auth.setCustomUserClaims(uid, { ...user.customClaims, role })
  console.log('Staff access provisioned. Sign out and sign in to refresh the token.')
}
