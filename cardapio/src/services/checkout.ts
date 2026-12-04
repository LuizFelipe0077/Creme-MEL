import type { CartLine } from '../domain/types'
import { fetchMenu, MenuRequestError, type Table } from './catalog'

export type FulfillmentMode = 'COUNTER_PICKUP' | 'TABLE_DELIVERY'

export interface OrderSummary {
  id: string
  number: number | string
  version: number
  unread: boolean
  status: 'em_preparacao' | 'finalizado' | 'cancelado'
  fulfillmentMode: FulfillmentMode
  cancellationReasonPublic: string | null
  total: number
  createdAt: string
  table?: Table
}
export interface Receipt {
  order: OrderSummary
  trackingToken: string
}
export type PricedLine = CartLine & { expectedUnitCents: number }
const transient = new Map<string, string>()
function read(key: string) {
  try {
    return sessionStorage.getItem(key) ?? transient.get(key)
  } catch {
    return transient.get(key)
  }
}
function write(key: string, value: string) {
  transient.set(key, value)
  try {
    sessionStorage.setItem(key, value)
  } catch {
    /* Also retained in memory. */
  }
}
export function ensureGuest() {
  const start = () => fetchMenu<{ serverTime: number }>('/api/guest-session', { method: 'POST' })
  return navigator.locks ? navigator.locks.request('creme-mel-guest', start) : start()
}
export function hadOrder() {
  try {
    return localStorage.getItem('creme-mel.had-order') === '1'
  } catch {
    return false
  }
}
export async function sendOrder(
  tableToken: string,
  lines: PricedLine[],
  note: string,
): Promise<Receipt> {
  const storageKey = 'creme-mel.pending.' + tableToken
  const fingerprint = JSON.stringify([lines, note])
  let previous: { fingerprint: string; key: string } | undefined
  try {
    previous = JSON.parse(read(storageKey) || 'null')
  } catch {
    /* Interrupted or obsolete entry. */
  }
  const { serverTime } = await ensureGuest()
  const key =
    previous?.fingerprint === fingerprint
      ? previous.key
      : `cm24_${serverTime}_` + Array.from(crypto.getRandomValues(new Uint8Array(24)), (value) =>
          value.toString(16).padStart(2, '0'),
        ).join('')
  write(storageKey, JSON.stringify({ fingerprint, key }))
  const receipt = await fetchMenu<Receipt>('/api/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tableToken, idempotencyKey: key, lines, note }),
  }).catch((error) => {
    if (error instanceof MenuRequestError && error.code === 'IDEMPOTENCY_CONFLICT') {
      write(storageKey, '')
      throw new MenuRequestError('Confira a tentativa anterior com a equipe antes de enviar um novo pedido.', error.code, error.status)
    }
    throw error
  })
  if (typeof receipt?.order?.id !== 'string' || !Number.isInteger(receipt.order.total) || typeof receipt.trackingToken !== 'string')
    throw new MenuRequestError('Confira a confirmação do pedido antes de tentar novamente.', 'INVALID_RECEIPT', 502)
  try {
    localStorage.setItem('creme-mel.had-order', '1')
  } catch {
    /* Cookie remains authoritative. */
  }
  write(storageKey, '')
  notifyOrderTabs()
  return receipt
}
export const orderLabels: Record<string, string> = {
  em_preparacao: 'Em andamento',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado',
}

// Other tabs revalidate with their own session cookie. No order data is broadcast.
export function notifyOrderTabs() {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel('creme-mel-order-updates')
  channel.postMessage('refresh')
  channel.close()
}

export function deliveryMessage(mode: FulfillmentMode, tableName?: string, compact = false) {
  if (mode === 'COUNTER_PICKUP') return 'Retire no balcão.'
  const namedTable = tableName && /^Mesa\b/i.test(tableName)
  if (compact) return 'Entrega na ' + (namedTable ? tableName : 'mesa') + '.'
  const destination = namedTable ? 'a ' + tableName : tableName ? 'sua mesa, ' + tableName : 'sua mesa'
  return 'Nossa equipe levará o pedido até ' + destination + '.'
}
