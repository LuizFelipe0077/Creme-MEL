import { describe, it, expect } from 'vitest'
import type { AdminCategory, AdminProduct } from '../admin/types'
import { defaultSelection, selectPrintCategories, type PrintCatalog } from '../features/print-menu/catalog'

function category(id: string, order: number): AdminCategory {
  return { id, order, name: id, status: 'active', imageUrl: '', icon: '', description: '' }
}
function product(id: string, category: string, order: number): AdminProduct {
  return { id, name: id, category, order, status: 'active', available: true, description: '',
    ingredients: [], variants: [{label:'Unidade',cents:2281}], groups: [], minQuantity: 1, maxQuantity: 99 }
}
describe('seleção do cardápio impresso', () => {
  const catalog: PrintCatalog = { revision: 8, brand: 'Creme & Mel', logo: '', categories:
    [category('copos', 1), category('cafés', 0), category('vazia', 2)], products:
    [product('a', 'copos', 0), product('b', 'copos', 1), product('c', 'cafés', 0),
      {...product('d', 'copos', 2), available: false}, {...product('e', 'cafés', 1),status:'archived'}] }
  it('seleciona por padrão publicáveis na ordem cadastrada e omite seções vazias', () => {
    const groups = selectPrintCategories(catalog, defaultSelection)
    expect(groups.map(c => c.name)).toEqual(['cafés', 'copos'])
    expect(groups.flatMap(c => c.products.map(p => p.id))).toEqual(['c','a','b'])
  })
  it('reordena e exclui apenas no documento, preservando novos itens e preços', () => {
    const initial = structuredClone(catalog)
    const selection = {...defaultSelection, includeUnavailable: true, excludedProducts:['a'],
      categoryOrder:['copos','cafés'], productOrder:['d','b'], featured:['b']}
    const groups = selectPrintCategories(catalog, selection)
    expect(groups.flatMap(c => c.products.map(p => p.id))).toEqual(['d','b','c'])
    expect(catalog).toEqual(initial)
    const updated = {...catalog, products:[...catalog.products,product('novo', 'copos', 3)]}
    expect(selectPrintCategories(updated, selection)[0].products.at(-1)?.id).toBe('novo')
    expect(selectPrintCategories(updated, {...selection,excludedCategories:['copos']}).map(c => c.id)).toEqual(['cafés'])
  })
})
