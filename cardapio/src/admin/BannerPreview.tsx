import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Monitor, Smartphone, Tablet } from 'lucide-react'
import { BannerVisual } from '../features/catalog/Hero'
import { bannerFrame, type Banner, type BannerDevice, type BannerFrame } from '../domain/home'
import { Field, useConfirmation } from './UI'
import { ImageFrameControls } from './ImageFrameControls'

const sizes = [
  { id: 'desktop', name: 'Desktop', width: 1280, icon: Monitor },
  { id: 'tablet', name: 'Tablet', width: 768, icon: Tablet },
  { id: 'mobile', name: 'Smartphone', width: 390, icon: Smartphone },
] as const
const frameMarkup =
  '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prévia do banner</title></head><body style="margin:0;overflow:hidden"><main id="banner" class="cm-shop" style="min-height:0" inert></main></body></html>'

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)))

export function BannerPreview({
  banner,
  onFrameChange,
}: {
  banner: Banner
  onFrameChange(device: BannerDevice, frame?: BannerFrame): void
}) {
  const confirm = useConfirmation()
  const [device, setDevice] = useState<(typeof sizes)[number]>(sizes[0])
  const [mount, setMount] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(300)
  const [consultation, setConsultation] = useState(false)
  const consultationHintId = useId()
  const [available, setAvailable] = useState(0)
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: number
    device: BannerDevice
    frame: BannerFrame
    startX: number
    startY: number
    width: number
    height: number
  } | null>(null)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!mount) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height) setHeight(Math.ceil(entry.contentRect.height))
    })
    observer.observe(mount)
    return () => observer.disconnect()
  }, [mount])
  const scale = Math.min(1, available / device.width)
  const frame = bannerFrame(banner, device.id)
  function patchFrame(changes: Partial<BannerFrame>) {
    onFrameChange(device.id, { ...frame, ...changes })
  }
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    const media = mount?.querySelector('.cm-banner-media')?.getBoundingClientRect()
    if (!media || !scale) return
    const surface = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - surface.left) / scale
    const y = (event.clientY - surface.top) / scale
    if (x < media.left || x > media.right || y < media.top || y > media.bottom) return
    drag.current = {
      id: event.pointerId,
      device: device.id,
      frame,
      startX: event.clientX,
      startY: event.clientY,
      width: media.width * scale,
      height: media.height * scale,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function dragImage(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || start.id !== event.pointerId || start.device !== device.id) return
    onFrameChange(start.device, {
      ...start.frame,
      x: clamp(start.frame.x + (100 * (event.clientX - start.startX)) / start.width, -50, 50),
      y: clamp(start.frame.y + (100 * (event.clientY - start.startY)) / start.height, -50, 50),
    })
  }
  return (
    <section className="adm-campaign-preview">
      <h3>Prévia do banner</h3>
      <div className="adm-tabs" role="group" aria-label="Dispositivo da prévia">
        {sizes.map((size) => (
          <button
            type="button"
            key={size.name}
            aria-pressed={device.name === size.name}
            onClick={() => setDevice(size)}
          >
            <size.icon size={15} />
            {size.name}
          </button>
        ))}
      </div>
      <div>
        <label className="adm-check">
          <input
            type="checkbox"
            checked={consultation}
            aria-describedby={consultationHintId}
            onChange={(e) => setConsultation(e.target.checked)}
          />
          Prévia em modo consulta
        </label>
        <p id={consultationHintId} className="adm-muted">
          Simula o cardápio com pedidos indisponíveis. O botão passa a mostrar “Ver produto”. Essa opção
          afeta apenas a prévia.
        </p>
        {!banner.productId && (
          <p className="adm-muted">Selecione um produto na aba Destino para salvar a campanha.</p>
        )}
      </div>
      <div className="adm-preview-area" ref={host}>
        <div
          className="adm-preview-surface"
          style={{ width: device.width * scale, height: height * scale }}
          onPointerDown={startDrag}
          onPointerMove={dragImage}
          onLostPointerCapture={() => {
            drag.current = null
          }}
        >
          <iframe
            title={'Prévia em ' + device.name}
            srcDoc={frameMarkup}
            tabIndex={-1}
            style={{ width: device.width, height, transform: 'scale(' + scale + ')' }}
            onLoad={(e) => {
              const doc = e.currentTarget.contentDocument
              if (!doc) return
              document.head
                .querySelectorAll('style,link[rel="stylesheet"]')
                .forEach((sheet) => doc.head.append(sheet.cloneNode(true)))
              setMount(doc.getElementById('banner'))
            }}
          />
        </div>
      </div>
      <fieldset className="adm-preview-controls">
        <legend>Enquadramento · {device.name}</legend>
        <p className="adm-muted">
          Arraste a imagem na prévia ou use os controles. Cada dispositivo tem seu próprio ajuste.
        </p>
        <ImageFrameControls frame={frame} onChange={patchFrame}>
          <Field label="Composição">
            <select
              value={frame.layout}
              onChange={(e) => patchFrame({ layout: e.target.value as BannerFrame['layout'] })}
            >
              <option value="inset">Foto em moldura</option>
              <option value="editorial">Imagem integrada ao fundo</option>
            </select>
          </Field>
        </ImageFrameControls>
        <button
          className="adm-btn"
          type="button"
          disabled={!banner.frames?.[device.id]}
          onClick={() =>
            confirm({
              title: 'Restaurar enquadramento de ' + device.name + '?',
              message: 'Os ajustes deste dispositivo serão substituídos no formulário.',
            }, () => onFrameChange(device.id))
          }
        >
          Restaurar enquadramento de {device.name}
        </button>
      </fieldset>
      {mount &&
        createPortal(
          <BannerVisual banner={banner} viewport={device.id} ordering={!consultation} linked />,
          mount,
        )}
    </section>
  )
}
