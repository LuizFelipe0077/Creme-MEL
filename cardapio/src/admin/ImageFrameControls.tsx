import type { ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { ImageFrame } from '../domain/home'
import { Field } from './UI'

export function ImageFrameControls({
  frame,
  onChange,
  children,
}: {
  frame: ImageFrame
  onChange(changes: Partial<ImageFrame>): void
  children?: ReactNode
}) {
  return (
    <>
      <div className={children ? 'adm-two' : undefined}>
        {children}
        <Field label="Ajuste da imagem">
          <select value={frame.fit} onChange={(e) => onChange({ fit: e.target.value as ImageFrame['fit'] })}>
            <option value="contain">Mostrar inteira</option>
            <option value="cover">Preencher e recortar</option>
          </select>
        </Field>
      </div>
      <div className="adm-two">
        <Field label="Posição horizontal" hint={frame.x + '%'}>
          <input type="range" min="-50" max="50" value={frame.x} onChange={(e) => onChange({ x: Number(e.target.value) })} />
        </Field>
        <Field label="Posição vertical" hint={frame.y + '%'}>
          <input type="range" min="-50" max="50" value={frame.y} onChange={(e) => onChange({ y: Number(e.target.value) })} />
        </Field>
      </div>
      <div className="adm-preview-zoom">
        <button className="adm-btn" type="button" aria-label="Diminuir zoom" disabled={frame.zoom <= 50}
          onClick={() => onChange({ zoom: Math.max(50, frame.zoom - 10) })}>
          <Minus size={16} />
        </button>
        <Field label="Zoom da imagem" hint={frame.zoom + '%'}>
          <input type="range" min="50" max="250" value={frame.zoom} onChange={(e) => onChange({ zoom: Number(e.target.value) })} />
        </Field>
        <button className="adm-btn" type="button" aria-label="Aumentar zoom" disabled={frame.zoom >= 250}
          onClick={() => onChange({ zoom: Math.min(250, frame.zoom + 10) })}>
          <Plus size={16} />
        </button>
      </div>
    </>
  )
}
