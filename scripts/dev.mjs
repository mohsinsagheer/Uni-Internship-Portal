import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

// Reuse a running demo suite so restarting Vite preserves local test accounts.
async function demoRunning() {
  if (!existsSync(join(tmpdir(), 'hub-demo-portal.json'))) return false
  try {
    const response = await fetch('http://127.0.0.1:4400/emulators', { signal: AbortSignal.timeout(1500) })
    const services = await response.json()
    return services.auth?.port === 9099 && services.firestore?.port === 8080 &&
      services.functions?.port === 5001 && services.storage?.port === 9199
  } catch {
    return false
  }
}

if (process.env.VITE_EMULATORS === 'false' || await demoRunning()) {
  const server = await createServer()
  await server.listen()
  server.printUrls()
} else {
  const child = spawn('npx', [
    '--yes', 'firebase-tools@14.27.0', 'emulators:exec', '--project', 'demo-portal',
    '--only', 'auth,firestore,functions,storage', 'vite',
  ], { stdio: 'inherit', shell: process.platform === 'win32' })
  child.on('exit', code => { process.exitCode = code ?? 1 })
}
