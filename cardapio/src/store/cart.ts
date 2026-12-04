import { create } from 'zustand'
import { lineKey, productById, registerCatalog, restoreLines, selectionFor } from '../domain/menu'
import type { CartLine, Category, Product } from '../domain/types'

export const CART_KEY = 'creme-mel.cart.v1'
let storageKey = CART_KEY
function readStorage(): CartLine[] {
  try {
    return restoreLines(
      localStorage.getItem(storageKey) ??
        (storageKey === CART_KEY + '.apresentacao' ? localStorage.getItem(CART_KEY) : null),
    )
  } catch {
    return []
  }
}
interface CartStore {
  lines: CartLine[]
  save: (line: CartLine, originalKey?: string) => boolean
  changeQuantity: (key: string, quantity: number) => void
  remove: (key: string) => void
  clear: () => void
}
export const useCart = create<CartStore>((set, get) => ({
  lines: [],
  save(line, originalKey) {
    const product = productById.get(line.productId)
    if (!product || !selectionFor(product).safeParse(line).success) return false
    const lines = get().lines
    const key = lineKey(line)
    const remaining = lines.filter((l) => lineKey(l) !== originalKey)
    const same = remaining.find((l) => lineKey(l) === key)
    const quantity = (same?.quantity ?? 0) + line.quantity
    if (quantity > product.maxQuantity) return false
    const updated = { ...line, note: line.note.trim(), quantity }
    if (same) set({ lines: remaining.map((l) => (lineKey(l) === key ? updated : l)) })
    else if (originalKey)
      set({ lines: lines.map((l) => (lineKey(l) === originalKey ? updated : l)) })
    else set({ lines: [...remaining, updated] })
    return true
  },
  changeQuantity(key, quantity) {
    const line = get().lines.find((l) => lineKey(l) === key)
    const product = line && productById.get(line.productId)
    if (
      !product ||
      !Number.isInteger(quantity) ||
      quantity < product.minQuantity ||
      quantity > product.maxQuantity
    )
      return
    set({ lines: get().lines.map((l) => (lineKey(l) === key ? { ...l, quantity } : l)) })
  },
  remove: (key) => set({ lines: get().lines.filter((l) => lineKey(l) !== key) }),
  clear: () => set({ lines: [] }),
}))
// The catalog adapter must resolve before persisted product IDs can be validated.
let activeScope: string | undefined
export function initializeCart(
  products: Product[],
  categories?: Category[],
  scope = '',
  noteLimit?: number,
) {
  registerCatalog(products, categories, noteLimit)
  storageKey = scope ? CART_KEY + '.' + scope : CART_KEY
  const sameScope = activeScope === scope
  activeScope = scope
  const current = sameScope
    ? restoreLines(JSON.stringify({ version: 1, lines: useCart.getState().lines }))
    : readStorage()
  useCart.setState({ lines: current })
}
useCart.subscribe(({ lines }) => {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ version: 1, lines }))
  } catch {
    /* Keep the cart in memory when storage is unavailable. */
  }
})
