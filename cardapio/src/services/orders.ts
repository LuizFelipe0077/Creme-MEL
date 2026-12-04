import { productById, selectionFor, unitPrice } from '../domain/menu'
import type { CartLine } from '../domain/types'

type OrderStatus =
  | 'demonstracao'
  | 'em_preparacao'
  | 'finalizado'
  | 'cancelado'
export interface OrderItem {
  productId: string
  name: string
  variant: string
  flavor?: string
  addons: { name: string; cents: number }[]
  sides: string[]
  selections: string[]
  note: string
  quantity: number
  unitCents: number
  totalCents: number
}
export interface Order {
  id: string
  customerId: string | null
  createdAt: string
  channel: 'cardapio-digital'
  items: OrderItem[]
  subtotal: number
  total: number
  note: string
  fulfillment: 'retirada' | 'entrega' | null
  status: OrderStatus
  paymentStatus: 'pendente' | 'pago' | null
}
export interface OrderService {
  submit(lines: CartLine[]): Promise<Order>
}
export interface CartReview {
  items: OrderItem[]
  total: number
}
export function buildReview(lines: CartLine[]): CartReview {
  if (!lines.length) throw Error('Adicione um produto para revisar seu pedido.')
  const items = lines.map((line) => {
    const product = productById.get(line.productId)
    if (!product || !selectionFor(product).safeParse(line).success)
      throw Error('Revise os itens do carrinho.')
    const unitCents = unitPrice(product, line)
    const addons =
      product.groups
        .find((g) => g.id === 'extras')
        ?.options.filter((o) => line.choices.extras?.includes(o.name)) ?? []
    return {
      productId: product.id,
      name: product.name,
      variant: line.variant,
      flavor: line.choices.flavor?.[0],
      addons,
      sides: [...(line.choices.sides ?? [])],
      selections: product.groups.flatMap((g) => line.choices[g.id] || []),
      note: line.note,
      quantity: line.quantity,
      unitCents,
      totalCents: unitCents * line.quantity,
    }
  })
  const total = items.reduce((sum, item) => sum + item.totalCents, 0)
  return { items, total }
}
export const demoOrders: OrderService = {
  async submit(lines) {
    const { items, total } = buildReview(lines)
    return {
      id: 'demo-' + (crypto.randomUUID?.() ?? Date.now().toString(36)),
      createdAt: new Date().toISOString(),
      customerId: null,
      channel: 'cardapio-digital',
      items,
      subtotal: total,
      total,
      status: 'demonstracao',
      note: '',
      fulfillment: null,
      paymentStatus: null,
    }
  },
}
