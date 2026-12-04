import { useRef, useState, type Dispatch, type PointerEvent, type ReactNode, type SetStateAction } from 'react'
import { ProductMedia, productGallery } from '../components/Media'
import { getProductGallery, getProductImage } from '../data/images'
import { imageFrameStyle, type ImageFrame, type ProductImageFrames } from '../domain/home'
import { ImageField } from './ImageField'
import { ImageFrameControls } from './ImageFrameControls'
import { useConfirmation } from './UI'
import type { AdminProduct } from './types'

const originalFrame: ImageFrame = { fit: 'cover', x: 0, y: 0, zoom: 100 }
const clampPosition = (value: number) => Math.max(-50, Math.min(50, Math.round(value)))

function ImageAdjustment({ label, kind, value, onChange, children }: {
  label: string
  kind: 'list' | 'detail'
  value?: ImageFrame | null
  onChange(frame: ImageFrame | null): void
  children: ReactNode
}) {
  const frame = value ?? originalFrame
  const confirm = useConfirmation()
  const drag = useRef<{ pointer: number; x: number; y: number; frame: ImageFrame } | null>(null)

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || !event.currentTarget.querySelector('img')) return
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, frame }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current
    const { clientWidth, clientHeight } = event.currentTarget
    if (!origin || origin.pointer !== event.pointerId || !clientWidth || !clientHeight) return
    onChange({
      ...origin.frame,
      x: clampPosition(origin.frame.x + 100 * (event.clientX - origin.x) / clientWidth),
      y: clampPosition(origin.frame.y + 100 * (event.clientY - origin.y) / clientHeight),
    })
  }

  return (
    <details className="adm-image-adjustment">
      <summary>{label}</summary>
      <fieldset className="adm-preview-controls">
        <legend>Prévia no cardápio</legend>
        <div className="adm-product-preview-stage">
          <div
            className={'adm-product-image-preview ' + (kind === 'list' ? 'cm-card-photo' : 'detail-photo')}
            onPointerDown={start}
            onPointerMove={move}
            onLostPointerCapture={() => { drag.current = null }}
          >
            {children}
          </div>
        </div>
        <p className="adm-muted">
          Arraste a foto na prévia ou use os controles de posição e zoom.
          {frame.fit === 'contain' && ' Acima de 100%, a ampliação pode recortar a foto.'}
        </p>
        <ImageFrameControls frame={frame} onChange={(changes) => onChange({ ...frame, ...changes })} />
        <button type="button" className="adm-btn" disabled={!value} onClick={() => confirm({
          title: 'Restaurar enquadramento?',
          message: 'A foto voltará ao enquadramento original no formulário.',
        }, () => onChange(null))}>Restaurar enquadramento</button>
      </fieldset>
    </details>
  )
}

export function MainProductImage({ product, onChange, onBusy }: {
  product: AdminProduct
  onChange: Dispatch<SetStateAction<AdminProduct>>
  onBusy(busy: boolean): void
}) {
  const frames = product.imageFrames
  const setFrame = (kind: 'list' | 'detail', frame: ImageFrame | null) =>
    onChange((current) => ({ ...current, imageFrames: { ...current.imageFrames, [kind]: frame } }))
  const slug = product.slug ?? ''
  return (
    <ImageField
      value={product.imageUrl}
      onChange={(imageUrl) => onChange((current) => ({ ...current, imageUrl }))}
      onBusy={onBusy}
      showThumbnail
      renderPreview={(source) => {
        if (!source && !getProductImage(slug)) return null
        const previewProduct = { ...product, slug, imageUrl: source }
        const detail = productGallery({ ...previewProduct, gallery: [] })[0]
        return <>
          <ImageAdjustment label="Ver ajustes da imagem na lista" kind="list" value={frames?.list} onChange={(frame) => setFrame('list', frame)}>
            <ProductMedia product={previewProduct} editorial />
          </ImageAdjustment>
          {detail && (
            <ImageAdjustment label="Ver ajustes da imagem no produto aberto" kind="detail" value={frames?.detail} onChange={(frame) => setFrame('detail', frame)}>
              <img src={detail.src} alt="" draggable={false} style={imageFrameStyle(detail.frame)} />
            </ImageAdjustment>
          )}
        </>
      }}
    />
  )
}

function GalleryImage({ label, url, frame, onUpload, onAdjust, onBusy }: {
  label: string
  url?: string
  frame?: ImageFrame
  onUpload(next: string, frame: ImageFrame | null): void
  onAdjust(frame: ImageFrame | null): void
  onBusy(busy: boolean): void
}) {
  const [pending, setPending] = useState<{ src: string; frame: ImageFrame | null }>()
  return (
    <ImageField
      label={label}
      value={url}
      onBusy={onBusy}
      onChange={(next, source) => {
        onUpload(next, pending && pending.src === source ? pending.frame : frame ?? null)
        setPending(undefined)
      }}
      showThumbnail
      renderPreview={(source) => {
        if (!source) return null
        const value = pending?.src === source ? pending.frame : frame
        return (
          <ImageAdjustment label={url ? 'Ver ajustes de ' + label.toLowerCase() : 'Ver ajustes da nova foto'} kind="detail" value={value}
            onChange={(adjusted) => source === url ? onAdjust(adjusted) : setPending({ src: source, frame: adjusted })}>
            <img src={source} alt="" draggable={false} style={imageFrameStyle(value)} />
          </ImageAdjustment>
        )
      }}
    />
  )
}

export function ProductGalleryEditor({ product, onChange, onBusy }: {
  product: AdminProduct
  onChange: Dispatch<SetStateAction<AdminProduct>>
  onBusy(busy: boolean): void
}) {
  const gallery = product.gallery ?? []
  const frames: ProductImageFrames = product.imageFrames ?? {}
  const update = (url: string, frame: ImageFrame | null, editGallery?: (urls: string[]) => string[], previousUrl?: string) =>
    onChange((current) => {
      const existing = current.gallery ?? []
      const nextGallery = editGallery ? editGallery(existing) : existing
      const galleryFrames = { ...current.imageFrames?.gallery }
      if (previousUrl && !nextGallery.includes(previousUrl)) delete galleryFrames[previousUrl]
      if (url && frame) galleryFrames[url] = frame
      else if (url) delete galleryFrames[url]
      return { ...current, gallery: nextGallery, imageFrames: { ...current.imageFrames, gallery: galleryFrames } }
    })
  const bundled = product.imageUrl ? [] : getProductGallery(product.slug ?? '').slice(1)
  return (
    <div className="adm-fieldset">
      <h3>Galeria de fotos</h3>
      {bundled.map((photo, index) => (
        <ImageAdjustment key={photo.src} label={`Ver ajustes da foto padrão ${index + 1}`} kind="detail"
          value={frames.gallery?.[photo.src]} onChange={(frame) => update(photo.src, frame)}>
          <img src={photo.src} alt="" draggable={false} style={imageFrameStyle(frames.gallery?.[photo.src])} />
        </ImageAdjustment>
      ))}
      {gallery.map((url, index) => (
        <GalleryImage key={url + ':' + index} label={'Foto ' + (index + 1)} url={url} frame={frames.gallery?.[url]} onBusy={onBusy}
          onAdjust={(frame) => update(url, frame)}
          onUpload={(next, frame) => update(next, frame, (urls) =>
            urls.map((value, i) => i === index ? next : value).filter(Boolean), url)} />
      ))}
      {gallery.length < 8 && (
        <GalleryImage label="Adicionar foto à galeria" onBusy={onBusy} onAdjust={() => {}}
          onUpload={(url, frame) => { if (url) update(url, frame, (urls) => [...urls, url]) }} />
      )}
    </div>
  )
}
