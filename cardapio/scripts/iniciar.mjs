import { spawn, spawnSync } from 'node:child_process'

const flags = ['--disable-warning=ExperimentalWarning']
const setup = spawnSync(process.execPath, [...flags, 'server/cli.mjs', 'first-access'], {
  stdio: 'inherit',
  windowsHide: true,
})
if (setup.error) throw setup.error
if (setup.status !== 0) process.exit(setup.status ?? 1)
const api = spawn(process.execPath, [...flags, 'server/local.mjs'], {
  stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  windowsHide: true,
})
api.once('exit', (code) => {
  process.exitCode = code ?? 0
})
process.once('SIGINT', () => api.kill())
process.once('SIGTERM', () => api.kill())
api.once('message', (message) => {
  if (message?.type !== 'listening') return
  const address = new URL(message.url)
  if (['0.0.0.0', '[::]'].includes(address.hostname)) address.hostname = 'localhost'
  const adminUrl = new URL('/admin', address).href
  console.log('Cardápio: ' + address.href + ' · Administração: ' + adminUrl)
  if (process.platform === 'win32' && process.env.BROWSER !== 'none')
    spawn('rundll32.exe', ['url.dll,FileProtocolHandler', adminUrl], {
      windowsHide: true,
      stdio: 'ignore',
    }).unref()
})
