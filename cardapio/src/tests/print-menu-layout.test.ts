import { describe, expect, it } from 'vitest'
import type { AdminProduct } from '../admin/types'
import { composeMenu, DEFAULT_LAYOUT, type DrawItem, type LayoutOptions, type MenuSection } from '../features/print-menu/layout'
import { measureText } from '../features/print-menu/metrics'

function product(id: string, changes: Partial<AdminProduct> = {}): AdminProduct {
  return {
    id, category: 'tigelas', name: 'Açaí com morango ' + id, status: 'active', available: true,
    order: 0, description: 'Polpa de açaí e morangos.', ingredients: ['açaí', 'morango'],
    variants: [{ label: 'Pequeno', cents: 951 }, { label: 'Grande', cents: 1349 }],
    groups: [], minQuantity: 1, maxQuantity: 4, imageUrl: '/photos/' + id + '.webp', ...changes,
  }
}
const section = (...products: AdminProduct[]): MenuSection => ({ id: 'tigelas', name: 'Tigelas', products })
const texts = (items: DrawItem[]) => items.filter(item => item.type === 'text')
const templates = ['editorial', 'classic', 'photo'] as const

describe('motor de composição do cardápio físico', () => {
  it('respeita as dimensões de corte e a área segura em todos os formatos, orientações e modelos', () => {
    const papers = { A5: [148, 210], A4: [210, 297], A3: [297, 420] }
    for (const format of ['A5', 'A4', 'A3'] as const) {
      for (const orientation of ['portrait', 'landscape'] as const) for (const template of templates) {
        const options: LayoutOptions = {
          ...DEFAULT_LAYOUT, format, orientation, template, margin: 18, fontSize: 14,
          coverPhoto: '/photos/capa.webp', coverText: 'Café, sorvete e açaí.',
        }
        const { pages, errors } = composeMenu([section(product('um'), product('dois'))], options)
        expect(errors).toEqual([])
        expect(pages.length).toBeGreaterThanOrEqual(2)
        const [short, long] = papers[format].map(n => n * 72 / 25.4)
        const margin = options.margin * 72 / 25.4
        for (const page of pages) {
          expect(page.width).toBeCloseTo(orientation === 'portrait' ? short : long)
          expect(page.height).toBeCloseTo(orientation === 'portrait' ? long : short)
          for (const i of page.items) {
            if (i.type !== 'image' && i.type !== 'text') continue
            expect(i.x).toBeGreaterThanOrEqual(margin - .01)
            const isText = i.type === 'text'
            const width = isText ? measureText(i.text, i.font, i.size) : i.width
            expect(i.x + width).toBeLessThanOrEqual(page.width - margin + .01)
            expect(i.y - (isText ? i.size : 0)).toBeGreaterThanOrEqual(margin - .01)
            expect(i.y + (isText ? i.size * .21 : i.height)).toBeLessThanOrEqual(page.height - margin + .01)
          }
        }
      }
    }
  })

  it('conserva as variantes e limites, diferencia adicionais pagos e incluídos, e não altera o catálogo', () => {
    const item = product('especial', {
      groups: [
        { id: 'sabores', label: 'Sabores', min: 1, max: 1, options: [{ name: 'Manga', cents: 0 }, { name: 'Pitanga', cents: 0 }] },
        { id: 'extras', label: 'Adicionais', min: 0, max: 2, options: [{ name: 'Mel', cents: 0 }, { name: 'Paçoca', cents: 305 }] },
      ],
    })
    const sections = [section(item)]
    const original = JSON.stringify(sections)
    for (const template of templates) {
      const { pages, errors } = composeMenu(sections, { ...DEFAULT_LAYOUT, cover: false, template, description: 'full' })
      expect(errors).toEqual([])
      const draws = pages.flatMap(page => texts(page.items))
      for (const [label, amount] of [['Pequeno', '9,51'], ['Grande', '13,49']]) {
        const row = draws.find(draw => draw.text === label)!
        const value = draws.find(draw => draw.text.endsWith(amount))!
        expect(value.y).toBe(row.y)
        expect(value.x).toBeGreaterThan(row.x + measureText(row.text, row.font, row.size))
      }
      const all = draws.map(draw => draw.text.replaceAll('\u00a0', ' ')).join(' ')
      expect(all).toContain('Ingredientes: açaí, morango')
      expect(all).toContain('Escolha 1 · Sem acréscimo')
      expect(all).toContain('Até 2 escolhas')
      expect(all.match(/Manga/g)).toHaveLength(1)
      expect(all).toContain('Pitanga')
      expect(all).toContain('Mel (incluído)')
      expect(all).toContain('Paçoca (+R$ 3,05)')
    }
    expect(JSON.stringify(sections)).toBe(original)
  })

  it('mantém a primeira linha de produto junto ao título de categoria, sem páginas vazias', () => {
    const sections = Array.from({ length: 19 }, (_, i) => ({
      id: 'c' + i, name: 'Categoria ' + i, products: [
        product(String(i), { name: 'Picolé ' + i, description: 'Chocolate e amendoim. '.repeat(i % 5) }),
      ],
    }))
    const { pages, errors } = composeMenu(sections, {
      ...DEFAULT_LAYOUT, template: 'photo', format: 'A5', cover: false, description: 'full',
    })
    expect(errors).toEqual([])
    expect(pages.length).toBeGreaterThan(3)
    const productNames = pages.flatMap(page => texts(page.items)).filter(draw => /^Picolé /.test(draw.text))
    expect(productNames).toHaveLength(sections.length)
    for (const page of pages) {
      const content = texts(page.items)
      expect(content.some(item => /^Picolé |continuação/.test(item.text))).toBe(true)
      for (const category of content.filter(item => item.text.startsWith('Categoria '))) {
        expect(content.some(item => item.text === category.text.replace('Categoria ', 'Picolé ') && item.y > category.y)).toBe(true)
      }
    }
  })

  it('divide produtos muito extensos com identificação da continuação e preserva todos os valores', () => {
    const variants = Array.from({ length: 90 }, (_, index) => ({ label: 'Tamanho ' + index, cents: 1000 + index }))
    const item = product('volumoso', { variants, name: 'Creme de amêndoas e chocolate', description: 'Á É Í Ó Ú Ã Ç '.repeat(75) })
    const { pages, errors } = composeMenu([section(item)], {
      ...DEFAULT_LAYOUT, cover: false, format: 'A5', margin: 18, description: 'full', photos: false,
    })
    expect(errors).toEqual([])
    expect(pages.length).toBeGreaterThan(2)
    for (const page of pages.slice(1)) expect(texts(page.items).map(i => i.text).join(' ')).toContain('(continuação)')
    for (const { label, cents } of variants) {
      const page = pages.find(sheet => texts(sheet.items).some(row => row.text === label))!
      const entries = texts(page.items)
      const labelRow = entries.find(row => row.text === label)!
      const amount = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)
      expect(entries.some(i => i.y === labelRow.y && i.text === amount)).toBe(true)
    }
  })

  it('separa a foto de capa da exibição de fotos dos produtos e omite categorias vazias', () => {
    const { pages, errors } = composeMenu([section(), section(product('um'))], {
      ...DEFAULT_LAYOUT, photos: false, coverPhoto: '/capa.webp', description: 'none',
    })
    expect(errors).toEqual([])
    expect(pages[0].items.some(i => i.type === 'image' && i.src === '/capa.webp')).toBe(true)
    expect(pages.slice(1).flatMap(p => p.items).some(i => i.type === 'image')).toBe(false)
    expect(texts(pages[1].items).filter(i => i.text === 'Tigelas')).toHaveLength(1)
    expect(texts(pages[1].items).map(i => i.text).join(' ')).not.toContain('Polpa')
  })

  it('bloqueia preço ausente ou inválido, seleção vazia e capa com texto além da área segura', () => {
    for (const variants of [[], [{ label: 'Unidade', cents: -1 }], [{ label: '', cents: 1200 }]]) {
      expect(composeMenu([section(product('x', { variants }))], DEFAULT_LAYOUT).errors[0]).toMatch(/preços/)
    }
    expect(composeMenu([section()], DEFAULT_LAYOUT).pages).toHaveLength(0)
    expect(composeMenu([section(product('x', { name: 'Açaí 🍨' }))], DEFAULT_LAYOUT).errors[0]).toMatch(/🍨/)
    expect(composeMenu([section(product('x'))], {
      ...DEFAULT_LAYOUT, format: 'A5', coverText: 'Muito texto na capa. '.repeat(500),
    }).errors[0]).toMatch(/capa/)
  })
})
