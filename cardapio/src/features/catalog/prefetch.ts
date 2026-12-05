import { useEffect, useRef } from 'react'
import { cardPhotoSizes, productCardPhoto } from '../../components/Media'
import type { Product } from '../../domain/types'

const KiB = 1024
const idleBudget = 550 * KiB
const sessionBudget = 2 * 1024 * KiB
const maxPhotos = 5

export function menuPrefetchBudget(intent: boolean) {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string; downlink?: number }
  }
  if (document.hidden || !navigator.onLine || connection?.saveData) return 0
  switch (connection?.effectiveType) {
    case 'slow-2g':
    case '2g': return 0
    case '3g': return intent ? 128 * KiB : 0
    case '4g': return intent && (connection.downlink ?? 0) >= 1.5 ? 1250 * KiB : idleBudget
    default: return intent ? 300 * KiB : 0
  }
}

export function useCategoryPrefetch(
  products: Product[],
  tiles: readonly { id: string }[],
  enabled: boolean,
) {
  const prepare = useRef<(id: string) => void>(() => {})
  const used = useRef({ urls: new Set<string>(), bytes: 0, idleBytes: 0 })
  const inFlight = useRef(false)

  useEffect(() => {
    if (!enabled) return
    const session = used.current
    let disposed = false
    let criticalReady = false
    let intent: string | undefined
    let idleHandle: number | undefined
    const idleCategories = tiles.filter(({ id }) => id !== 'destaques').slice(0, 2).map(({ id }) => id)
    const firstProducts = new Map<string, Product>()
    for (const product of products) {
      const previous = firstProducts.get(product.category)
      if (!previous || product.order < previous.order) firstProducts.set(product.category, product)
    }

    function warm(id: string, requested: boolean) {
      if (disposed || inFlight.current || session.urls.size >= maxPhotos) return false
      const budget = menuPrefetchBudget(requested)
      if (!budget) return false
      const product = firstProducts.get(id)
      if (!product) return false
      const { source, mobileSource } = productCardPhoto(product, true)
      if (!source) return false
      const mobile = mobileSource && matchMedia('(max-width: 740px)').matches
      const url = mobile ? mobileSource : source.src
      const estimated = product.imageBytes ?? (url.startsWith('/images/') ? 128 * KiB : Infinity)
      if (!url.startsWith('/') || url.startsWith('//') || session.urls.has(url) ||
          estimated > budget || session.bytes + estimated > sessionBudget ||
          (!requested && session.idleBytes + estimated > idleBudget)) return false
      if (Array.from(document.images).some((image) =>
        image.getAttribute('src') === url || image.currentSrc === new URL(url, location.href).href)) return false

      session.urls.add(url)
      session.bytes += estimated
      if (!requested) session.idleBytes += estimated
      inFlight.current = true
      const image = new Image()
      image.fetchPriority = 'low'
      image.decoding = 'async'
      image.onload = image.onerror = () => {
        inFlight.current = false
        schedule()
      }
      if (!mobile && source.srcSet) {
        image.sizes = cardPhotoSizes
        image.srcset = source.srcSet
      }
      image.src = url
      return true
    }

    function run() {
      idleHandle = undefined
      if (disposed || !criticalReady || inFlight.current) return
      const requested = intent
      intent = undefined
      if (requested && warm(requested, true)) return
      while (idleCategories.length && menuPrefetchBudget(false)) {
        const category = idleCategories.shift()!
        if (warm(category, false)) break
      }
    }

    const supportsIdle = 'requestIdleCallback' in window
    function schedule() {
      if (disposed || !criticalReady || inFlight.current || idleHandle !== undefined) return
      idleHandle = supportsIdle ? window.requestIdleCallback(run, { timeout: 1000 }) : window.setTimeout(run, 180)
    }
    prepare.current = (id) => {
      if (!firstProducts.has(id) || !menuPrefetchBudget(true)) return
      intent = id
      if (criticalReady && warm(id, true)) intent = undefined
      else schedule()
    }

    const afterInitialPaint = window.setTimeout(async () => {
      const visible = Array.from(document.querySelectorAll<HTMLImageElement>('main img')).filter((image) => {
        const bounds = image.getBoundingClientRect()
        return bounds.width > 0 && bounds.bottom > 0 && bounds.top < window.innerHeight
      })
      await Promise.allSettled(visible.map((image) => image.decode()))
      if (disposed) return
      criticalReady = true
      schedule()
    }, 650)
    document.addEventListener('visibilitychange', schedule)
    window.addEventListener('online', schedule)
    return () => {
      disposed = true
      prepare.current = () => {}
      window.clearTimeout(afterInitialPaint)
      if (idleHandle !== undefined) {
        if (supportsIdle) window.cancelIdleCallback(idleHandle)
        else window.clearTimeout(idleHandle)
      }
      document.removeEventListener('visibilitychange', schedule)
      window.removeEventListener('online', schedule)
    }
  }, [enabled, products, tiles])

  return (id: string) => prepare.current(id)
}
