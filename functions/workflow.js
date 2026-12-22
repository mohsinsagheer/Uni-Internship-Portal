export const reviewers = ['supervisor', 'incharge', 'hod']
export const signatures = ['student', ...reviewers]

export function nextReviewer(doc) {
  if (!doc.studentSigned || doc.returned) return 'submission'
  return reviewers.find(role => !doc[role + 'Signed']) || null
}

export function statusFor(documents, templates, campusId) {
  if (!documents?.length) return 'pending_submission'
  const pending = documents.map(nextReviewer)
  for (const stage of ['submission', ...reviewers]) {
    if (pending.includes(stage)) return 'pending_' + stage
  }
  if (!templates || !campusId) return 'pending_submission'
  const required = templates.filter(t => t.campusId === campusId && !t.optional)
  return required.every(t => documents.some(d => d.templateId === t.id))
    ? 'completed' : 'pending_submission'
}

export function canReview(actor, student, doc) {
  return Boolean(actor?.uid && actor.campusId && actor.campusId === student.campusId &&
    student.role === 'student' && reviewers.includes(actor.role) &&
    actor.role === nextReviewer(doc) &&
    (actor.role !== 'supervisor' || student.assignedSupervisorUid === actor.uid))
}

export function review(actor, student, doc, signature, note, now) {
  if (!canReview(actor, student, doc)) throw new Error('Review is no longer available.')
  const role = actor.role
  const feedback = note || 'Approved by ' + role
  const event = { role, uid: actor.uid, at: now, feedback, decision: signature ? 'approved' : 'returned' }
  const history = [...(doc.history || []), event]
  if (!signature) {
    if (!note) throw new Error('Explain what needs correcting.')
    return { ...doc, history, feedback, returned: true }
  }
  return { ...doc, history, feedback, [role + 'Signed']: true, [role + 'SignedAt']: now,
    [role + 'Signature']: signature, [role + 'SignerId']: actor.uid }
}
