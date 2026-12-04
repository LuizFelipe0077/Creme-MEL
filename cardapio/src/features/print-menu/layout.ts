import type { AdminProduct } from '../../admin/types'
import type { PrintCategory } from './catalog'
import { measureText, unsupportedGlyphs } from './metrics'

export type MenuSection = PrintCategory
export type FontRole = 'serif' | 'serifBold' | 'sans' | 'sansBold' | 'italic'
export type DrawItem =
  | { type: 'text'; x: number; y: number; text: string; size: number; font: FontRole; color: string }
  | { type: 'rect'; x: number; y: number; width: number; height: number; color: string }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: 'image'; src: string; label: string; x: number; y: number; width: number; height: number; fit: 'contain' | 'cover' }
export interface LayoutPage { width: number; height: number; background: string; items: DrawItem[] }
export interface LayoutOptions {
  template: 'editorial' | 'classic' | 'photo'
  format: 'A3' | 'A4' | 'A5'
  orientation: 'portrait' | 'landscape'
  cover: boolean
  coverPhoto: string
  coverText: string
  logo: string
  photos: boolean
  description: 'full' | 'short' | 'none'
  density: 'airy' | 'compact'
  fontSize: number
  margin: number
  highlights: string[]
}
export const DEFAULT_LAYOUT: LayoutOptions = {
  template: 'editorial', format: 'A4', orientation: 'portrait', cover: true,
  coverPhoto: '', coverText: '', logo: '/images/marca-cabecalho.webp', photos: true,
  description: 'short', density: 'airy', fontSize: 10, margin: 8, highlights: [],
}

const mm = 72 / 25.4
const formats = { A5: [148, 210], A4: [210, 297], A3: [297, 420] }
const plum = '#521B43', purple = '#742856', honey = '#B57A29', ink = '#352530'
const muted = '#665660', tint = '#F4E5E7', hairline = '#DECCD1'
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const price = (cents: number) => currency.format(cents / 100)
const validPrice = (n: number) => Number.isSafeInteger(n) && n >= 0

function text(x: number, y: number, value: string, size: number, font: FontRole, color: string): DrawItem {
  return { type: 'text', x, y, text: value, size, font, color }
}
function rect(x: number, y: number, width: number, height: number, color: string): DrawItem {
  return { type: 'rect', x, y, width, height, color }
}
function rule(x1: number, y: number, x2: number, color: string, width = 0.6): DrawItem {
  return { type: 'line', x1, y1: y, x2, y2: y, width, color }
}
function image(src: string, label: string, x: number, y: number, width: number, height: number, fit: 'contain' | 'cover' = 'contain'): DrawItem {
  return { type: 'image', src, label, x, y, width, height, fit }
}

function wrap(value: string, width: number, size: number, font: FontRole): string[] {
  const lines: string[] = []
  for (const paragraph of value.normalize('NFC').split(/\r?\n/)) {
    let current = ''
    for (const word of paragraph.trim().split(/[ \t]+/).filter(Boolean)) {
      if (current && measureText(current + ' ' + word, font, size) > width) {
        lines.push(current)
        current = ''
      }
      if (measureText(word, font, size) <= width) {
        current += (current ? ' ' : '') + word
        continue
      }
      for (const letter of word) {
        if (current && measureText(current + letter, font, size) > width) {
          lines.push(current)
          current = ''
        }
        current += letter
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

// A row is indivisible. All its items are relative to the column and row origin.
interface Row { height: number; items: DrawItem[]; keepNext?: boolean }
const gap = (height: number): Row => ({ height, items: [] })
// Keep labels and multi-line variant names with the content they introduce.
function keepTogether(rows: Row[], withNext = false) {
  rows.forEach((row, index) => { row.keepNext = withNext || index + 1 < rows.length })
  return rows
}
function paragraph(value: string, width: number, size: number, font: FontRole, color: string): Row[] {
  return wrap(value, width, size, font).map(line => ({
    height: size * 1.35, items: [text(0, size, line, size, font, color)],
  }))
}
function place(page: LayoutPage, row: Row, x: number, y: number) {
  for (const item of row.items) {
    page.items.push(item.type === 'line'
      ? { ...item, x1: item.x1 + x, x2: item.x2 + x, y1: item.y1 + y, y2: item.y2 + y }
      : { ...item, x: item.x + x, y: item.y + y })
  }
}
const heightOf = (rows: Row[]) => rows.reduce((sum, row) => sum + row.height, 0)

function productRows(p: AdminProduct, options: LayoutOptions, width: number, maxHeight: number, useImage: boolean) {
  const size = options.fontSize
  const classic = options.template === 'classic'
  const marked = options.highlights.includes(p.id)
  const rows: Row[] = []
  if (marked) rows.push({ height: 7, items: [rect(0, 0, 21, 2.5, honey)] })
  const src = p.imageUrl || p.gallery?.[0]
  if (useImage && src) {
    const photographic = options.template === 'photo'
    const photoRatio = photographic ? .62 : .43
    const h = Math.min(maxHeight * (marked ? .34 : .26), width * photoRatio * (marked ? 1.25 : 1),
      photographic ? (marked ? 285 : 235) : (marked ? 155 : 118))
    rows.push({ height: h + 7, items: [
      rect(0, 0, width, h, photographic ? tint : '#F3EBE2'),
      image(src, p.name, 4, 3, width - 8, h - 6),
    ] })
  }
  rows.push(...paragraph(p.name, width, size * (marked ? 1.65 : classic ? 1.3 : 1.45), 'serifBold', plum))
  if (!p.available) rows.push(...paragraph('Temporariamente indisponível', width, size, 'italic', muted))
  const nameHeight = heightOf(rows)
  if (options.description !== 'none') {
    let description = p.description.trim()
    if (options.description === 'short' && description.length > 145) {
      const prefix = description.slice(0, 144)
      description = (prefix.replace(/\s+\S*$/, '') || prefix) + '…'
    }
    rows.push(...paragraph(description, width, size, 'sans', ink))
    if (options.description === 'full' && p.ingredients.length) {
      rows.push(...paragraph('Ingredientes: ' + p.ingredients.join(', '), width, size, 'sans', muted))
    }
  }
  if (!p.variants.length || p.variants.some(v => !v.label.trim() || !validPrice(v.cents))) {
    throw Error('Confira os tamanhos e preços de ' + p.name + '.')
  }
  rows.push(gap(3))
  const priceWidth = Math.max(...p.variants.map(v => measureText(price(v.cents), 'sansBold', size)))
  const labelWidth = width - priceWidth - 8
  if (labelWidth < size * 2) throw Error('Espaço insuficiente para os preços de ' + p.name + '.')
  for (const v of p.variants) {
    const variantRows = paragraph(v.label, labelWidth, size, 'sans', ink)
    const amount = price(v.cents)
    variantRows[0].items.push(text(width - measureText(amount, 'sansBold', size), size, amount, size, 'sansBold', purple))
    rows.push(...keepTogether(variantRows))
  }
  for (const group of p.groups) {
    if (!group.options.length) continue
    if (group.options.some(o => !validPrice(o.cents))) throw Error('Confira os valores das opções de ' + p.name + '.')
    const n = group.options[0].cents
    const uniform = group.options.every(o => o.cents === n)
    const limit = group.min === group.max ? 'Escolha ' + group.min
      : group.min === 0 ? 'Até ' + group.max + (group.max === 1 ? ' escolha' : ' escolhas')
      : 'Escolha de ' + group.min + ' a ' + group.max
    const extra = uniform ? (n ? ' · +' + price(n) + ' por opção' : ' · Sem acréscimo') : ''
    rows.push(gap(4))
    rows.push(...keepTogether(paragraph(group.label, width, size, 'sansBold', purple), true))
    rows.push(...keepTogether(paragraph(limit + extra, width, size, 'sans', muted), true))
    const names = group.options.map(o => uniform ? o.name : o.name + (o.cents ? ' (+' + price(o.cents) + ')' : ' (incluído)'))
    rows.push(...paragraph(names.join(' · '), width, size, 'sans', ink))
  }
  return { rows, lead: nameHeight + size * 1.35 }
}

function coverPage(page: LayoutPage, o: LayoutOptions, m: number) {
  const { width: w, height: h } = page
  const wide = w > h
  const photo = o.coverPhoto
  const inner = w - 2 * m
  const gutter = 16
  const copyWidth = wide && photo ? inner * 0.48 - gutter : inner
  if (o.logo) page.items.push(image(o.logo, 'Logotipo Creme & Mel', m, m, Math.min(210, copyWidth), h * .105))
  else page.items.push(text(m, m + 18, 'Creme & Mel', 18, 'serifBold', plum))
  if (photo && wide) {
    const x = m + copyWidth + gutter
    page.items.push(rect(x, m, w - m - x, h - 2 * m, tint))
    page.items.push(image(photo, 'Fotografia da capa', x + 8, m + 8, w - m - x - 16, h - 2 * m - 16, 'cover'))
  }
  const titleSize = Math.min(85, copyWidth / 4.3, h * .15)
  const subtitle = paragraph(o.coverText, copyWidth, o.fontSize * 1.25, 'italic', muted)
  const titleHeight = 19 + titleSize * 1.22 + heightOf(subtitle)
  let titleTop = h - m - titleHeight
  const firstFree = m + h * .105 + 17
  if (titleTop < firstFree + (photo && !wide ? 40 : 0)) throw Error('O texto da capa excede a área segura. Reduza o texto ou escolha uma folha maior.')
  if (photo && !wide) {
    const ph = titleTop - firstFree - 14
    page.items.push(rect(m, firstFree, inner, ph, tint), image(photo, 'Fotografia da capa', m + 5, firstFree + 5, inner - 10, ph - 10, 'cover'))
  }
  if (!photo) {
    titleTop = Math.max(firstFree, titleTop * .55)
    page.items.push(rule(m, firstFree - 6, w - m, hairline))
    page.items.push(rect(0, h - m * .52, w, m * .52, plum))
  }
  page.items.push(rect(m, titleTop + 4, 19, 2, honey))
  page.items.push(text(m + 27, titleTop + 8, 'SORVETERIA E AÇAÍ', 8.5, 'sansBold', purple))
  page.items.push(text(m, titleTop + 18 + titleSize, 'Cardápio', titleSize, 'serif', plum))
  let y = titleTop + 19 + titleSize * 1.22
  for (const row of subtitle) { place(page, row, m, y); y += row.height }
}

export interface MenuLayout { pages: LayoutPage[]; errors: string[] }
export function composeMenu(sections: MenuSection[], options: LayoutOptions): MenuLayout {
  try {
    const o = options
    if (!formats[o.format] || !['portrait', 'landscape'].includes(o.orientation) ||
      !Number.isFinite(o.margin) || o.margin < 5 || o.margin > 18 ||
      !Number.isFinite(o.fontSize) || o.fontSize < 9 || o.fontSize > 14) {
      throw Error('Confira o papel, a margem de segurança e o tamanho da fonte.')
    }
    if (!sections.some(s => s.products.length)) throw Error('Selecione ao menos um produto para montar o cardápio.')
    const [short, long] = formats[o.format].map(n => n * mm)
    const w = o.orientation === 'portrait' ? short : long
    const h = o.orientation === 'portrait' ? long : short
    const m = o.margin * mm
    const pages: LayoutPage[] = []
    const makePage = (): LayoutPage => {
      const page = { width: w, height: h, background: o.template === 'classic' ? '#FFFEFC' : '#FFFBF5', items: [] }
      pages.push(page)
      return page
    }
    if (o.cover) coverPage(makePage(), o, m)
    const gutter = o.density === 'compact' ? 18 : 25
    const inner = w - 2 * m
    const productCount = sections.reduce((count, section) => count + section.products.length, 0)
    const minColumnWidth = o.template === 'photo' ? 265 : 215
    const columns = Math.min(productCount, 3, Math.max(1, Math.floor((inner + gutter) / (minColumnWidth + gutter))))
    const width = (inner - (columns - 1) * gutter) / columns
    const top = m + 37, bottom = h - m - 25
    const breathing = o.density === 'compact' ? 6 : 10
    let page: LayoutPage
    let col = columns - 1, x = m, y = top
    function nextColumn() {
      col++
      if (col === columns) {
        col = 0
        page = makePage()
        const folio = String(pages.length).padStart(2, '0')
        const signature = 'SORVETERIA E AÇAÍ'
        page.items.push(text(m, m + 15, 'Creme & Mel', 15, 'serifBold', plum),
          text(w - m - measureText(signature, 'sans', 8.5), m + 13, signature, 8.5, 'sans', muted),
          rule(m, m + 22, w - m, hairline), rect(m, m + 21, 24, 2, honey),
          rule(m, bottom + 9, w - m, hairline),
          text(w - m - measureText(folio, 'sansBold', 9), h - m - 2, folio, 9, 'sansBold', plum))
      }
      x = m + col * (width + gutter)
      y = top
    }
    function paint(rows: Row[]) {
      for (const row of rows) { place(page, row, x, y); y += row.height }
    }
    nextColumn()
    for (const section of sections.filter(s => s.products.length)) {
      if (!section.name.trim()) throw Error('Uma categoria selecionada está sem nome.')
      let first = true
      const heading = paragraph(section.name, width, Math.min(25, o.fontSize * 1.86), 'serifBold', purple)
      heading.push({ height: 12, items: [rect(0, 3, 26, 2, honey)] })
      const headHeight = heightOf(heading)
      for (const [index, p] of section.products.entries()) {
        if (!p.name.trim()) throw Error('Um produto da categoria ' + section.name + ' está sem nome.')
        const useImage = o.photos && (o.template === 'photo' || o.highlights.includes(p.id) || (o.template === 'editorial' && index === 0))
        const { rows, lead } = productRows(p, o, width, bottom - top - headHeight, useImage)
        const full = heightOf(rows)
        const fitsColumn = full <= bottom - top - headHeight
        const need = fitsColumn ? full : lead
        const divider = y > top ? breathing * 2 : 0
        const needsBreak = y > top && y + divider + (first ? headHeight : 0) + need > bottom
        if (needsBreak) nextColumn()
        else if (y > top) {
          page!.items.push(rule(x, y + breathing, x + width, hairline))
          y += divider
        }
        if (first || needsBreak) paint(heading)
        for (const [rowIndex, row] of rows.entries()) {
          let keepHeight = row.height
          for (let i = rowIndex; rows[i].keepNext && i + 1 < rows.length; i++) keepHeight += rows[i + 1].height
          if (y + keepHeight > bottom + .001) {
            nextColumn()
            paint(heading)
            paint(paragraph(p.name + ' (continuação)', width, o.fontSize, 'sansBold', plum))
            y += 5
          }
          if (y + keepHeight > bottom + .001) throw Error('Espaço insuficiente para diagramar ' + p.name + '.')
          paint([row])
        }
        first = false
      }
    }
    // Use the same font widths and safety area as the placement routines.
    for (const sheet of pages) for (const item of sheet.items) {
      if (item.type === 'image' && (item.width <= 0 || item.height <= 0 || item.x < m - .01 || item.y < m - .01 ||
        item.x + item.width > w - m + .01 || item.y + item.height > h - m + .01)) {
        throw Error('A imagem de ' + item.label + ' excede a área segura.')
      }
      if (item.type !== 'text') continue
      const unsupported = unsupportedGlyphs(item.text)
      if (unsupported.length) throw Error('A fonte de impressão não contém ' + unsupported.join(' ') + ' no texto “' + item.text + '”.')
      if (item.x < m - .01 || item.y - item.size < m - .01 ||
        item.y + .21 * item.size > h - m + .01 || item.x + measureText(item.text, item.font, item.size) > w - m + .01) {
        throw Error('O texto “' + item.text + '” excede a margem. Ajuste o formato ou a tipografia.')
      }
    }
    return { pages, errors: [] }
  } catch (error) {
    return { pages: [], errors: [error instanceof Error ? error.message : 'Não foi possível diagramar o cardápio.'] }
  }
}
