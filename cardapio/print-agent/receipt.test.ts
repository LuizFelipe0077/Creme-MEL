import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import iconv from 'iconv-lite'
import { authorizeDevice, configSchema, printJob } from './contracts.ts'
import { escpos, receiptRows, safeText } from './receipt.ts'
import { deliver } from './adapters.ts'

const job = printJob.parse({
  id: 'test-ticket',
  leaseToken: 'test-lease',
  kind: 'order',
  reprint: true,
  printer: {
    id: 'producao',
    name: 'Produção',
    mode: 'simulator',
    paperWidth: 58,
    copies: 1,
    cut: false,
  },
  order: {
    number: 2,
    table: { name: 'Mesa 05' },
    createdAt: '2026-11-22T18:14:00Z',
    total: 4600,
    note: 'Servir junto',
    items: [
      {
        name: 'Açaí Tropical',
        variant: '400 ml',
        quantity: 2,
        unitCents: 2300,
        totalCents: 4600,
        choices: { extras: ['Paçoca'] },
        note: 'Separar as porções',
      },
    ],
  },
})
const device = configSchema.parse({
  backend: 'http://127.0.0.1:8787',
  physical: {
    mode: 'network',
    verifiedModel: 'Bancada de teste',
    host: '127.0.0.1',
    paperWidth: 58,
    allowCut: true,
    codePage: 'cp850',
    codeTable: 2,
  },
})

test('comanda de 58 e 80 mm respeita a largura e conserva mesa, observações, adicionais e total', () => {
  for (const width of [58, 80] as const) {
    const rows = receiptRows({ ...job, printer: { ...job.printer, paperWidth: width } })
    assert(rows.some((r) => r.large && r.text === 'MESA 05'))
    const text = rows.map((r) => r.text).join('\n')
    for (const fragment of [
      'PEDIDO #02',
      '15:14',
      '46,00',
      'Paçoca',
      '400 ml',
      'Servir junto',
      'Separar as porções',
      'REIMPRESSÃO',
    ])
      assert(text.includes(fragment))
    assert(rows.every((r) => r.text.length <= (width === 58 ? 32 : 42)))
  }
})
test('comanda usa dois dígitos para pedidos cíclicos e números históricos longos', () => {
  for (const [number, display] of [[1, '01'], [99, '99'], [105, '105']] as const) {
    const rows = receiptRows({ ...job, order: { ...job.order!, number } })
    assert.ok(rows.some(row => row.text === 'PEDIDO #' + display))
    assert.ok(rows.some(row => row.text === 'Pedido #' + display))
  }
})

test('simulação grava o cupom e identifica explicitamente o resultado', async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'creme-ticket-'))
  const cfg = configSchema.parse({ backend: 'http://localhost:8787', stateDirectory })
  assert.equal((await deliver(job, cfg)).status, 'simulated')
  assert.match(await readFile(join(stateDirectory, 'simulacoes', job.id + '.txt'), 'utf8'), /SIMULAÇÃO/)
})
test('separa texto dos comandos, aplica codificação portuguesa e guilhotina apenas quando configurada', async () => {
  const payload = await escpos({ ...job, printer: { ...job.printer, cut: true } }, device.physical!)
  assert.equal(safeText('Mesa\x1b\x00\n05'), 'Mesa 05')
  assert(iconv.decode(payload, 'cp850').includes('AÇAÍ TROPICAL'))
  assert.deepEqual([...payload.subarray(-3)], [29, 86, 0])
  const logo = await escpos(job, { ...device.physical!, printLogo: true })
  assert(logo.includes(Buffer.from([29, 118, 48])))
})
test('destino físico só é usado quando coincide com a configuração da estação', () => {
  assert.throws(() =>
    authorizeDevice(
      { ...job, printer: { ...job.printer, mode: 'network', host: '192.168.1.3', port: 9100 } },
      device,
    ),
  )
  assert.equal(configSchema.safeParse({ backend: 'http://loja.example' }).success, false)
})
test('adaptador TCP transmite a um receptor local de teste e informa apenas envio', async () => {
  const chunks: Buffer[] = []
  let complete!: () => void
  const received = new Promise<void>((resolve) => {
    complete = resolve
  })
  const server = createServer((s) => {
    s.on('data', (data) => chunks.push(Buffer.from(data)))
    s.once('end', complete)
  })
  await new Promise<void>((yes, no) => {
    server.once('error', no)
    server.listen(0, '127.0.0.1', yes)
  })
  try {
    const endpoint = server.address()
    assert(endpoint && typeof endpoint === 'object')
    const cfg = { ...device, physical: { ...device.physical!, port: endpoint.port } }
    const result = await deliver(
      { ...job, printer: { ...job.printer, mode: 'network', host: '127.0.0.1', port: endpoint.port } },
      cfg,
    )
    assert.equal(result.status, 'sent')
    await received
    assert(iconv.decode(Buffer.concat(chunks), 'cp850').includes('MESA 05'))
  } finally {
    server.close()
  }
})
