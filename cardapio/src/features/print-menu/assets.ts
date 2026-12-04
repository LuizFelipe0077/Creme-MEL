import type { LayoutPage } from './layout'

export interface MenuAsset {
  width: number
  height: number
  image: HTMLImageElement
}
export type MenuAssets = Record<string, MenuAsset>
type ImageArea = { width: number; height: number; fit: 'contain' | 'cover' }

/** Physical points per original pixel, before any export downsampling. */
export function imageScale(area: ImageArea, original: { width: number; height: number }) {
  const horizontal = area.width / original.width
  const vertical = area.height / original.height
  return area.fit === 'cover' ? Math.max(horizontal, vertical) : Math.min(horizontal, vertical)
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result))
    reader.readAsDataURL(blob)
  })
}

export async function loadMenuAssets(urls: string[], signal?: AbortSignal): Promise<MenuAssets> {
  const assets: MenuAssets = Object.create(null)
  const queue = [...new Set(urls)].values()
  async function load() {
    for (const src of queue) {
      signal?.throwIfAborted()
      try {
        const url = new URL(src, window.location.href)
        if (url.origin !== window.location.origin || !['http:', 'https:', 'blob:'].includes(url.protocol)) continue
        const response = await fetch(url, { mode: 'same-origin', credentials: 'same-origin', redirect: 'error', signal })
        if (!response.ok) continue
        const blob = await response.blob()
        if (!blob.type.startsWith('image/')) continue
        const image = new Image()
        image.decoding = 'async'
        // Freeze the photo bytes along with the catalogue revision, including replaced files.
        image.src = await dataUrl(blob)
        await image.decode()
        if (image.naturalWidth && image.naturalHeight) {
          assets[src] = { image, width: image.naturalWidth, height: image.naturalHeight }
        }
      } catch {
        signal?.throwIfAborted()
        // inspectAssets reports this URL at its actual point of use.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(urls.length, 4) }, load))
  signal?.throwIfAborted()
  return assets
}

export function inspectAssets(pages: LayoutPage[], assets: MenuAssets): string[] {
  const warnings = new Set<string>()
  pages.forEach((page, index) => {
    for (const item of page.items) {
      if (item.type !== 'image') continue
      const asset = assets[item.src]
      const location = 'Página ' + (index + 1) + ' · ' + item.label
      if (!asset) {
        warnings.add(location + ' — imagem indisponível. A área ficará sem foto.')
      } else {
        const ppi = 72 / imageScale(item, asset)
        if (ppi < 300) warnings.add(location + ' — ' + Math.floor(ppi) + ' ppi no tamanho impresso. O recomendado é 300 ppi.')
      }
    }
  })
  return [...warnings]
}
