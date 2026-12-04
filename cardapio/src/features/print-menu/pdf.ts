import { clip, Duplex, endPath, PDFDocument, popGraphicsState, PrintScaling, pushGraphicsState, rectangle, rgb, type PDFImage } from 'pdf-lib'
import type { DrawItem, FontRole, LayoutPage } from './layout'
import { fontNames, unsupportedGlyphs } from './metrics'
import { bookletSheets, edgeBleed, sheetGeometry } from './sheet'

export interface ExportOptions {
  bleedMm: number
  cropMarks: boolean
  target: 'review' | 'press'
  quality: 'standard' | 'high'
  duplex: boolean
  booklet?: boolean
}
export type ImageItem = Extract<DrawItem, { type: 'image' }>
export interface PhotoData {
  bytes: Uint8Array
  jpeg: boolean
  /** Printed dimensions after fitting the visible portion. */
  width: number
  height: number
}
export type PhotoMap = Record<string, PhotoData>
export const photoKey = (item: ImageItem) => JSON.stringify([item.src, item.width, item.height, item.fit])

function color(hex: string) {
  const value = Number.parseInt(hex.slice(1), 16)
  return rgb((value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255)
}

export async function writeMenuPdf(pages: LayoutPage[], options: ExportOptions, photos: PhotoMap) {
  if (!pages.length) throw Error('Selecione produtos para gerar o PDF.')
  const { width, height } = pages[0]
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)) ||
    pages.some(p => p.width !== width || p.height !== height)) throw Error('Formato de página inválido.')
  if (!(options.bleedMm >= 0 && Number.isFinite(options.bleedMm))) throw Error('A sangria é inválida.')
  const press = options.target === 'press'
  const imposed = Boolean(press && options.booklet)
  const sheetWidth = width * (imposed ? 2 : 1)
  const geom = sheetGeometry(sheetWidth, height, press ? options.bleedMm : 0, press && options.cropMarks)
  const { offset, bleed, outerWidth, outerHeight } = geom
  const pdf = await PDFDocument.create()
  pdf.setTitle('Creme & Mel — Cardápio')
  pdf.setAuthor('Creme & Mel')
  pdf.setLanguage('pt-BR')
  pdf.setCreator('Creme & Mel · Gerador de cardápios')
  const prefs = pdf.catalog.getOrCreateViewerPreferences()
  prefs.setPrintScaling(PrintScaling.None)
  prefs.setDisplayDocTitle(true)
  prefs.setDuplex(options.duplex || imposed
    ? sheetWidth > height ? Duplex.DuplexFlipShortEdge : Duplex.DuplexFlipLongEdge
    : Duplex.Simplex)
  const fonts = new Map(await Promise.all((Object.keys(fontNames) as FontRole[]).map(async role => [role, await pdf.embedFont(fontNames[role])] as const)))
  const images = new Map<string, PDFImage>()
  const signatures = imposed ? bookletSheets(pages.length) : pages.map((_, i) => [i])
  for (const pair of signatures) {
    const sheet = pdf.addPage([outerWidth, outerHeight])
    sheet.setTrimBox(offset, offset, sheetWidth, height)
    sheet.setBleedBox(offset - bleed, offset - bleed, sheetWidth + 2 * bleed, height + 2 * bleed)
    const pdfY = (top: number) => outerHeight - offset - top
    for (const [slot, index] of pair.entries()) {
      if (index === null) continue
      const page = pages[index]
      const left = offset + slot * width
      // Internal edges meet at the fold. Only outer edges receive bleed.
      const clipLeft = slot === 0 ? -bleed : 0
      const clipRight = slot === pair.length - 1 ? bleed : 0
      sheet.pushOperators(pushGraphicsState(), rectangle(left + clipLeft, offset - bleed, width - clipLeft + clipRight, height + 2 * bleed), clip(), endPath())
      sheet.drawRectangle({ x: left - bleed, y: offset - bleed, width: width + 2 * bleed, height: height + 2 * bleed, color: color(page.background) })
      for (const item of page.items) {
        if (item.type === 'rect') {
          const box = edgeBleed(item, width, height, bleed)
          sheet.drawRectangle({ x: left + box.x, y: pdfY(box.y + box.height), width: box.width, height: box.height, color: color(item.color) })
        } else if (item.type === 'text') {
          const text = item.text.normalize('NFC')
          const unsupported = unsupportedGlyphs(text)
          if (unsupported.length) throw Error('Página ' + (index + 1) + ' contém caracteres sem representação na fonte de impressão: ' + unsupported.join(' '))
          sheet.drawText(text, { x: left + item.x, y: pdfY(item.y), size: item.size, font: fonts.get(item.font), color: color(item.color) })
        } else if (item.type === 'line') {
          sheet.drawLine({ start: { x: left + item.x1, y: pdfY(item.y1) }, end: { x: left + item.x2, y: pdfY(item.y2) }, thickness: item.width, color: color(item.color) })
        } else {
          const key = photoKey(item)
          const photo = photos[key]
          if (!photo) continue
          let embedded = images.get(key)
          if (!embedded) {
            embedded = await (photo.jpeg ? pdf.embedJpg(photo.bytes) : pdf.embedPng(photo.bytes))
            images.set(key, embedded)
          }
          const x = left + item.x + (item.width - photo.width) / 2
          const top = item.y + (item.height - photo.height) / 2
          sheet.drawImage(embedded, { x, y: pdfY(top + photo.height), width: photo.width, height: photo.height })
        }
      }
      sheet.pushOperators(popGraphicsState())
    }
    for (const line of geom.lines) {
      sheet.drawLine({ start: { x: offset + line.x1, y: pdfY(line.y1) }, end: { x: offset + line.x2, y: pdfY(line.y2) }, thickness: 0.35, color: rgb(0, 0, 0) })
    }
  }
  return pdf.save()
}
