import { z } from 'zod'
import { categories } from '../data/catalog'
import { normalize, type CartLine, type Category, type Product, type Selection } from './types'

export const MAX_NOTE = 240
export const productById = new Map<string, Product>()
const categoryById = new Map(categories.map((category) => [category.id, category]))
let currentNoteLimit = MAX_NOTE
export function registerCatalog(
  products: Product[],
  entries: Category[] = categories,
  noteLimit = MAX_NOTE,
) {
  currentNoteLimit = noteLimit
  categoryById.clear()
  for (const category of entries) categoryById.set(category.id, category)
  productById.clear()
  for (const product of products) productById.set(product.id, product)
}
export const categoryName = (product: Product) =>
  categoryById.get(product.category)?.name ?? 'Cardápio'
export const description = (product: Product) =>
  product.description || (product.ingredients.length ? product.ingredients.join(', ') + '.' : '')
export const initialSelection = (product: Product): Selection => ({
  variant: product.variants.length === 1 ? product.variants[0].label : '',
  choices: {},
  quantity: product.minQuantity,
  note: '',
})
export function unitPrice(product: Product, selection: Selection) {
  const variant = product.variants.find((v) => v.label === selection.variant)
  if (!variant) return 0
  return product.groups.reduce((sum, group) => {
    const names = selection.choices[group.id] ?? []
    return (
      sum +
      group.options.filter((option) => names.includes(option.name)).reduce((a, b) => a + b.cents, 0)
    )
  }, variant.cents)
}
export const lineTotal = (line: CartLine) =>
  unitPrice(productById.get(line.productId)!, line) * line.quantity
export const subtotal = (lines: CartLine[]) => lines.reduce((sum, line) => sum + lineTotal(line), 0)
export const selectionSchema = z.object({
  variant: z.string(),
  choices: z.record(z.string(), z.array(z.string())),
  note: z.string().max(500),
  quantity: z.number().int(),
})
export function selectionFor(product: Product) {
  return selectionSchema.superRefine((value, ctx) => {
    function report(path: string[], message: string) {
      ctx.addIssue({ code: 'custom', path, message })
    }
    if (value.note.length > currentNoteLimit)
      report(['note'], 'Reduza a observação para ' + currentNoteLimit + ' caracteres.')
    if (!product.available) report(['variant'], 'Este produto está indisponível.')
    if (!product.variants.some((v) => v.label === value.variant))
      report(['variant'], 'Escolha um tamanho.')
    if (value.quantity < product.minQuantity || value.quantity > product.maxQuantity)
      report(['quantity'], 'Revise a quantidade.')
    if (Object.keys(value.choices).some((key) => !product.groups.some((g) => g.id === key)))
      report(['choices'], 'Revise as opções.')
    for (const group of product.groups) {
      const selected = value.choices[group.id] ?? []
      if (selected.length < group.min)
        report(
          ['choices', group.id],
          group.id === 'flavor' ? 'Escolha um sabor.' : 'Complete a seleção.',
        )
      if (
        selected.length > group.max ||
        new Set(selected).size !== selected.length ||
        selected.some((n) => !group.options.some((o) => o.name === n))
      ) {
        report(['choices', group.id], 'Revise as opções selecionadas.')
      }
    }
  })
}
export function lineKey(line: CartLine) {
  const choices = Object.entries(line.choices)
    .filter(([, names]) => names.length)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, names]) => [id, [...names].sort()])
  return JSON.stringify([line.productId, line.variant, choices, line.note.trim()])
}
export function restoreLines(raw: string | null): CartLine[] {
  if (!raw) return []
  try {
    const saved = JSON.parse(raw)
    if (saved?.version !== 1 || !Array.isArray(saved.lines)) return []
    const result: CartLine[] = []
    for (const row of saved.lines) {
      const product = productById.get(row?.productId)
      if (!product) continue
      const valid = selectionFor(product).safeParse(row)
      if (valid.success) {
        const line = { productId: product.id, ...valid.data }
        const existing = result.find((l) => lineKey(l) === lineKey(line))
        if (existing)
          existing.quantity = Math.min(existing.quantity + line.quantity, product.maxQuantity)
        else result.push(line)
      }
    }
    return result
  } catch {
    return []
  }
}
export function searchProducts(products: Product[], query: string) {
  const terms = normalize(query).split(/\s+/).filter(Boolean)
  return products.filter((product) => {
    const fields = [
      product.name,
      categoryName(product),
      product.section ?? '',
      description(product),
      ...product.groups.flatMap((group) => group.options.map((o) => o.name)),
    ]
    const text = normalize(fields.join(' '))
    return terms.every((term) => text.includes(term))
  })
}
