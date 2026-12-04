import { api } from '../../admin/api'
import type { AdminCategory, AdminProduct } from '../../admin/types'
import { getProductGallery } from '../../data/images'

export interface PrintCatalog {
  revision: number
  brand: string
  logo: string
  categories: AdminCategory[]
  products: AdminProduct[]
}

export interface PrintSelection {
  excludedCategories: string[]
  excludedProducts: string[]
  categoryOrder: string[]
  productOrder: string[]
  featured: string[]
  includeUnavailable: boolean
}

export interface PrintCategory {
  id: string
  name: string
  products: AdminProduct[]
}

export const defaultSelection: PrintSelection = {
  excludedCategories: [], excludedProducts: [], categoryOrder: [], productOrder: [],
  featured: [], includeUnavailable: false,
}

export async function loadPrintCatalog(): Promise<PrintCatalog> {
  const catalog = await api<PrintCatalog>('print-menu')
  return {
    ...catalog,
    products: catalog.products.map(product => {
      if (product.imageUrl) return product
      const [primary, ...other] = getProductGallery(product.slug || product.id)
      if (!primary) return product
      return { ...product, imageUrl: primary.src, imageAlt: primary.alt,
        gallery: [...new Set([...(product.gallery ?? []), ...other.map(photo => photo.src)])] }
    }),
  }
}

export function inDocumentOrder<T extends { id: string; order: number }>(items: T[], order: string[]) {
  const positions = new Map(order.map((id, index) => [id, index]))
  return [...items].sort((a, b) =>
    (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length) || a.order - b.order)
}

export function selectPrintCategories(catalog: PrintCatalog, selection: PrintSelection): PrintCategory[] {
  const excludedCategories = new Set(selection.excludedCategories)
  const excludedProducts = new Set(selection.excludedProducts)
  const grouped = new Map<string, AdminProduct[]>()
  for (const product of catalog.products) {
    if (product.status !== 'active' || excludedProducts.has(product.id) || (!product.available && !selection.includeUnavailable)) continue
    const products = grouped.get(product.category) || []
    products.push(product)
    grouped.set(product.category, products)
  }
  return inDocumentOrder(catalog.categories, selection.categoryOrder)
    .filter(category => category.status === 'active' && !excludedCategories.has(category.id) && grouped.has(category.id))
    .map(({ id, name }) => ({ id, name, products: inDocumentOrder(grouped.get(id)!, selection.productOrder) }))
}
