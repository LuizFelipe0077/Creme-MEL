import { spawn } from 'node:child_process'
import { createServer } from 'vite'
const apiPort = process.env.CREME_PORT || '8787'
const api = spawn(process.execPath, ['server/local.mjs'], {
  env: { ...process.env, CREME_PORT: apiPort },
  stdio: 'inherit',
  windowsHide: true,
})
const vite = await createServer({
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:' + apiPort } },
  },
})
let closing = false
async function stop(code) {
  if (closing) return
  closing = true
  await vite.close()
  api.kill()
  process.exitCode = code
}
api.once('error', () => stop(1))
api.once('exit', (code) => stop(code ?? 0))
process.once('SIGINT', () => stop(0))
process.once('SIGTERM', () => stop(0))
try {
  await vite.listen()
  vite.printUrls()
} catch (error) {
  console.error(error.message)
  await stop(1)
}
