import { readFile, mkdir, appendFile, stat, rename } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { configSchema } from './contracts.ts'
import { PrintStation } from './runtime.ts'

const runFile = promisify(execFile)
async function run() {
  const parameters = process.argv.slice(2)
  const option = parameters.indexOf('--config')
  const local = process.env.LOCALAPPDATA || process.cwd()
  const filename = resolve(
    option === -1 ? join(local, 'CremeMel', 'PrintAgent', 'agent.json') : parameters[option + 1],
  )
  const cfg = configSchema.parse(JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, '')))
  cfg.stateDirectory = resolve(dirname(filename), cfg.stateDirectory)
  let token = process.env.CREME_AGENT_TOKEN
  if (!token && process.platform === 'win32') {
    const helper = fileURLToPath(new URL('./credential.ps1', import.meta.url))
    const result = await runFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-File', helper, '-Read', '-Directory', dirname(filename)],
      { windowsHide: true },
    )
    token = result.stdout.trim()
  }
  if (!token) throw Error('Configure a credencial da estação antes de iniciar.')
  await mkdir(cfg.stateDirectory, { recursive: true, mode: 0o700 })
  const identity = createHash('sha256')
    .update(cfg.stateDirectory.toLowerCase())
    .digest('hex')
    .slice(0, 24)
  const pipe =
    process.platform === 'win32'
      ? '\\\\.\\pipe\\creme-mel-' + identity
      : join(tmpdir(), 'creme-mel-' + identity + '.sock')
  const lock = createServer((socket) => socket.destroy())
  await new Promise<void>((yes, no) => {
    lock.once('error', no)
    lock.listen(pipe, () => yes())
  })
  const station = new PrintStation(cfg, token)
  const stop = new AbortController()
  process.once('SIGINT', () => stop.abort())
  process.once('SIGTERM', () => stop.abort())
  const logFile = join(cfg.stateDirectory, 'agent.log')
  async function log(event: string) {
    const line = new Date().toISOString() + ' ' + event + '\n'
    process.stdout.write(line)
    const size = await stat(logFile).catch(() => null)
    if (size && size.size >= 1024 * 1024) await rename(logFile, logFile + '.1').catch(() => {})
    await appendFile(logFile, line, { mode: 0o600 })
  }
  const once = parameters.includes('--once')
  try {
    let failures = 0
    await log('Agente iniciado.')
    do {
      let delay = station.intervalSeconds * 1000
      try {
        const result = await station.tick()
        if (result.id) {
          await log('Trabalho ' + result.id + ' ' + result.status)
          delay = 300
        }
        if (once && ['failed', 'uncertain'].includes(result.status)) process.exitCode = 2
        failures = 0
      } catch (error) {
        failures++
        const message =
          error instanceof Error && error.name !== 'ZodError'
            ? error.message
            : 'Configuração de trabalho inválida.'
        await log('Falha de sincronização: ' + message)
        delay = Math.min(120000, Math.max(delay, 2500 * 2 ** Math.min(failures, 6)))
        if (once) process.exitCode = 1
      }
      if (!once && !stop.signal.aborted)
        await wait(delay, undefined, { signal: stop.signal }).catch(() => {})
    } while (!once && !stop.signal.aborted)
  } finally {
    lock.close()
  }
}
run().catch((error) => {
  console.error(
    error instanceof Error && error.name !== 'ZodError'
      ? error.message
      : 'Revise a configuração do agente.',
  )
  process.exitCode = 1
})
