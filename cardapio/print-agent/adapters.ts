import { createConnection } from 'node:net'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { authorizeDevice, type AgentConfig, type PrintJob, type PrintResult } from './contracts.ts'
import { escpos, receiptRows } from './receipt.ts'

export class DeliveryError extends Error {
  uncertain: boolean
  constructor(message: string, uncertain = false) {
    super(message)
    this.uncertain = uncertain
  }
}
async function network(host: string, port: number, data?: Buffer) {
  return new Promise<void>((resolve, reject) => {
    let attempted = false
    const socket = createConnection({ host, port })
    const timeout = setTimeout(() => socket.destroy(new Error('Sem resposta da conexão TCP.')), 8000)
    socket.once('error', () =>
      reject(new DeliveryError('A conexão TCP com a impressora falhou.', attempted)),
    )
    socket.once('close', () => clearTimeout(timeout))
    socket.once('connect', () => {
      if (!data) {
        socket.destroy()
        resolve()
        return
      }
      attempted = true
      socket.end(data, () => {
        socket.destroy()
        resolve()
      })
    })
  })
}
async function windows(job: PrintJob, cfg: AgentConfig) {
  if (process.platform !== 'win32') throw new DeliveryError('O driver selecionado requer Windows.')
  const request = {
    queue: cfg.physical!.queueName,
    width: job.printer.paperWidth,
    title: 'Creme & Mel · ' + job.id,
    probe: job.kind === 'connection',
    rows: receiptRows(job),
    logo: cfg.physical!.printLogo
      ? fileURLToPath(new URL('../public/images/favicon.png', import.meta.url))
      : null,
  }
  const ps = fileURLToPath(new URL('./windows-spool.ps1', import.meta.url))
  return new Promise<void>((resolve, reject) => {
    const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', ps], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let output = ''
    proc.stdout.on('data', (buf) => {
      output = (output + buf.toString()).slice(-1000)
    })
    proc.stderr.resume()
    const timer = setTimeout(() => {
      proc.kill()
      reject(new DeliveryError('Sem confirmação do spooler no prazo esperado.', !request.probe))
    }, 20000)
    proc.once('error', () => {
      clearTimeout(timer)
      reject(new DeliveryError('O spooler do Windows não iniciou.'))
    })
    proc.once('close', (code) => {
      clearTimeout(timer)
      if (code === 0 && output.includes('SPOOL_OK')) resolve()
      else
        reject(
          new DeliveryError(
            'O driver não confirmou a operação. Confira a fila do Windows.',
            output.includes('SPOOL_STARTED'),
          ),
        )
    })
    proc.stdin.on('error', () => {})
    proc.stdin.end(Buffer.from(JSON.stringify(request)).toString('base64'))
  })
}
export async function deliver(job: PrintJob, cfg: AgentConfig): Promise<PrintResult> {
  let copiesSent = 0
  try {
    authorizeDevice(job, cfg)
    if (job.printer.mode === 'simulator') {
      if (job.kind !== 'connection') {
        const dir = join(cfg.stateDirectory, 'simulacoes')
        await mkdir(dir, { recursive: true, mode: 0o700 })
        const receipt = receiptRows(job)
          .map((row) => row.text)
          .join('\n')
        await writeFile(
          join(dir, job.id + '.txt'),
          Array(job.printer.copies).fill(receipt).join('\n\f\n') + '\n',
          { flag: 'wx', mode: 0o600 },
        )
      }
      return {
        status: 'simulated',
        message: job.kind === 'connection' ? 'Simulador acessível.' : 'Comanda gravada pelo simulador.',
      }
    }
    const probe = job.kind === 'connection'
    const data = job.printer.mode === 'network' && !probe ? await escpos(job, cfg.physical!) : undefined
    for (let i = 0; i < (probe ? 1 : job.printer.copies); i++) {
      if (job.printer.mode === 'network') await network(cfg.physical!.host!, cfg.physical!.port, data)
      else await windows(job, cfg)
      copiesSent++
    }
    return {
      status: 'sent',
      message: probe
        ? 'Conexão local verificada.'
        : 'Enviado à conexão local. Emissão em papel sem confirmação.',
    }
  } catch (error) {
    const uncertain = copiesSent > 0 || (error instanceof DeliveryError && error.uncertain)
    return {
      status: uncertain ? 'uncertain' : 'failed',
      message: error instanceof Error ? error.message.slice(0, 460) : 'Falha na estação de impressão.',
    }
  }
}
