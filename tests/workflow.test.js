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
