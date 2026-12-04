import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { catalog, categories } from '../data/catalog'
import {
  initialSelection,
  lineKey,
  registerCatalog,
  restoreLines,
  searchProducts,
  selectionFor,
  subtotal,
  unitPrice,
} from '../domain/menu'
import { money, type CartLine } from '../domain/types'
import { demoOrders } from '../services/orders'
import { CART_KEY, useCart } from '../store/cart'

const get = (name: string) => catalog.find((p) => p.name === name)!
const bowl = get('Açaí Tropical')
const base: CartLine = {
  productId: bowl.id,
  variant: '400 ml',
  choices: { extras: ['Granola', 'Mel'] },
  note: '',
  quantity: 2,
}
beforeEach(() => registerCatalog(catalog))
afterEach(() => useCart.getState().clear())

describe('Catálogo comercial', () => {
  it('mantém todos os registros e as categorias da ficha de transcrição', () => {
    expect(categories.map((c) => catalog.filter((p) => p.category === c.id).length)).toEqual([
      3, 8, 6, 2, 10, 6, 1, 4, 1, 1, 2,
    ])
    expect(new Set(catalog.map((p) => p.id)).size).toBe(44)
    expect(catalog.every((p) => p.variants.every((v) => Number.isInteger(v.cents) && v.cents > 0))).toBe(
      true,
    )
  })
  it('confere todas as tabelas de preços contra as cinco páginas', () => {
    expect(catalog.map((p) => p.variants.map((v) => v.cents))).toEqual([
      [900, 1000, 1200, 1600, 1800, 2000],
      [900],
      [1300],
      [1900, 2300, 2600],
      [2000, 2400, 2700],
      [1900, 2300, 2600],
      [1900, 2300, 2600],
      [1900, 2300, 2600],
      [2000, 2400, 2700],
      [1900, 2300, 2600],
      [1900, 2300, 2600],
      [2000, 2200],
      [2200, 2500],
      [2500, 2800],
      [2300, 2500],
      [2500, 2800],
      [2800, 3100],
      [1600, 1900, 2200],
      [4000, 6000, 7500],
      [700],
      [1000],
      [1100],
      [1500],
      [1500],
      [1300],
      [1600],
      [1600],
      [1500],
      [2690],
      [1800],
      [1800],
      [1800],
      [1800],
      [1800],
      [1800],
      [1600, 1900, 2100, 2800],
      [1800, 2100, 2300, 3100],
      [2200, 2700],
      [2200, 2700],
      [2200, 2700],
      [1800],
      [1800, 2300],
      [2000],
      [1800, 2100, 2300],
    ])
    expect(get('Barca de Açaí').variants.map((v) => v.label)).toEqual(['600 ml', '1 kg', '1,5 kg'])
    expect(
      [get('Milk-Shake Tradicional'), get('Milk-Shake Especial'), get('Shake Mix')].map(
        (p) => p.groups[0].options.length,
      ),
    ).toEqual([22, 12, 10])
    expect(get('Açaí Zero Açúcar').ingredients).toContain('mel')
    expect(
      catalog
        .filter((p) => p.category !== 'tigelas')
        .some((p) =>
          p.groups.some((g) => g.id === 'extras' && g.options.some((o) => o.name === 'Paçoca')),
        ),
    ).toBe(false)
  })
  it('encontra nomes, categorias, sabores e ingredientes sem diferenciar acentos', () => {
    for (const term of ['tRoPicAl', 'tigela', 'GRANOlA', 'acai'])
      expect(searchProducts(catalog, term)).toContain(bowl)
    expect(searchProducts(catalog, 'vinho maracuja')).toContain(get('Milk-Shake Tradicional'))
    expect(searchProducts(catalog, 'inexistente')).toEqual([])
  })
})
describe('Personalização e centavos', () => {
  it('formata decimais em reais', () => expect(money(2690).replace(/\s/g, ' ')).toBe('R$ 26,90'))
  it('não presume tamanho nem sabor e rejeita variantes inválidas', () => {
    const product = get('Milk-Shake Tradicional')
    const empty = initialSelection(product)
    expect(empty.variant).toBe('')
    expect(selectionFor(product).safeParse({ ...empty, variant: '300 ml' }).success).toBe(false)
    expect(
      selectionFor(product).safeParse({ ...empty, variant: '900 ml', choices: { flavor: ['Morango'] } })
        .success,
    ).toBe(false)
    expect(
      selectionFor(product).safeParse({ ...empty, variant: '300 ml', choices: { flavor: ['Morango'] } })
        .success,
    ).toBe(true)
  })
  it('calcula adicionais e quantidade uma só vez e admite até quatro acompanhamentos incluídos', () => {
    expect(unitPrice(bowl, base)).toBe(2600)
    expect(subtotal([base])).toBe(5200)
    const yogurt = get('Iogurte Natural')
    const sides = yogurt.groups[0].options.slice(0, 4).map((o) => o.name)
    const choice = { variant: '300 ml', quantity: 1, note: '', choices: { sides } }
    expect(selectionFor(yogurt).safeParse(choice).success).toBe(true)
    expect(unitPrice(yogurt, choice)).toBe(1800)
    expect(
      selectionFor(yogurt).safeParse({ ...choice, choices: { sides: [...sides, 'Geleia de morango'] } })
        .success,
    ).toBe(false)
    expect(selectionFor(yogurt).safeParse({ ...choice, choices: { sides: [] } }).success).toBe(true)
  })
  it('rejeita quantidade, complemento e observação inválidos', () => {
    for (const change of [
      { quantity: -1 },
      { quantity: 100 },
      { quantity: 1.5 },
      { note: 'a'.repeat(241) },
      { choices: { extras: ['Mel', 'Mel'] } },
      { choices: { extras: ['Inexistente'] } },
    ])
      expect(selectionFor(bowl).safeParse({ ...base, ...change }).success).toBe(false)
  })
})
describe('Carrinho e revisão', () => {
  it('agrupa combinações idênticas, distingue tamanho, observação e extras', () => {
    const state = useCart.getState()
    state.save(base)
    const equivalent = { ...base, choices: { extras: ['Mel', 'Granola'] } }
    expect(lineKey(base)).toBe(lineKey(equivalent))
    state.save(equivalent)
    state.save({ ...base, variant: '500 ml' })
    state.save({ ...base, note: 'Separar' })
    state.save({ ...base, choices: {} })
    expect(useCart.getState().lines.map((l) => l.quantity)).toEqual([4, 2, 2, 2])
  })
  it('mantém o carrinho coerente ao editar, excluir ou atingir o limite', () => {
    const state = useCart.getState()
    state.save(base)
    const other = { ...base, note: 'Separar' }
    state.save(other)
    state.save({ ...other, note: '' }, lineKey(other))
    expect(useCart.getState().lines).toHaveLength(1)
    expect(useCart.getState().lines[0].quantity).toBe(4)
    expect(state.save({ ...base, quantity: 99 })).toBe(false)
    state.changeQuantity(lineKey(base), 0)
    expect(useCart.getState().lines[0].quantity).toBe(4)
    state.remove(lineKey(base))
    expect(useCart.getState().lines).toEqual([])
  })
  it('restaura entradas válidas e descarta dados ilegíveis, desatualizados e corrompidos', () => {
    useCart.getState().save(base)
    expect(restoreLines(localStorage.getItem(CART_KEY))).toEqual([base])
    expect(
      restoreLines(
        JSON.stringify({
          version: 1,
          lines: [null, { ...base, productId: 'removido' }, { ...base, quantity: 100 }, base],
        }),
      ),
    ).toEqual([base])
    expect(restoreLines('{')).toEqual([])
  })
  it('gera instantâneo local com valores e configurações', async () => {
    const order = await demoOrders.submit([base])
    expect(order.status).toBe('demonstracao')
    expect(order.total).toBe(5200)
    expect(order.items[0]).toMatchObject({ name: 'Açaí Tropical', quantity: 2, unitCents: 2600 })
    expect(order.items[0].addons).toHaveLength(2)
    await expect(demoOrders.submit([])).rejects.toThrow()
  })
})
