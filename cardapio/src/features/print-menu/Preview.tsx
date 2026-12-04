import { useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import type { MenuAssets } from './assets'
import type { LayoutPage } from './layout'
import { measureText } from './metrics'
import { edgeBleed, sheetGeometry } from './sheet'
import './preview.css'

interface PreviewProps {
  pages: LayoutPage[]
  images: MenuAssets
  duplex: boolean
  bleedMm?: number
  cropMarks?: boolean
}

export function PageProof({ page, images, bleedMm = 0, cropMarks = false, number }: {
  page: LayoutPage; images: MenuAssets; bleedMm?: number; cropMarks?: boolean; number: number
}) {
  const { width, height } = page
  const { offset, outerWidth, outerHeight, lines, bleed } = sheetGeometry(width, height, bleedMm, cropMarks)
  return <svg className="print-menu-proof" role="img" aria-label={'Página ' + number}
    viewBox={[-offset, -offset, outerWidth, outerHeight].join(' ')}>
    <rect x={-bleed} y={-bleed} width={width + 2 * bleed} height={height + 2 * bleed} fill={page.background} />
    {page.items.map((item, index) => {
      if (item.type === 'rect') return <rect key={index} {...edgeBleed(item, width, height, bleed)} fill={item.color} />
      if (item.type === 'line') return <line key={index} x1={item.x1} x2={item.x2} y1={item.y1} y2={item.y2} stroke={item.color} strokeWidth={item.width} />
      if (item.type === 'text') return <text key={index} x={item.x} y={item.y} fill={item.color} fontSize={item.size}
        fontFamily={item.font.startsWith('sans') ? 'Arial, Helvetica, sans-serif' : 'Times New Roman, Times, serif'}
        fontStyle={item.font === 'italic' ? 'italic' : 'normal'} fontWeight={item.font.endsWith('Bold') ? 'bold' : 'normal'}
        textLength={measureText(item.text, item.font, item.size)} lengthAdjust="spacingAndGlyphs" xmlSpace="preserve">
        {item.text.normalize('NFC')}
      </text>
      const asset = images[item.src]
      if (!asset) return null
      return <svg key={index} x={item.x} y={item.y} width={item.width} height={item.height} overflow="hidden">
        <image href={asset.image.src} width="100%" height="100%" preserveAspectRatio={'xMidYMid ' + (item.fit === 'cover' ? 'slice' : 'meet')} />
      </svg>
    })}
    {lines.map((line, index) => <line key={index} {...line} stroke="black" strokeWidth={0.35} />)}
  </svg>
}

export function PrintMenuPreview({ pages, images, duplex, bleedMm = 0, cropMarks = false }: PreviewProps) {
  const [current, setCurrent] = useState(0)
  const [spread, setSpread] = useState(false)
  const [zoom, setZoom] = useState(100)
  if (!pages.length) return null
  const two = spread && duplex && pages.length > 1
  const clamped = Math.min(current, pages.length - 1)
  const first = two && clamped > 0 ? 1 + 2 * Math.floor((clamped - 1) / 2) : clamped
  const last = two && first > 0 ? Math.min(first + 1, pages.length - 1) : first
  return <section className="print-menu-viewer" aria-label="Pré-visualização do cardápio">
    <div className="print-menu-proof-controls">
      <div>
        <button type="button" aria-label="Página anterior" disabled={first === 0} onClick={() => setCurrent(Math.max(0, first - (two ? 2 : 1)))}><ChevronLeft size={16} /></button>
        <span aria-live="polite">{first === last ? 'Página ' + (first + 1) : 'Páginas ' + (first + 1) + '–' + (last + 1)} de {pages.length}</span>
        <button type="button" aria-label="Próxima página" disabled={last === pages.length - 1} onClick={() => setCurrent(last + 1)}><ChevronRight size={16} /></button>
      </div>
      <div>
        <button type="button" aria-label="Reduzir prévia" disabled={zoom <= 50} onClick={() => setZoom(z => Math.max(50, z - 25))}><Minus size={16} /></button>
        <button type="button" title="Ajustar à largura" aria-label="Ajustar à largura" onClick={() => setZoom(100)}>{zoom}%</button>
        <button type="button" aria-label="Ampliar prévia" disabled={zoom >= 250} onClick={() => setZoom(z => Math.min(250, z + 25))}><Plus size={16} /></button>
      </div>
      {duplex && pages.length > 1 && <button type="button" aria-pressed={two} onClick={() => setSpread(value => !value)}>Páginas duplas</button>}
    </div>
    <div className="print-menu-proof-surface" tabIndex={0} role="region" aria-label="Área de leitura das páginas">
      <div className="print-menu-proof-row" style={{ width: zoom + '%' }}>
        {pages.slice(first, last + 1).map((page, i) => <PageProof key={first + i} page={page} number={first + i + 1}
          images={images} bleedMm={bleedMm} cropMarks={cropMarks} />)}
      </div>
    </div>
  </section>
}
