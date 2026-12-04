import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'

const log = (state) => console.log(JSON.stringify({ time: new Date().toISOString(), state }))
const origin = new URL(process.env.CREME_AUTHORITY_URL || 'http://127.0.0.1:8787')
if (
  (origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))) ||
  origin.pathname !== '/' ||
  origin.username ||
  origin.password ||
  origin.search ||
  origin.hash
)
  throw Error('Configure CREME_AUTHORITY_URL como uma origem HTTPS. HTTP é aceito no loopback.')
const path = resolve(
  process.env.CREME_IDENTITY_FILE || join(homedir(), '.creme-mel', 'operational.json'),
)
const repo = fileURLToPath(new URL('../../', import.meta.url))
const rel = relative(repo, path)
if (!rel.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) && !isAbsolute(rel))
  throw Error('Guarde a identidade operacional fora do repositório.')
const schema = z.object({
  origin: z.literal(origin.origin),
  instance: z.string().uuid(),
  credential: z.string().regex(/^[0-9a-f]{64}$/),
})
const pending = path + '.pairing'
async function identity(pairing) {
  const filename = pairing ? pending : path
  if (pairing) {
    const candidate = {
      origin: origin.origin,
      instance: randomUUID(),
      credential: randomBytes(32).toString('hex'),
    }
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    await writeFile(filename, JSON.stringify(candidate), { flag: 'wx', mode: 0o600 }).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
  }
  try {
    return schema.parse(JSON.parse(await readFile(filename, 'utf8')))
  } catch {
    throw Error('Identidade indisponível. Confira a origem, o arquivo e o pareamento.')
  }
}
class ServiceError extends Error {
  constructor(status) {
    super('Falha de comunicação com a autoridade.')
    this.status = status
  }
}
async function run() {
  const pairing = process.argv.includes('--pair')
  const machine = await identity(pairing)
  const holder = randomUUID()
  async function post(action, payload = {}, token = machine.credential) {
    const response = await fetch(new URL('/api/operational/' + action, origin), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ instance: machine.instance, holder, ...payload }),
    })
    if (!response.ok) throw new ServiceError(response.status)
    return response.json()
  }
  if (pairing) {
    const code = process.env.CREME_PAIR_CODE
    delete process.env.CREME_PAIR_CODE
    try {
      // A valid identity proves an earlier pairing completed even if its response was lost.
      await post('health')
    } catch (error) {
      if (error.status !== 401) throw error
      if (!/^[a-f0-9]{64}$/.test(code || ''))
        throw Error('Informe o código temporário em CREME_PAIR_CODE.')
      await post('pair', { credential: machine.credential }, code)
    }
    await rename(pending, path)
    log('PAIRED')
    return
  }
  if (process.argv.includes('--health')) {
    const { active } = await post('health')
    log(active ? 'ACTIVE' : 'OFFLINE')
    process.exitCode = active ? 0 : 1
    return
  }
  const stop = new AbortController()
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => stop.abort())
  let generation,
    delay = 1000,
    nextWork = 0,
    state
  const report = (value) => {
    if (value !== state) log(value)
    state = value
  }
  report('CONNECTING')
  try {
    while (!stop.signal.aborted) {
      try {
        const lease = await post(generation ? 'heartbeat' : 'acquire', { generation })
        generation = lease.generation
        delay = lease.heartbeatMs
        if (!stop.signal.aborted && Date.now() >= nextWork) {
          await post('work', { generation })
          nextWork = Date.now() + 60000
        }
        report('ACTIVE')
      } catch (error) {
        if (error.status === 401) {
          report('REVOKED')
          process.exitCode = 1
          break
        }
        if (error.status === 409) generation = undefined
        report('DEGRADED')
        delay = Math.min(10000, Math.max(1000, delay * 2))
      }
      await wait(delay, undefined, { signal: stop.signal }).catch(() => {})
    }
  } finally {
    if (generation) await post('release', { generation }).catch(() => report('DEGRADED'))
    if (stop.signal.aborted) report('DISCONNECTED')
  }
}
run().catch((error) => {
  console.error(error instanceof ServiceError ? error.message + ' HTTP ' + error.status : error.message)
  process.exitCode = 1
})
