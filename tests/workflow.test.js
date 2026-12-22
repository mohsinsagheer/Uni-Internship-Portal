import test from 'node:test'
import assert from 'node:assert/strict'
import { review, statusFor, canReview, nextReviewer, reviewers } from '../functions/workflow.js'

const student = { role: 'student', campusId: 'isb', assignedSupervisorUid: 'supervisor' }
const templates = [{ id: 'a', campusId: 'isb' }, { id: 'b', campusId: 'lhr' }]
const doc = { studentSigned: true, templateId: 'a' }
const actor = role => ({ uid: role, role, campusId: 'isb' })
const status = (docs, list = templates) => statusFor(docs, list, 'isb')
test('clearance requires all campus templates and all four signatures', () => {
  let signed = doc
  assert.equal(status([]), 'pending_submission')
  for (const role of reviewers) {
    assert.equal(status([signed]), 'pending_' + role)
    signed = review(actor(role), student, signed, 'stamp', 'ok', 'today')
    assert.equal(canReview(actor(role), student, signed), false)
  }
  assert.equal(status([signed]), 'completed')
  assert.equal(status([signed], null), 'pending_submission')
  assert.equal(status([signed], [...templates, { campusId: 'isb', id: 'c' }]), 'pending_submission')
  assert.equal(signed.history.length, 3)
  assert.equal(doc.history, undefined)
})
test('reject other campuses, unassigned reviewers and out-of-order approvals', () => {
  const supervisor = actor('supervisor')
  for (const person of [actor('student'), actor('hod'), actor('incharge'), {...supervisor, uid: 'other'}, {...supervisor, campusId: 'lhr'}]) {
    assert.equal(canReview(person, student, doc), false)
  }
})
test('returned documents require corrections and cannot be signed', () => {
  assert.throws(() => review(actor('supervisor'), student, doc, null, '', 'today'))
  const returned = review(actor('supervisor'), student, doc, null, 'Add date', 'today')
  assert.equal(nextReviewer(returned), 'submission')
  assert.equal(returned.feedback, 'Add date')
  assert.equal(canReview(actor('supervisor'), student, returned), false)
})

import { tabFor } from '../src/hooks/usePortalTab.js'
test('deep links are scoped to the active role', () => {
  assert.equal(tabFor('student','/student/submissions'), 'submissions')
  assert.equal(tabFor('student','/hod/department_students'), 'dashboard')
  assert.equal(tabFor('student','/student/department_students'), 'dashboard')
})

import { campusStudentsOnly } from '../src/utils/roster.js'
test('allocation excludes staff, unknown roles and other campuses', () => {
  const people = ['supervisor','student','hod','incharge',undefined].map(role => ({ role, campusId: 'isb' }))
  people.push({role:'student',campusId:'lhr'}, {role:'student'}, null)
  assert.deepEqual(campusStudentsOnly(people,'isb'), [people[1]])
  assert.deepEqual(campusStudentsOnly(people,undefined), [])
})

test('a stale student profile cannot shadow a staff login in allocation', () => {
  const staff = [{role:'supervisor',firebaseUid:'mentor',personalEmail:'staff@example.org'}]
  const base = {role:'student',campusId:'isb'}
  const student = {...base, firebaseUid:'active',personalEmail:'student@example.org'}
  const records = [student, {...base, firebaseUid:'old',personalEmail:' Staff@example.org '},
    {...base,uid:'mentor'}, {...base, disabled:true}, {...base,archived:true}]
  assert.deepEqual(campusStudentsOnly(records,'isb',staff),[student])
})

import { testStaffEnabled, staffProfile } from '../functions/test-staff.js'
test('test staff registration requires the local demo project and all three emulators', () => {
  const env = { FUNCTIONS_EMULATOR: 'true', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099', FIRESTORE_EMULATOR_HOST: 'localhost:8080' }
  assert.equal(testStaffEnabled(env, 'demo-portal'), true)
  assert.equal(testStaffEnabled(env, 'live-project'), false)
  for (const key of Object.keys(env)) {
    assert.equal(testStaffEnabled({...env,[key]:undefined}, 'demo-portal'), false)
  }
})
test('only supported test staff roles use the authenticated identity', () => {
  const data = { name: 'Test User', regNo:'emp-01', campusId:'isb', uid:'other', personalEmail:'other@example.org' }
  for (const role of ['supervisor','incharge','hod']) {
    const profile = staffProfile('test', 'test@example.org', {...data,role})
    assert.equal(profile.uid, 'test')
    assert.equal(profile.personalEmail, 'test@example.org')
    assert.equal(profile.role, role)
    assert.equal(profile.regNo, 'EMP-01')
    assert.equal(profile.semester, undefined)
  }
  for (const role of ['admin','student',undefined]) {
    assert.equal(staffProfile('test', 'test@example.org', {...data,role}), null)
  }
})
