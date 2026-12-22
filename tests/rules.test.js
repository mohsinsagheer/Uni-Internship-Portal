import test from 'node:test'
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc, updateDoc, getDocs, collection, query, where } from 'firebase/firestore'
import { ref, uploadBytes, getBytes } from 'firebase/storage'

test('portal access boundaries', async t => {
  const env = await initializeTestEnvironment({ projectId: 'demo-portal' })
  t.after(() => env.cleanup())
  await env.clearFirestore()
  await env.clearStorage()
  const session = (uid, role = 'student', verified = true) =>
    env.authenticatedContext(uid, { email: uid + '@example.org', email_verified: verified, role })
  const profile = (uid, role = 'student', campusId = 'isb') => ({ uid, name: uid, regNo: uid, role, campusId, personalEmail: uid + '@example.org' })
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    for (const user of [profile('head','hod'), profile('inc','incharge'), profile('sup','supervisor'),
      profile('other','student','lhr'), {...profile('assigned'), assignedSupervisorUid:'sup'}]) {
      await setDoc(doc(db,'users',user.uid), user)
    }
  })
  const before = session('new','student',false).firestore()
  const user = doc(before,'users/new')
  await assertFails(setDoc(user,profile('new','hod')))
  await assertFails(setDoc(user,{...profile('new'),documents:[]}))
  await assertSucceeds(setDoc(user,profile('new')))
  await assertFails(getDoc(user))
  const me = session('new')
  const db = me.firestore()
  const own = doc(db,'users/new')
  await assertSucceeds(getDoc(own))
  await assertSucceeds(updateDoc(own,{name:'Student'}))
  for (const fields of [{role:'hod'},{campusId:'lhr'},{documents:[]},{status:'completed'},{assignedSupervisorUid:'sup'}]) {
    await assertFails(updateDoc(own, fields))
  }
  await assertFails(getDoc(doc(db,'users/assigned')))
  const head = session('head','hod').firestore()
  await assertFails(getDoc(doc(session('head').firestore(),'users/new')))
  await assertFails(getDoc(doc(head,'users/other')))
  const roster = [where('role','==','student'),where('campusId','==','isb')]
  await assertSucceeds(getDocs(query(collection(head,'users'),...roster)))
  const sup = session('sup','supervisor').firestore()
  await assertFails(getDocs(query(collection(sup,'users'),...roster)))
  await assertSucceeds(getDocs(query(collection(sup,'users'),...roster,where('assignedSupervisorUid','==','sup'))))
  const template = { id:'a', campusId:'isb', title:'Form', requiredSignatures:['student','supervisor','incharge','hod'] }
  await assertFails(setDoc(doc(db,'templates/a'),template))
  await assertSucceeds(setDoc(doc(session('inc','incharge').firestore(),'templates/a'),template))
  const path = 'assets/new/document/test'
  const file = ref(me.storage(),path)
  const write = (target,contentType = 'application/pdf') => uploadBytes(target,new Uint8Array([1]),{contentType})
  await assertFails(write(file,'text/html'))
  await assertSucceeds(write(file))
  await assertFails(write(file))
  await assertFails(getBytes(ref(session('other').storage(),path)))
  await assertFails(write(ref(me.storage(),'assets/other/document/test')))
})

test('transactional assignment, correction, resubmission and clearance', async t => {
  const assert = await import('node:assert/strict')
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || '', /^(localhost|127\.0\.0\.1):/)
  assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST || '', /^(localhost|127\.0\.0\.1):/)
  process.env.FIREBASE_CONFIG = JSON.stringify({projectId:'demo-portal',storageBucket:'demo-portal.appspot.com'})
  const { portalAction } = await import('../functions/index.js')
  const env = await initializeTestEnvironment({ projectId: 'demo-portal' })
  t.after(() => env.cleanup())
  const people = { dean:'hod', office:'incharge', mentor:'supervisor', learner:'student' }
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    for (const [uid,role] of Object.entries(people)) {
      await setDoc(doc(db,'users',uid), {uid,role,name:uid,campusId:'lhr'})
    }
    await setDoc(doc(db,'templates/form'),{id:'form',campusId:'lhr'})
  })
  const act = (uid, action, fields = {}) => portalAction.run({
    auth:{uid, token:{email_verified:true,role:people[uid]}},
    data:{action,studentUid:'learner',...fields},
  })
  await assert.rejects(act('learner','assign',{supervisorUid:'mentor'}))
  await act('office','assign',{supervisorUid:'mentor'})
  assert.equal((await act('learner','mentor')).name,'mentor')
  for (const [uid,role] of Object.entries(people)) {
    const store = env.authenticatedContext(uid,{role,email_verified:true}).storage('gs://demo-portal.appspot.com')
    await uploadBytes(ref(store,'assets/'+uid+'/signature/sig'),new Uint8Array([1]),{contentType:'image/png'})
    if (uid === 'learner') await uploadBytes(ref(store,'assets/learner/document/file'),new Uint8Array([1]),{contentType:'application/pdf'})
  }
  const submission = {docId:'v1',templateId:'form',title:'Form',fileName:'a.pdf',fileSize:'1 KB',file:'file',signature:'sig'}
  await act('learner','submit',submission)
  await assert.rejects(act('dean','approve',submission))
  await act('mentor','return',{docId:'v1',note:'Check dates'})
  const revised = {...submission,docId:'v2'}
  const {documents} = await act('learner','submit',revised)
  assert.equal(documents[0].version,2)
  await act('mentor','approve',revised)
  await assert.rejects(act('learner','withdraw',revised))
  await act('office','approve',revised)
  assert.equal((await act('dean','approve',revised)).status,'completed')
})
