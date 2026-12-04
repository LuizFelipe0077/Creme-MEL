import QRCode from 'qrcode'
import { saveBlob } from './api'
import type { Settings, TableRecord } from './types'

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  )
export function tableUrl(table: TableRecord, publicUrl: string) {
  const origin = new URL(publicUrl || window.location.origin)
  if (
    origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  )
    throw Error('Configure uma URL pública HTTPS em Configurações.')
  return new URL('/mesa/' + encodeURIComponent(table.token), origin.origin).href
}
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => reject(Error('Não foi possível carregar a imagem da arte.'))
    im.src = src
  })
}
async function pngLogo(url: string) {
  const local = new URL(url || '/images/logo-horizontal.webp', window.location.origin)
  if (local.origin !== window.location.origin) throw Error('Selecione um logo armazenado na loja.')
  const im = await loadImage(local.href)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 700 / im.naturalWidth)
  canvas.width = Math.round(im.naturalWidth * scale)
  canvas.height = Math.round(im.naturalHeight * scale)
  canvas.getContext('2d')!.drawImage(im, 0, 0, canvas.width, canvas.height)
  return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height }
}
function wrap(text: string, limit: number) {
  const out: string[] = []
  let line = ''
  const words = text.trim().split(/\s+/).flatMap(word => word.match(new RegExp('.{1,'+limit+'}', 'gu')) || [])
  for (const word of words) {
    if (line && (line + ' ' + word).length > limit) {
      out.push(line)
      line = ''
    }
    line += (line ? ' ' : '') + word
  }
  if (line) out.push(line)
  return out
}
const svgTypes = 'image/svg+xml;charset=utf-8'
export async function tableArtwork(table: TableRecord, settings: Settings) {
  const side = settings.qrSizeMm || 90,
    bleed = settings.qrBleedMm || 0
  const pxBleed = (bleed * 480) / side
  const view = 480 + 2 * pxBleed
  const link = tableUrl(table, settings.publicUrl)
  const logo = await pngLogo(settings.logoUrl)
  const code = QRCode.create(link, { errorCorrectionLevel: 'M' })
  const count = code.modules.size
  const extent = settings.qrTemplate === 'compact' ? 267 : 245
  const step = extent / (count + 8)
  const left = (480 - extent) / 2 + 4 * step,
    top = 137 + 4 * step
  let squares = ''
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (code.modules.get(y, x)) squares += 'M' + x + ' ' + y + 'h1v1h-1z'
    }
  }
  const accent = /^#[\da-f]{6}$/i.test(settings.qrColor) ? settings.qrColor : '#65195f'
  const logoHeight = 50,
    logoWidth = Math.min(218, logoHeight * logo.ratio)
  const message = wrap(settings.qrMessage || 'Escaneie, escolha seu favorito e faça seu pedido.', 41)
  const title = table.name || 'Mesa ' + String(table.number).padStart(2, '0')
  const titleHeight = Math.min(37, 510 / title.length)
  const messageTop = settings.qrTemplate === 'compact' ? 422 : 407
  const leading = Math.min(19, (455 - messageTop) / Math.max(1, message.length - 1))
  const lines = message.map((line, i) => `<tspan x="240" dy="${i ? leading : 0}">${esc(line)}</tspan>`).join('')
  const artMm = side + bleed * 2
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${artMm}mm" height="${artMm}mm" viewBox="${-pxBleed} ${-pxBleed} ${view} ${view}">
    <rect x="${-pxBleed}" y="${-pxBleed}" width="${view}" height="${view}" fill="#fff9f4"/>
    <rect x="11" y="11" width="458" height="458" rx="23" fill="none" stroke="${accent}" stroke-width="2"/>
    <image href="${logo.data}" x="${(480 - logoWidth)/2}" y="23" width="${logoWidth}" height="50"/>
    <text x="240" y="113" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="${titleHeight}" fill="${accent}">${esc(title)}</text>
    <rect x="${(480 - extent)/2}" y="137" width="${extent}" height="${extent}" fill="white"/>
    <g transform="translate(${left} ${top}) scale(${step})" fill="#211621" shape-rendering="crispEdges"><path d="${squares}"/></g>
    <text x="240" y="${messageTop}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.min(16,leading-1)}" fill="#421443">${lines}</text>
  </svg>`
  return { source, side: side + bleed * 2 }
}
async function rasterize(source: string, pixels: number) {
  const url = URL.createObjectURL(new Blob([source], { type: svgTypes }))
  try {
    const image = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = pixels
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(image, 0, 0, pixels, pixels)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error('Falha ao exportar a arte.'))),
        'image/png',
      ),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function exportQR(table: TableRecord, settings: Settings, format: 'svg' | 'png') {
  const { source, side } = await tableArtwork(table, settings)
  const file =
    format === 'svg'
      ? new Blob([source], { type: svgTypes })
      : await physicalPng(await rasterize(source, Math.ceil((side / 25.4) * 600)),600)
  saveBlob(file, 'Creme-e-Mel-mesa-' + table.number + '.' + format)
}
// Canvas encoders may mark any pixel density as 96 DPI. Preserve the requested print dimensions.
async function physicalPng(image:Blob,dpi:number) {
  const bytes=await image.arrayBuffer(),view=new DataView(bytes)
  const physical=new Uint8Array(21),header=new DataView(physical.buffer)
  header.setUint32(0,9)
  physical.set(new TextEncoder().encode('pHYs'),4)
  const ppm=Math.round(dpi/0.0254)
  header.setUint32(8,ppm);header.setUint32(12,ppm);header.setUint8(16,1)
  let crc=0xffffffff
  for(const n of physical.subarray(4,17)){crc^=n;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  header.setUint32(17,(crc^0xffffffff)>>>0)
  const parts:BlobPart[]=[bytes.slice(0,8)]
  for(let offset=8;offset<bytes.byteLength;){
    const end=offset+12+view.getUint32(offset),name=view.getUint32(offset+4)
    if(name!==0x70485973) parts.push(bytes.slice(offset,end))
    if(name===0x49484452)parts.push(physical)
    offset=end
  }
  return new Blob(parts,{type:'image/png'})
}
export async function qrPdf(tables: TableRecord[], settings: Settings) {
  if (!tables.length) throw Error('Selecione pelo menos uma mesa ativa.')
  const { PDFDocument, PageSizes } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle('Creme & Mel · Mesas')
  const pt = (mm: number) => (mm * 72) / 25.4,
    edge = pt((settings.qrSizeMm || 90) + 2 * (settings.qrBleedMm || 0))
  const single = tables.length === 1,
    margin = single ? 0 : pt(8),
    gap = pt(4)
  const width = single ? edge : Math.max(PageSizes.A4[0], edge + 2 * margin),
    height = single ? edge : Math.max(PageSizes.A4[1], edge + 2 * margin)
  const cols = Math.max(1, Math.floor((width - 2 * margin + gap) / (edge + gap))),
    rows = Math.max(1, Math.floor((height - 2 * margin + gap) / (edge + gap)))
  let page = doc.addPage([width, height])
  for (const [i, t] of tables.entries()) {
    const pos = i % (cols * rows)
    if (i && !pos) page = doc.addPage([width, height])
    const art = await tableArtwork(t, settings)
    const png = await rasterize(art.source, Math.ceil((art.side / 25.4) * 300))
    const image = await doc.embedPng(await png.arrayBuffer())
    page.drawImage(image, {
      x: margin + (pos % cols) * (edge + gap),
      y: height - margin - edge - Math.floor(pos / cols) * (edge + gap),
      width: edge,
      height: edge,
    })
  }
  const bytes = await doc.save()
  return new Blob([new Uint8Array(bytes).buffer], { type: 'application/pdf' })
}
