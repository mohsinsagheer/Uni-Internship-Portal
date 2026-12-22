import { testStaffEnabled, staffProfile } from './test-staff.js'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore, FieldValue } from 'firebase-admin/firestore'
import { getStorage, getDownloadURL } from 'firebase-admin/storage'
import { getAuth } from 'firebase-admin/auth'
import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { canReview, review, statusFor } from './workflow.js'

initializeApp()
const db = getFirestore()
const users = db.collection('users')
function requireAccess(ok) {
  if (!ok) throw new HttpsError('permission-denied', 'Access denied. Check your assignment and campus.')
}
function valid(ok, message = 'Invalid request.') {
  if (!ok) throw new HttpsError('failed-precondition', message)
}
function id(value) {
  valid(typeof value === 'string' && /^[a-zA-Z0-9_-]{1,200}$/.test(value))
  return value
}
function text(value, limit = 200) {
  valid(typeof value === 'string' && value.trim() && value.length <= limit)
  return value.trim()
}
async function asset(uid, kind, key) {
  const file = getStorage().bucket().file('assets/' + uid + '/' + kind + '/' + id(key))
  // The Storage emulator's Firebase endpoint needs the local admin header.
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST
  const local = /^(localhost|127\.0\.0\.1):[0-9]+$/.test(host || '')
  const url = 'http://' + host + '/v0/b/' + file.bucket.name + '/o/' + encodeURIComponent(file.name)
  const metadata = local
    ? await (await fetch(url, { headers: { Authorization: 'Bearer owner' } })).json()
    : (await file.getMetadata())[0]
  valid(Number(metadata.size) > 0 && Number(metadata.size) <= 10 * 1024 * 1024)
  if (kind === 'signature') valid(/^image\/(png|jpeg|webp)$/.test(metadata.contentType))
  if (local) {
    valid(metadata.downloadTokens, 'Local file token missing.')
    return url + '?alt=media&token=' + metadata.downloadTokens.split(',')[0]
  }
  return getDownloadURL(file)
}

export const portalAction = onCall(async ({ auth, data }) => {
  if (data?.action === 'registerTestStaff') {
    requireAccess(auth && testStaffEnabled(process.env, process.env.GCLOUD_PROJECT))
    const profile = staffProfile(auth.uid, auth.token.email, data)
    valid(profile, 'Enter a valid staff role, campus, name and employee ID.')
    const ref = users.doc(auth.uid)
    // Create only. An existing student or staff profile cannot change roles here.
    await ref.create(profile)
    try {
      await getAuth().setCustomUserClaims(auth.uid, { role: profile.role })
      await getAuth().updateUser(auth.uid, { emailVerified: true })
    } catch (error) {
      await ref.delete()
      throw error
    }
    return { role: profile.role }
  }
  requireAccess(auth?.token.email_verified)
  const uid = auth.uid
  const { action, studentUid, docId } = data
  const target = users.doc(id(studentUid))
  const result = await db.runTransaction(async tx => {
    const actor = (await tx.get(users.doc(uid))).data()
    const student = (await tx.get(target)).data()
    requireAccess(actor?.uid === uid && actor.campusId && actor.campusId === student?.campusId)
    requireAccess(actor.role === 'student' ? uid === studentUid : auth.token.role === actor.role)
    requireAccess(student.role === 'student' || (action === 'delete' && uid === studentUid))
    if (actor.role === 'supervisor' && uid !== studentUid) requireAccess(student.assignedSupervisorUid === uid)
    if (action === 'mentor') {
      requireAccess(uid === studentUid)
      const mentor = (await tx.get(users.doc(id(student.assignedSupervisorUid)))).data()
      requireAccess(mentor?.role === 'supervisor' && mentor.campusId === actor.campusId)
      return { firebaseUid: mentor.uid, name: mentor.name, email: mentor.officialEmail || '',
        designation: mentor.designation || '', department: mentor.department || '',
        campusId: mentor.campusId, office: mentor.office || '', avatar: mentor.avatar || '' }
    }
    const now = new Date().toISOString()
    const docs = student.documents || []
    const doc = docs.find(d => d.id === docId)
    const patch = {}
    const log = { action, uid, studentUid, role: actor.role, at: FieldValue.serverTimestamp(), docId: docId || null }
    if (action === 'delete') {
      requireAccess(uid === studentUid || actor.role === 'incharge')
      if (uid === studentUid) requireAccess(Date.now()/1000 - auth.token.auth_time < 300)
      tx.delete(target)
      tx.set(db.collection('pendingDeletions').doc(studentUid), log)
    } else if (action === 'assign') {
      requireAccess(actor.role === 'incharge')
      const supervisor = data.supervisorUid ? (await tx.get(users.doc(id(data.supervisorUid)))).data() : null
      if (data.supervisorUid) requireAccess(supervisor?.role === 'supervisor' && supervisor.campusId === actor.campusId)
      patch.assignedSupervisorUid = supervisor?.uid || null
      patch.assignedSupervisorId = supervisor ? supervisor.id || 'sup-' + supervisor.uid : null
      log.supervisorUid = patch.assignedSupervisorUid
    } else if (action === 'remind' || action === 'read') {
      const previous = student.notifications || []
      if (action === 'read') {
        requireAccess(uid === studentUid)
        patch.notifications = previous.map(n => ({ ...n, read: true }))
      } else {
        requireAccess(['supervisor','incharge','hod'].includes(actor.role))
        patch.notifications = [{ id: db.collection('notifications').doc().id, fromId: uid, fromName: actor.name,
          fromRole: actor.role, message: text(data.message, 1000), createdAt: now, read: false }, ...previous].slice(0, 200)
      }
    } else {
      const templates = (await tx.get(db.collection('templates').where('campusId','==',actor.campusId))).docs.map(s => s.data())
      if (action === 'submit') {
        requireAccess(uid === studentUid)
        valid(data.templateId === null || templates.some(t => t.id === data.templateId), 'Choose an active template.')
        const prior = docs.find(d => d.templateId === data.templateId && (data.templateId || d.returned))
        valid(!prior || prior.returned, 'This template already has a submission.')
        valid(!doc && docs.length < 100)
        const submission = {
          id: id(docId), templateId: data.templateId, title: text(data.title), fileName: text(data.fileName),
          fileSize: text(data.fileSize, 50), submittedAt: now, studentSigned: true, studentSignedAt: now,
          studentSignature: await asset(uid, 'signature', data.signature),
          fileDataUrl: await asset(uid, 'document', data.file),
          version: prior ? (prior.version || 1) + 1 : 1
        }
        if (prior) tx.set(target.collection('versions').doc(id(prior.id)), prior)
        patch.documents = [...docs.filter(d => d !== prior), submission]
      } else {
        valid(doc, 'Document no longer exists.')
        if (action === 'withdraw') {
          requireAccess(uid === studentUid && !doc.supervisorSigned && !doc.inchargeSigned && !doc.hodSigned && !doc.returned)
          patch.documents = docs.filter(d => d !== doc)
        } else {
          valid(['approve','return'].includes(action))
          requireAccess(canReview(actor, student, doc))
          const note = data.note?.trim() ? text(data.note, 1000) : ''
          if (action === 'return') valid(note, 'Explain the requested correction.')
          const signature = action === 'approve' ? await asset(uid, 'signature', data.signature) : null
          const reviewed = review(actor, student, doc, signature, note, now)
          patch.documents = docs.map(d => d === doc ? reviewed : d)
        }
      }
      patch.status = statusFor(patch.documents, templates, actor.campusId)
    }
    if (action !== 'delete') tx.update(target, { ...patch, updatedAt: now })
    tx.create(db.collection('auditLogs').doc(), log)
    return patch
  })
  if (action === 'delete') {
    await getAuth().deleteUser(studentUid)
    await db.collection('pendingDeletions').doc(studentUid).delete()
  }
  return result
})
