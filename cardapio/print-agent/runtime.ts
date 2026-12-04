import { mkdir, readdir, readFile, rename, unlink, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ackSchema, printJob, type AgentConfig, type PrintResult } from './contracts.ts'
import { deliver } from './adapters.ts'

class ApiError extends Error {
  status: number
  constructor(status: number) {
    super('API de impressão respondeu HTTP ' + status)
    this.status = status
  }
}
async function saveJournal(filename: string, record: unknown) {
  const tmp = filename + '.' + randomUUID() + '.tmp'
  const handle = await open(tmp, 'wx', 0o600)
  try {
    await handle.writeFile(JSON.stringify(record))
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(tmp, filename)
}
export class PrintStation {
  config: AgentConfig
  private token: string
  private lastHeartbeat = 0
  private journal: string
  intervalSeconds: number
  constructor(config: AgentConfig, token: string) {
    this.config = config
    this.token = token
    this.intervalSeconds = config.pollSeconds
    this.journal = join(config.stateDirectory, 'confirmações')
  }
  private async post(path: string, value: unknown) {
    const res = await fetch(new URL('/api/agent/' + path, this.config.backend), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + this.token,
      },
      body: JSON.stringify(value),
    })
    if (!res.ok) throw new ApiError(res.status)
    return res.status === 204 ? {} : res.json()
  }
  private async acknowledge(filename: string) {
    const saved = ackSchema.parse(JSON.parse(await readFile(filename, 'utf8')))
    try {
      await this.post('jobs/' + encodeURIComponent(saved.id) + '/result', {
        leaseToken: saved.leaseToken,
        status: saved.status,
        message: saved.message,
      })
    } catch (error) {
      if (!(error instanceof ApiError) || ![404, 409, 410].includes(error.status)) throw error
      const dir = join(this.config.stateDirectory, 'conferencia')
      await mkdir(dir, { recursive: true, mode: 0o700 })
      await writeFile(
        join(dir, saved.id + '.json'),
        JSON.stringify({
          job: saved.id,
          status: saved.status,
          message: saved.message,
          note: 'Reserva encerrada na API. Conferir o histórico antes de solicitar nova via.',
          at: new Date().toISOString(),
        }),
        { mode: 0o600 },
      )
    }
    await unlink(filename)
  }
  async tick(): Promise<{ id?: string; status: 'idle' | PrintResult['status'] }> {
    await mkdir(this.journal, { recursive: true, mode: 0o700 })
    // Recover acknowledgements only. An earlier physical write is never repeated here.
    for (const name of await readdir(this.journal))
      if (name.endsWith('.json')) await this.acknowledge(join(this.journal, name))
    if (Date.now() - this.lastHeartbeat >= 45000) {
      const heartbeat = await this.post('heartbeat', {
        state: 'online',
        details: 'Estação disponível para trabalhos.',
      })
      const interval = heartbeat.printer?.pollSeconds
      if (Number.isInteger(interval) && interval >= 5 && interval <= 300) this.intervalSeconds = interval
      this.lastHeartbeat = Date.now()
    }
    const claimed = await this.post('claim', {})
    if (!claimed.job) return { status: 'idle' }
    const parsed = printJob.safeParse(claimed.job)
    if (!parsed.success) {
      const invalid = ackSchema.parse({
        id: claimed.job.id,
        leaseToken: claimed.job.leaseToken,
        status: 'failed',
        message:
          'Trabalho incompatível com o contrato da estação. Confira os dados e a versão do agente.',
      })
      await this.post('jobs/' + encodeURIComponent(invalid.id) + '/start', {
        leaseToken: invalid.leaseToken,
      })
      const filename = join(this.journal, invalid.id + '.json')
      await saveJournal(filename, invalid)
      await this.acknowledge(filename)
      return { id: invalid.id, status: 'failed' }
    }
    const job = parsed.data
    const id = encodeURIComponent(job.id)
    await this.post('jobs/' + id + '/start', { leaseToken: job.leaseToken })
    const filename = join(this.journal, job.id + '.json')
    const identity = { id: job.id, leaseToken: job.leaseToken }
    await saveJournal(filename, {
      ...identity,
      status: 'uncertain',
      message:
        'A estação foi interrompida durante uma tentativa. Verifique a saída antes de reimprimir.',
    })
    const result = await deliver(job, this.config)
    await saveJournal(filename, { ...identity, ...result })
    await this.acknowledge(filename)
    return { id: job.id, status: result.status }
  }
}
