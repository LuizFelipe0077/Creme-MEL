import { formatOrderNumber } from '../src/domain/order-number.ts'
import iconv from 'iconv-lite'
import { readFile } from 'node:fs/promises'
import { decode } from 'fast-png'
import type { AgentConfig, PrintJob } from './contracts.ts'

export interface Row {
  text: string
  center?: boolean
  bold?: boolean
  large?: boolean
}
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const localTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  dateStyle: 'short',
  timeStyle: 'short',
})
// Every byte of printer control comes from the adapter, including all line feeds.
export function safeText(value: string) {
  return value
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}
function wrap(value: string, width: number): string[] {
  const out: string[] = []
  let current = ''
  for (let word of safeText(value).split(' ')) {
    if (current && current.length + 1 + word.length > width) {
      out.push(current)
      current = ''
    }
    while (word.length > width) {
      out.push(word.slice(0, width))
      word = word.slice(width)
    }
    current = current ? current + ' ' + word : word
  }
  if (current || !out.length) out.push(current)
  return out
}
export function receiptRows(job: PrintJob): Row[] {
  const columns = job.printer.paperWidth === 58 ? 32 : 42
  const rows: Row[] = []
  const add = (value: string, style: Omit<Row, 'text'> = {}) => {
    for (const text of wrap(value, style.large ? Math.floor(columns / 2) : columns))
      rows.push({ text, ...style })
  }
  const rule = () => add('-'.repeat(columns))
  add('CREME & MEL', { bold: true, center: true })
  add('SORVETERIA E AÇAÍ', { center: true })
  if (job.printer.mode === 'simulator') add('SIMULAÇÃO', { center: true, bold: true })
  if (job.kind === 'test' || job.kind === 'sample')
    add('TESTE DE IMPRESSÃO', { bold: true, center: true })
  if (job.reprint) add('REIMPRESSÃO', { bold: true, center: true })
  rule()
  const order = job.order
  if (!order) {
    add(job.printer.name)
    add('Papel ' + job.printer.paperWidth + ' mm')
    add('Ç Ã Á É Í Ó Ú · AÇAÍ · R$ 0,00')
    return rows
  }
  const number = formatOrderNumber(order.number)
  add('PEDIDO #' + number, { bold: true, center: true })
  add(order.table.name.toLocaleUpperCase('pt-BR'), { bold: true, large: true, center: true })
  add(localTime.format(new Date(order.createdAt)), { center: true })
  rule()
  for (const item of order.items) {
    add(item.quantity + 'x ' + item.name.toLocaleUpperCase('pt-BR'), { bold: true })
    if (item.variant && item.variant !== 'Unidade') add(item.variant)
    for (const [key, names] of Object.entries(item.choices)) {
      const title =
        ({ flavor: 'Sabor', extras: 'Adicional', sides: 'Acompanhamento' } as Record<string, string>)[
          key
        ] ?? key
      for (const name of names) add(title + ': ' + name)
    }
    if (item.note) add('OBS: ' + item.note, { bold: true })
    add(currency.format(item.totalCents / 100))
    add('')
  }
  if (order.note) {
    rule()
    add('OBSERVAÇÃO DO PEDIDO', { bold: true })
    add(order.note)
  }
  rule()
  add('TOTAL ' + currency.format(order.total / 100), { bold: true })
  add('Pedido #' + number, { center: true })
  return rows
}
const esc = (...bytes: number[]) => Buffer.from(bytes)
async function logoRaster(): Promise<Buffer> {
  const image = decode(await readFile(new URL('../public/images/favicon.png', import.meta.url)))
  if (image.depth !== 8 || image.palette || image.width > 256 || image.height > 256)
    throw Error('O logo monocromático requer PNG de 8 bits com até 256 px.')
  const stride = Math.ceil(image.width / 8)
  const pixels = Buffer.alloc(stride * image.height)
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * image.channels
      const rgb =
        image.channels < 3
          ? image.data[i]
          : image.data[i] * 0.299 + image.data[i + 1] * 0.587 + image.data[i + 2] * 0.114
      const alpha =
        image.channels === 2 || image.channels === 4 ? image.data[i + image.channels - 1] / 255 : 1
      if (rgb * alpha + 255 * (1 - alpha) < 150) pixels[y * stride + (x >> 3)] |= 0x80 >> x % 8
    }
  return Buffer.concat([
    esc(0x1d, 0x76, 0x30, 0, stride & 255, stride >> 8, image.height & 255, image.height >> 8),
    pixels,
  ])
}
export async function escpos(job: PrintJob, device: NonNullable<AgentConfig['physical']>) {
  const bytes: Buffer[] = [esc(27, 64)]
  if (device.codeTable !== undefined) bytes.push(esc(27, 116, device.codeTable))
  if (device.printLogo) bytes.push(esc(27, 97, 1), await logoRaster(), esc(10))
  for (const line of receiptRows(job)) {
    let text = safeText(line.text)
    if (device.codePage === 'ascii')
      text = text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[^\x20-\x7e]/g, ' ')
    bytes.push(
      esc(27, 97, Number(!!line.center), 27, 69, Number(!!line.bold), 29, 33, line.large ? 17 : 0),
      iconv.encode(text, device.codePage),
      esc(10),
    )
  }
  bytes.push(esc(29, 33, 0, 27, 69, 0, 27, 97, 0, 10, 10, 10))
  if (device.allowCut && job.printer.cut) bytes.push(esc(29, 86, 0))
  return Buffer.concat(bytes)
}
