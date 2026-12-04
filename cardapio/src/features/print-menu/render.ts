import { imageScale, type MenuAsset, type MenuAssets } from './assets'
import type { LayoutPage } from './layout'
import { photoKey, writeMenuPdf, type ExportOptions, type ImageItem, type PhotoData, type PhotoMap } from './pdf'

export type { ExportOptions } from './pdf'

async function preparePhoto(item: ImageItem, asset: MenuAsset, dpi: number): Promise<PhotoData> {
  const scale = imageScale(item, asset)
  const width = Math.min(asset.width * scale, item.width)
  const height = Math.min(asset.height * scale, item.height)
  const sample = Math.min(1 / scale, dpi / 72)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * sample))
  canvas.height = Math.max(1, Math.round(height * sample))
  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('O navegador não conseguiu preparar a fotografia de ' + item.label + '.')
    ctx.imageSmoothingQuality = 'high'
    const sw = width / scale
    const sh = height / scale
    ctx.drawImage(asset.image, (asset.width - sw) / 2, (asset.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height)
    const jpeg = asset.image.src.startsWith('data:image/jpeg')
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(Error('Falha ao preparar a foto de ' + item.label + '.')), jpeg ? 'image/jpeg' : 'image/png', dpi < 200 ? .8 : .95)
    })
    return { width, height, jpeg, bytes: new Uint8Array(await blob.arrayBuffer()) }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export async function exportMenuPdf(pages: LayoutPage[], options: ExportOptions, images: MenuAssets): Promise<Uint8Array> {
  const dpi = options.target === 'review' ? 144 : options.quality === 'high' ? 450 : 300
  const photos: PhotoMap = Object.create(null)
  for (const page of pages) for (const item of page.items) {
    if (item.type === 'image' && images[item.src] && !photos[photoKey(item)]) {
      photos[photoKey(item)] = await preparePhoto(item, images[item.src], dpi)
    }
  }
  if (typeof Worker === 'undefined') return writeMenuPdf(pages, options, photos)
  const worker = new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      worker.onmessage = e => e.data.error ? reject(Error(e.data.error)) : resolve(e.data.bytes)
      worker.onerror = () => reject(Error('O navegador interrompeu a geração do PDF. Tente novamente.'))
      worker.onmessageerror = () => reject(Error('Falha ao receber o PDF gerado.'))
      worker.postMessage({ pages, options, photos }, Object.values(photos).map(photo => photo.bytes.buffer))
    })
  } finally {
    worker.terminate()
  }
}
