import type { FulfillmentMode } from '../services/checkout'
import type { OptionGroup, Variant } from '../domain/types'
import type { ImageFrame, ProductImageFrames } from '../domain/home'

export type Status = 'active' | 'inactive' | 'archived'
export type Role = 'owner' | 'operator'
export type OrderStatus = 'em_preparacao' | 'finalizado' | 'cancelado'
export interface AdminUser {
  id: string
  username: string
  role: Role
  active?: boolean
}
export interface AdminProduct {
  id: string
  slug?: string
  category: string
  name: string
  description: string
  ingredients: string[]
  variants: Variant[]
  groups: OptionGroup[]
  status: Status
  order: number
  available: boolean
  featured?: number
  imageUrl?: string
  imageAlt?: string
  gallery?: string[]
  imageFrames?: ProductImageFrames | null
  updatedAt?: string
  section?: string
  minQuantity: number
  maxQuantity: number
}
export interface AdminCategory {
  id: string
  name: string
  description: string
  icon: string
  imageUrl: string
  imageFrame?: ImageFrame | null
  order: number
  status: Status
}
export interface TableRecord {
  id: string
  number: number
  name: string
  note: string
  status: Status
  token: string
}
export interface Item {
  id: string
  description: string
  choiceLabels?: Record<string, string>
  productId: string
  name: string
  variant: string
  quantity: number
  unitCents: number
  totalCents: number
  choices: Record<string, string[]>
  note: string
  category: string
  categoryName?: string
}
export interface AdminOrder {
  sequence: number
  id: string
  number: number
  table: Pick<TableRecord, 'id' | 'name' | 'number'>
  status: OrderStatus
  cancellationReasonPublic: string | null
  printStatus: string
  createdAt: string
  note: string
  total: number
  items: Item[]
  history: { status: keyof typeof historyLabels; createdAt: string; actor: string; reason: string }[]
}
export interface Settings {
  tableOrderingEnabled: boolean
  defaultFulfillmentMode: FulfillmentMode
  guestHistoryHours: number
  name: string
  about: string
  logoUrl: string
  receiving: 'open' | 'paused' | 'closed'
  message: string
  hours: string
  weeklyHours: import('./BusinessSettings').Week | null
  consultationNotices: import('./BusinessSettings').Notices
  publicUrl: string
  maxQuantity: number
  maxLines: number
  maxNote: number
  ordersPerMinute: number
  tracking: boolean
  alertSound: boolean
  estimatedMinutes: number | null
  orderAutoFinalize: { enabled: boolean; minutes: number }
  uploadMaxBytes: number
  qrTemplate: 'classic' | 'compact'
  qrColor: string
  qrMessage: string
  qrSizeMm: number
  qrBleedMm: number
}
export interface Agent {
  id: string
  name: string
  active: boolean
  lastSeen: string | null
  state: string
  details: string
}
export interface PrintJob {
  id: string
  kind: string
  status: string
  createdAt: string
  orderNumber: number | null
  message: string
  reprint: boolean
}
export interface Printer {
  name: string
  mode: 'simulator' | 'network' | 'windows'
  host: string
  port: number
  queue?: string
  queueName?: string
  paperWidth: 58 | 80
  copies: number
  cut: boolean
  pollSeconds: number
}
export interface Printing {
  printer: Printer
  agents: Agent[]
  jobs: PrintJob[]
  pendingCount: number
  lastPrinted: { orderNumber: number; status: string } | null
  attempts?: { id: string; jobId: string; status: string; updatedAt: string; message: string }[]
}
export interface AuditEntry {
  id: string
  actor: string
  action: string
  target: string
  createdAt: string
}
export interface DashboardSummary {
  day: string
  last24Hours: number
  summary: {
    orders: number
    units: number
    preparing: number
    completed: number
    cancelled: number
    total: number
    completedTotal: number
    cancelledTotal: number
  }
  products: { id: string; name: string; units: number; total: number }[]
  refreshInMs: number
}
export const labelStatus: Record<Status, string> = {
  active: 'Ativo',
  inactive: 'Inativo',
  archived: 'Arquivado',
}
export const labelOrder: Record<OrderStatus, string> = {
  em_preparacao: 'Em preparação',
  finalizado: 'Finalizado',
  cancelado: 'Cancelado',
}
export const historyLabels = { ...labelOrder, novo: 'Novo', confirmado: 'Confirmado', pronto: 'Pronto' }
export const printLabels: Record<string, string> = {
  pending: 'Pendente',
  cancelled: 'Cancelado',
  reserved: 'Reservado',
  sending: 'Enviando',
  sent: 'Enviado ao dispositivo',
  sent_to_device: 'Enviado ao dispositivo',
  confirmed: 'Confirmado pelo dispositivo',
  device_confirmed: 'Confirmado pelo dispositivo',
  simulated: 'Simulação concluída',
  failed: 'Falhou',
  uncertain: 'Resultado incerto',
  reprint_requested: 'Reimpressão solicitada',
  queued: 'Pendente',
  online: 'Conectado',
  offline: 'Desconectado',
  idle: 'Em espera',
  healthy: 'Disponível',
  ready: 'Disponível',
  busy: 'Em processamento',
}
export const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)
export function dateTime(value?: string | null) {
  if (!value) return 'Sem registro'
  const instant = new Date(value)
  return Number.isNaN(instant.valueOf())
    ? 'Data indisponível'
    : instant.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
}
export const numValue = (value: string) => (value === '' ? 0 : Number(value))
export function priceToCents(value: string) {
  const text = value.trim().replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(text))
    throw Error('Informe um preço positivo ou zero, com até duas casas decimais.')
  const [whole, fraction = ''] = text.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) throw Error('O valor informado é muito alto.')
  return cents
}
export const decimal = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
