import { z } from 'zod'
import { isIPv4 } from 'node:net'

const cleanId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9_-]+$/i)
const integer = z.number().int().nonnegative().safe()
const cents = integer
const label = z.string().min(1).max(500)
const orderItem = z.object({
  name: label,
  quantity: integer.min(1).max(999),
  variant: z.string().max(250),
  choices: z.record(z.string(), z.array(z.string().max(200)).max(100)).default({}),
  note: z.string().max(2000).nullable().optional(),
  unitCents: cents,
  totalCents: cents,
})
export const receiptOrder = z.object({
  number: z.union([integer, z.string().min(1).max(24)]),
  table: z.object({ name: label }),
  createdAt: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  note: z.string().max(2000).nullable().optional(),
  items: z.array(orderItem).min(1).max(150),
  total: cents,
})
export const printer = z.object({
  id: cleanId,
  name: label,
  mode: z.enum(['simulator', 'network', 'windows']),
  paperWidth: z.union([z.literal(58), z.literal(80)]),
  copies: integer.min(1).max(5),
  cut: z.union([z.boolean(), z.literal(0), z.literal(1)]).transform(Boolean),
  host: z.string().nullable().optional(),
  port: integer.max(65535).nullable().optional(),
  queueName: z.string().nullable().optional(),
})
export const printJob = z
  .object({
    id: cleanId,
    kind: z.enum(['order', 'test', 'sample', 'connection']),
    leaseToken: z.string().min(1).max(256),
    printer,
    order: receiptOrder.nullable().optional(),
    reprint: z.union([z.boolean(), z.literal(0), z.literal(1)]).optional(),
  })
  .refine((job) => job.kind !== 'order' || !!job.order, 'O trabalho precisa de pedido.')
export const resultStatus = z.enum(['simulated', 'sent', 'failed', 'uncertain'])
export const ackSchema = z.object({
  id: cleanId,
  leaseToken: z.string().min(1),
  status: resultStatus,
  message: z.string().max(500),
})
export type PrintJob = z.infer<typeof printJob>
export type PrintResult = Omit<z.infer<typeof ackSchema>, 'id' | 'leaseToken'>
export const configSchema = z.object({
  backend: z
    .string()
    .url()
    .refine((v) => {
      const u = new URL(v)
      return (
        !u.username &&
        !u.password &&
        u.pathname === '/' &&
        !u.search &&
        !u.hash &&
        (u.protocol === 'https:' ||
          (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)))
      )
    }, 'Use HTTPS ou um endereço de loopback local.'),
  pollSeconds: integer.min(3).max(300).default(12),
  stateDirectory: z.string().min(1).default('./estado-impressao'),
  physical: z
    .object({
      verifiedModel: z.string().trim().min(2),
      mode: z.enum(['network', 'windows']),
      host: z.string().optional(),
      port: integer.min(1).max(65535).default(9100),
      queueName: z.string().optional(),
      paperWidth: z.union([z.literal(58), z.literal(80)]),
      allowCut: z.boolean().default(false),
      printLogo: z.boolean().default(false),
      codePage: z.enum(['cp850', 'cp860', 'cp858', 'ascii']).default('ascii'),
      codeTable: integer.max(255).optional(),
    })
    .optional(),
})
export type AgentConfig = z.infer<typeof configSchema>
export function authorizeDevice(job: PrintJob, cfg: AgentConfig) {
  if (job.printer.mode === 'simulator') return
  const device = cfg.physical
  if (!device || job.printer.mode !== device.mode || job.printer.paperWidth !== device.paperWidth)
    throw Error('Confira o modelo, a conexão e a largura homologados nesta estação.')
  if (job.printer.cut && !device.allowCut)
    throw Error('O corte solicitado precisa ser habilitado nesta estação.')
  if (device.mode === 'windows') {
    if (!device.queueName || device.queueName !== job.printer.queueName)
      throw Error('A fila do Windows difere da fila homologada nesta estação.')
  } else {
    const host = device.host || ''
    const second = Number(host.split('.')[1])
    const privateIP =
      isIPv4(host) &&
      (host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('127.') ||
        (host.startsWith('172.') && second >= 16 && second <= 31))
    if (!privateIP || host !== job.printer.host || device.port !== job.printer.port)
      throw Error('A impressora de rede precisa corresponder ao endereço local homologado.')
    if (device.codePage !== 'ascii' && device.codeTable === undefined)
      throw Error('Informe a tabela de caracteres ESC/POS confirmada para este modelo.')
  }
}
