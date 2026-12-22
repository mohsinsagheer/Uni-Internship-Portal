import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || '',/^(localhost|127\.0\.0\.1):/)
assert.match(process.env.FIRESTORE_EMULATOR_HOST || '',/^(localhost|127\.0\.0\.1):/)
const {getAuth}=await import('firebase-admin/auth')
const {initializeApp}=await import('firebase-admin/app')
const {getFirestore}=await import('firebase-admin/firestore')
initializeApp({projectId:'demo-portal'})
await getAuth().createUser({uid:'learner',email:'learner@example.org',emailVerified:true})
const email='office@example.org'
const password='test-password-123'
await getAuth().createUser({uid:'office',email,password,emailVerified:true})
await getAuth().setCustomUserClaims('office',{role:'incharge'})
for(const [uid,role,campusId='isb'] of [['office','incharge'],['learner','student'],['mentor','supervisor'],['head','hod'],['other','student','lhr'],['old','student']]){
 await getFirestore().doc('users/'+uid).set({uid,name:uid,regNo:uid,role,campusId,personalEmail:(uid === 'old' ? 'mentor' : uid)+'@example.org'})
}
process.env.VITE_EMULATORS='true'
const {createServer}=await import(process.cwd() + '/node_modules/vite/dist/node/index.js')
const app=await createServer({server:{hmr:false,port:4189,host:'127.0.0.1',strictPort:true}})
await app.listen()
const chrome = spawn('google-chrome',['--headless','--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+mkdtempSync('/tmp/portal-chrome-'),'about:blank'])
try {
 const port = await new Promise((resolve,reject)=>{
   chrome.stderr.on('data',line=>{const m=line.toString().match(/DevTools listening on ws:\/\/127.0.0.1:(\d+)/); if(m)resolve(m[1])})
   chrome.on('exit',()=>reject(new Error('Browser stopped')))
 })
 const tabs = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()
 const ws = new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl)
 await once(ws,'open')
 let seq=0
 const call=(method,params={})=>new Promise((resolve,reject)=>{
   const id=++seq
   const receive=e=>{const data=JSON.parse(e.data);if(data.id===id){ws.removeEventListener('message',receive);if(data.error)reject(data.error);else resolve(data.result)}}
   ws.addEventListener('message',receive)
   ws.send(JSON.stringify({method,params,id}))
 })
 const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value
 const wait = async condition=>{
  for(let i=0;i<240;i++){if(await evaluate(condition))return;await sleep(250)}
  throw Error(condition+' '+await evaluate('document.body.innerText.slice(0,650)'))
 }
 await call('Page.navigate',{url:'http://127.0.0.1:4189/incharge/allocation'})
 await wait('!!document.querySelector("#login-identifier")')
 const fill=async(id,value)=>evaluate(`(()=>{const x=document.getElementById('${id}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,'${value}'); x.dispatchEvent(new Event('input',{bubbles:true}))})()`)
 await fill('login-identifier',email)
 await evaluate('document.querySelector("[aria-label*=forgot]").click()')
 await wait('!!document.querySelector("#reset-email")')
 assert.equal(await evaluate('document.querySelector("#reset-email").value'),email)
 await evaluate('document.querySelector("#reset-email").form.requestSubmit()')
 await wait('document.body.innerText.includes("Local test mode")')
 const response=await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-portal/oobCodes')
 const code=(await response.json()).oobCodes.find(c=>c.email===email && c.requestType==='PASSWORD_RESET')
 assert.ok(code?.oobCode)
 const updated='changed-demo-password-123'
 const change=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({oobCode:code.oobCode,newPassword:updated})})
 assert.ok(change.ok)
 console.log('PASS browser reset request and emulator reset confirmation')
 await evaluate('document.querySelector("[title^=Back]").click()')
 await wait('!!document.querySelector("#login-identifier")')
 await evaluate('document.querySelectorAll("[aria-labelledby=role-group-label] button")[2].click()')
 await fill('login-password',updated)
 await evaluate('document.querySelector("#login-password").form.requestSubmit()')
 await wait('!!document.querySelector("tbody tr")')
 const rows=await evaluate('[...document.querySelectorAll("tbody tr")].map(row=>row.cells[0].innerText)')
 assert.equal(rows.length,1)
 assert.match(rows[0],/learner/)
 console.log('PASS new password login and only same-campus student row in allocation')
 ws.close()
} finally {
 chrome.kill()
 await app.close()
}
