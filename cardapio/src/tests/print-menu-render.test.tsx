import { renderToStaticMarkup } from 'react-dom/server'
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { inspectAssets, type MenuAssets } from '../features/print-menu/assets'
import type { DrawItem, LayoutPage } from '../features/print-menu/layout'
import { PageProof } from '../features/print-menu/Preview'
import { exportMenuPdf, type ExportOptions } from '../features/print-menu/render'
import { bookletSheets, edgeBleed, pointsPerMm, sheetGeometry } from '../features/print-menu/sheet'

const label = 'Á É Í Ó Ú Ã Ç · R$ 18,50'
const width = 210 * pointsPerMm
const height = 297 * pointsPerMm
const page: LayoutPage = { width, height, background: '#fffaf5', items: [
  { type: 'rect', x: 0, y: 0, width, height: 10, color: '#521b43' },
  { type: 'text', text: label, x: 30, y: 60, font: 'serifBold', size: 15, color: '#352530' },
] }
const press: ExportOptions = { target: 'press', bleedMm: 3, cropMarks: true, duplex: true, quality: 'high' }
const photo: Extract<DrawItem, { type: 'image' }> = { type: 'image', src: '/foto', label: 'Copo', x: 30, y: 75, width: 72, height: 144, fit: 'contain' }

describe('arquivo de impressão do cardápio', () => {
  it.each(['press', 'review'] as const)('exporta a folha A4 e o texto em português · %s', async target => {
    const pdf = await PDFDocument.load(await exportMenuPdf([page], { ...press, target }, {}))
    const sheet = pdf.getPages()[0]
    const geometry = sheetGeometry(width, height, target === 'press' ? 3 : 0, target === 'press')
    expect(sheet.getTrimBox().width).toBeCloseTo(width)
    expect(sheet.getTrimBox().height).toBeCloseTo(height)
    expect(sheet.getTrimBox().x).toBeCloseTo(geometry.offset)
    expect(sheet.getMediaBox().width).toBeCloseTo(geometry.outerWidth)
    expect(sheet.getBleedBox().width).toBeCloseTo(width + 2 * geometry.bleed)
    const contents = sheet.node.Contents()
    const content = contents instanceof PDFArray ? pdf.context.lookup(contents.get(0)) : contents
    if (!(content instanceof PDFRawStream)) throw Error('Conteúdo da página inválido')
    const operators = new TextDecoder().decode(decodePDFRawStream(content).decode())
    expect(operators).toContain('<' + Buffer.from(label, 'latin1').toString('hex').toUpperCase() + '> Tj')
    expect(operators).toContain('1 0 0 1 ' + (30 + geometry.offset))
    expect(pdf.catalog.getOrCreateViewerPreferences().getDuplex()).toBe('DuplexFlipLongEdge')
    expect(sheet.node.Resources()!.has(PDFName.of('Font'))).toBe(true)
    const proof = renderToStaticMarkup(<PageProof page={page} number={1} images={{}}
      bleedMm={target === 'press' ? 3 : 0} cropMarks={target === 'press'} />)
    expect(proof).toContain(label)
    expect(proof).toContain('x="30" y="60"')
    expect(proof).toContain('viewBox="' + [-geometry.offset, -geometry.offset, geometry.outerWidth, geometry.outerHeight].join(' ') + '"')
    expect(proof.match(/<line /g)?.length || 0).toBe(geometry.lines.length)
  })

  it('estende o fundo até a sangria e deixa as marcas fora da arte', () => {
    const { bleed, lines } = sheetGeometry(width, height, 3, true)
    expect(edgeBleed({ x: 0, y: 0, width, height: 10 }, width, height, bleed))
      .toEqual({ x: -bleed, y: -bleed, width: width + 2 * bleed, height: 10 + bleed })
    expect(lines).toHaveLength(8)
    for (const { x1, y1 } of lines) expect(x1 < -bleed || y1 < -bleed || x1 > width + bleed || y1 > height + bleed).toBe(true)
  })

  it('impõe apenas a edição gráfica e completa as folhas do livreto', async () => {
    const pages = Array.from({ length: 5 }, () => page)
    expect(bookletSheets(5)).toEqual([[null, 0], [1, null], [null, 2], [3, 4]])
    const imposed = await PDFDocument.load(await exportMenuPdf(pages, { ...press, booklet: true }, {}))
    expect(imposed.getPageCount()).toBe(4)
    expect(imposed.getPages()[0].getTrimBox().width).toBeCloseTo(2 * width)
    expect(imposed.catalog.getOrCreateViewerPreferences().getDuplex()).toBe('DuplexFlipShortEdge')
    const review = await PDFDocument.load(await exportMenuPdf(pages, { ...press, target: 'review', booklet: true }, {}))
    expect(review.getPageCount()).toBe(5)
    expect(review.getPages()[0].getMediaBox().width).toBeCloseTo(width)
  })

  it('verifica a resolução considerando o recorte e identifica fotos indisponíveis', () => {
    const assets: MenuAssets = { '/foto': { width: 200, height: 100, image: new Image() } }
    const warnings = inspectAssets([{ ...page, items: [photo, { ...photo, fit: 'cover', label: 'Capa' }, { ...photo, src: '/ausente', label: 'Logo' }] }], assets)
    expect(warnings).toEqual([expect.stringContaining('Copo — 200 ppi'), expect.stringContaining('Capa — 50 ppi'), expect.stringContaining('Logo — imagem indisponível')])
    expect(inspectAssets([{ ...page, items: [photo] }], { '/foto': { ...assets['/foto'], width: 600, height: 300 } })).toEqual([])
  })

  it('impede a saída com glifos que a fonte não representa', async () => {
    const other: LayoutPage = { ...page, items: [{ type: 'text', text: 'teste 🍨', x: 10, y: 50, color: '#123456', font: 'sans', size: 12 }] }
    await expect(exportMenuPdf([other], press, {})).rejects.toThrow('caracteres sem representação')
  })
})
