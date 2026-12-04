import { useRef, type PointerEvent, type Ref } from 'react'
import { CategoryMedia, categoryIcon, categoryIconOptions } from '../components/CategoryMedia'
import type { ImageFrame } from '../domain/home'
import type { Category } from '../domain/types'
import { ImageField, type ImageFieldHandle } from './ImageField'
import { ImageFrameControls } from './ImageFrameControls'
import { Field, useConfirmation } from './UI'
import type { AdminCategory } from './types'

const defaultFrame: ImageFrame = { fit: 'contain', x: 0, y: 0, zoom: 100 }
const clampPosition = (value: number) => Math.max(-50, Math.min(50, Math.round(value)))
type AppearanceChanges = Partial<Pick<Category, 'imageUrl' | 'imageFrame'>>

export function CategoryIconField({
  category,
  onChange,
}: {
  category: AdminCategory
  onChange(icon: string): void
}) {
  const Icon = categoryIcon(category.icon, category.id)
  return (
    <Field label="Ícone" hint="Usado quando a categoria não tem foto.">
      <div className="adm-category-icon-field">
        <span className="adm-thumb"><Icon size={21} aria-hidden="true" /></span>
        <select value={category.icon} onChange={(e) => onChange(e.target.value)}>
          {categoryIconOptions.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
    </Field>
  )
}

export function CategoryAppearance({
  category,
  onChange,
  onBusy,
  photo,
  previewToggleLabel,
}: {
  category: Category
  onChange(changes: AppearanceChanges): void
  onBusy(busy: boolean): void
  photo: Ref<ImageFieldHandle>
  previewToggleLabel?: string
}) {
  const confirm = useConfirmation()
  const frame = category.imageFrame ?? defaultFrame
  const drag = useRef<{ pointer: number; x: number; y: number; frame: ImageFrame } | null>(null)

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || !event.currentTarget.querySelector('img')) return
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, frame }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveImage(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    const image = event.currentTarget.querySelector('img')
    if (!start || start.pointer !== event.pointerId || !image?.offsetWidth || !image.offsetHeight) return
    onChange({ imageFrame: {
      ...start.frame,
      x: clampPosition(start.frame.x + 100 * (event.clientX - start.x) / image.offsetWidth),
      y: clampPosition(start.frame.y + 100 * (event.clientY - start.y) / image.offsetHeight),
    } })
  }

  return (
    <ImageField
      ref={photo}
      value={category.imageUrl}
      onBusy={onBusy}
      showThumbnail={!!previewToggleLabel}
      onChange={(imageUrl) => onChange(imageUrl ? { imageUrl } : {
        imageUrl,
        imageFrame: null,
      })}
      renderPreview={(source) => {
        const preview = (
          <fieldset className="adm-preview-controls adm-category-preview">
            <legend>Prévia no cardápio</legend>
            <div className="adm-category-preview-board">
              <div
                className={'cm-shortcut cm-category-card-preview' + (source ? ' is-adjustable' : '')}
                onPointerDown={source ? startDrag : undefined}
                onPointerMove={moveImage}
                onLostPointerCapture={() => { drag.current = null }}
              >
                <CategoryMedia id={category.id} icon={category.icon} src={source} frame={source ? frame : undefined} eager />
                <span className="cm-shortcut-label">{category.name.trim() || 'Nome da categoria'}</span>
              </div>
            </div>
            {source && (
              <>
                <p className="adm-muted">
                  Arraste a foto na prévia ou use os controles de posição e zoom.
                  {source !== category.imageUrl && ' Você pode enviar a foto ao salvar.'}
                </p>
                <ImageFrameControls frame={frame} onChange={(changes) => onChange({ imageFrame: { ...frame, ...changes } })} />
                <button type="button" className="adm-btn" disabled={!category.imageFrame}
                  onClick={() => confirm({
                    title: 'Restaurar enquadramento?',
                    message: 'A foto voltará ao enquadramento original no formulário.',
                  }, () => onChange({ imageFrame: null }))}>
                  Restaurar enquadramento
                </button>
              </>
            )}
          </fieldset>
        )
        return previewToggleLabel ? (
          <details className="adm-image-adjustment">
            <summary>{previewToggleLabel}</summary>
            {preview}
          </details>
        ) : preview
      }}
    />
  )
}
