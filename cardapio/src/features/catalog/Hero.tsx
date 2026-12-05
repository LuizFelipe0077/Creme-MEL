import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { imageUrl } from '../../data/images'
import seed from '../../data/home-banners.json'
import { bannerFrame, type Banner, type BannerDevice } from '../../domain/home'
import type { Product } from '../../domain/types'
import { menuPrefetchBudget } from './prefetch'
import './hero.css'

export const defaultBanners = seed as Banner[]
const media = (path: string) => (path.startsWith('/images/') ? imageUrl(path.slice(8)) : path)

export function BannerVisual({
  banner,
  viewport,
  ordering,
  priority,
  onAction,
  linked = !!banner.productId,
}: {
  banner: Banner
  viewport: BannerDevice
  ordering: boolean
  priority?: boolean
  linked?: boolean
  onAction?(): void
}) {
  const mobile = viewport === 'mobile'
  const title = (!mobile && banner.desktopTitle) || banner.title
  const description = (!mobile && banner.desktopDescription) || banner.description
  const artworkOnly = !title && !description && !banner.eyebrow
  const src = media((mobile && banner.mobileImage) || banner.image)
  const frame = bannerFrame(banner, viewport)
  const button = ordering
    ? linked
      ? banner.button
      : 'Explorar cardápio'
    : linked
      ? 'Ver produto'
      : 'Explorar cardápio'
  const showButton = !!button && (!artworkOnly || !!banner.button)
  const styles = {
    '--banner-fit': frame.fit,
    '--banner-point': banner.positionX + '% ' + banner.positionY + '%',
    '--banner-pan-x': frame.x + '%',
    '--banner-pan-y': frame.y + '%',
    '--banner-zoom': frame.zoom / 100,
  } as CSSProperties
  return (
    <div
      className={
        'cm-banner-visual cm-banner-' +
        viewport +
        ' cm-banner-' +
        frame.layout +
        (artworkOnly ? ' cm-banner-artwork' : '')
      }
      style={styles}
    >
      <div className="cm-banner-stage">
        {src && (
          <div className="cm-banner-media">
            <img
              src={src}
              alt={artworkOnly ? banner.name : ''}
              fetchPriority={priority ? 'high' : 'auto'}
              decoding="async"
              draggable={false}
            />
          </div>
        )}
        {(!artworkOnly || showButton) && (
          <div className="cm-banner-copy">
            {!artworkOnly && (
              <div className="cm-banner-text">
                {banner.eyebrow && <span className="cm-kicker">{banner.eyebrow}</span>}
                {title && <h2 title={title}>{title}</h2>}
                {description && <p title={description}>{description}</p>}
              </div>
            )}
            {showButton && (
              <button type="button" className="cm-honey" onClick={onAction} tabIndex={onAction ? 0 : -1}>
                <span>{button}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {!showButton && onAction && linked && (
          <button
            className="cm-banner-hit"
            type="button"
            onClick={onAction}
            aria-label={banner.name ? (button || 'Ver produto') + ' — ' + banner.name : 'Ver produto'}
          />
        )}
      </div>
    </div>
  )
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const change = () => setMatches(mq.matches)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [query])
  return matches
}

export function Hero({
  banners = defaultBanners,
  products,
  ordering,
  exploreOnly = false,
  onExplore,
  onOpen,
}: {
  banners?: Banner[]
  products: Product[]
  ordering: boolean
  exploreOnly?: boolean
  onExplore(): void
  onOpen(product: Product): void
}) {
  const mobile = useMedia('(max-width: 740px)')
  const compact = useMedia('(max-width: 1024px)')
  const viewport = mobile ? 'mobile' : compact ? 'tablet' : 'desktop'
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const [selected, setSelected] = useState<string>()
  const [transition, setTransition] = useState<{ outgoing: Banner; forward: boolean }>()
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const [gesture, setGesture] = useState(false)
  const [visible, setVisible] = useState(!document.hidden)
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const dots = useRef<HTMLDivElement>(null)
  const suppress = useRef(false)
  const index = Math.max(
    0,
    banners.findIndex((b) => b.id === selected),
  )
  const banner: Banner | undefined = banners[index]
  const next: Banner | undefined = banners[(index + 1) % banners.length]
  const product = products.find((p) => p.id === banner?.productId)
  const linked = !exploreOnly && !!product && (!ordering || product.available)
  const multi = banners.length > 1
  const outgoing = !reduced && transition?.outgoing.id !== banner?.id ? transition?.outgoing : undefined
  function move(step: number) {
    if (!multi) return
    if (!reduced && banner) setTransition({ outgoing: banner, forward: step > 0 })
    setSelected(banners[(index + step + banners.length) % banners.length].id)
  }
  useEffect(() => {
    if (!transition) return
    const timer = window.setTimeout(() => setTransition(undefined), 380)
    return () => window.clearTimeout(timer)
  }, [transition])
  useEffect(() => {
    const rail = dots.current
    const dot = rail?.children[index] as HTMLElement | undefined
    if (!rail || !dot || rail.scrollWidth <= rail.clientWidth) return
    rail.scrollLeft +=
      dot.getBoundingClientRect().left -
      rail.getBoundingClientRect().left -
      (rail.clientWidth - dot.clientWidth) / 2
  }, [index, banners.length])
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const nextUrl = next && media((mobile && next.mobileImage) || next.image)
  useEffect(() => {
    if (!nextUrl || !multi) return
    const timer = window.setTimeout(() => {
      if (!menuPrefetchBudget(false)) return
      const image = new Image()
      image.fetchPriority = 'low'
      image.src = nextUrl
    }, 700)
    return () => window.clearTimeout(timer)
  }, [nextUrl, multi])
  useEffect(() => {
    if (!multi || reduced || hover || focused || gesture || !visible) return
    const timer = window.setTimeout(() => move(1), 7000)
    return () => window.clearTimeout(timer)
  }, [banners, index, multi, reduced, hover, focused, gesture, visible])
  function start(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return
    suppress.current = false
    pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    if (multi) setGesture(true)
  }
  function end(event: PointerEvent<HTMLElement>) {
    const start = pointer.current
    if (!start || start.id !== event.pointerId) return
    pointer.current = null
    setGesture(false)
    const dx = event.clientX - start.x,
      dy = event.clientY - start.y
    if (multi && Math.abs(dx) >= 38 && Math.abs(dx) > 1.25 * Math.abs(dy)) {
      suppress.current = true
      move(dx < 0 ? 1 : -1)
    }
  }
  function cancel() {
    pointer.current = null
    setGesture(false)
  }
  if (!banner) return null
  return (
    <section
      className="cm-banner-carousel"
      aria-label="Campanhas do cardápio"
      aria-roledescription="carrossel"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setHover(true)
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setHover(false)
          cancel()
        }
      }}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) setFocused(true)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
      onKeyDown={(event) => {
        if (!multi || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
        event.preventDefault()
        move(event.key === 'ArrowRight' ? 1 : -1)
      }}
    >
      <div
        className="cm-banner-window"
        onPointerDown={start}
        onPointerUp={end}
        onPointerCancel={cancel}
        onClickCapture={(event) => {
          if (suppress.current && event.detail) {
            event.preventDefault()
            event.stopPropagation()
            suppress.current = false
          }
        }}
      >
        {[...(outgoing ? [outgoing] : []), banner].map((slide) => {
          const current = slide.id === banner.id
          return (
            <div
              key={slide.id}
              className="cm-banner-slide"
              data-slide={outgoing ? (current ? 'enter' : 'exit') : undefined}
              style={{ '--slide-direction': transition?.forward === false ? -1 : 1 } as CSSProperties}
              aria-hidden={!current}
              inert={!current}
            >
              <BannerVisual
                banner={slide}
                viewport={viewport}
                ordering={ordering}
                linked={current ? linked : undefined}
                priority={current && index === 0}
                onAction={
                  current ? () => (linked && product ? onOpen(product) : onExplore()) : undefined
                }
              />
            </div>
          )
        })}
      </div>
      {multi && (
        <div className="cm-banner-controls" aria-label="Controle dos banners">
          <button aria-label="Banner anterior" className="cm-banner-step" onClick={() => move(-1)}>
            <ChevronLeft size={18} />
          </button>
          <div className="cm-banner-dots" ref={dots}>
            {banners.map((item, i) => (
              <button
                key={item.id}
                aria-label={'Exibir ' + (item.name || item.title || 'banner ' + (i + 1))}
                aria-pressed={index === i}
                onClick={() => {
                  if (index !== i) move(i - index)
                }}
              >
                <span />
              </button>
            ))}
          </div>
          <button aria-label="Próximo banner" className="cm-banner-step" onClick={() => move(1)}>
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  )
}
