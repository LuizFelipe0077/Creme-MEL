import { useMemo, type Dispatch, type SetStateAction } from 'react'
import { Field } from '../../admin/UI'
import type { PrintCatalog } from './catalog'
import type { LayoutOptions } from './layout'

export interface PrintOptions {
  duplex: boolean
  booklet: boolean
  bleedMm: number
  cropMarks: boolean
  quality: 'standard' | 'high'
}

type Props = {
  catalog: PrintCatalog
  layout: LayoutOptions
  setLayout: Dispatch<SetStateAction<LayoutOptions>>
  print: PrintOptions
  setPrint: Dispatch<SetStateAction<PrintOptions>>
}

export default function Presentation({ catalog, layout, setLayout, print, setPrint }: Props) {
  const photos = useMemo(() => {
    const options = new Map<string, string>()
    for (const p of catalog.products) {
      if (p.imageUrl && !options.has(p.imageUrl)) options.set(p.imageUrl, p.name)
      p.gallery?.forEach((src, index) => {
        if (src && !options.has(src)) options.set(src, p.name + ' · foto ' + (index + 2))
      })
    }
    return [...options]
  }, [catalog])
  const change = <K extends keyof LayoutOptions>(key: K, value: LayoutOptions[K]) =>
    setLayout(previous => ({ ...previous, [key]: value }))

  return <div className="pm-controls">
    <h3>Apresentação</h3>
    <div className="pm-field-pair">
      <Field label="Formato do papel">
        <select value={layout.format} onChange={e => change('format', e.target.value as LayoutOptions['format'])}>
          <option value="A4">A4 · 210 × 297 mm</option><option value="A5">A5 · 148 × 210 mm</option>
          <option value="A3">A3 · 297 × 420 mm</option>
        </select>
      </Field>
      <Field label="Orientação">
        <select value={layout.orientation} onChange={e => change('orientation', e.target.value as LayoutOptions['orientation'])}>
          <option value="portrait">Retrato</option><option value="landscape">Paisagem</option>
        </select>
      </Field>
    </div>
    <label className="adm-check"><input type="checkbox" checked={layout.cover}
      onChange={e => change('cover', e.target.checked)} />Incluir capa</label>
    {layout.cover && <>
      <Field label="Texto da capa">
        <input value={layout.coverText} onChange={e => change('coverText', e.target.value)} />
      </Field>
      <Field label="Fotografia da capa">
        <select value={layout.coverPhoto} onChange={e => change('coverPhoto', e.target.value)}>
          <option value="">Capa tipográfica, sem fotografia</option>
          {photos.map(([src, name]) => <option value={src} key={src}>{name}</option>)}
        </select>
      </Field>
    </>}
    <label className="adm-check"><input type="checkbox" checked={layout.photos}
      onChange={e => change('photos', e.target.checked)} />Incluir fotografias dos produtos</label>
    <Field label="Descrições">
      <select value={layout.description} onChange={e => change('description', e.target.value as LayoutOptions['description'])}>
        <option value="full">Descrição completa</option><option value="short">Descrição resumida</option>
        <option value="none">Somente nome e preço</option>
      </select>
    </Field>
    <div className="pm-field-pair">
      <Field label="Densidade visual">
        <select value={layout.density} onChange={e => change('density', e.target.value as LayoutOptions['density'])}>
          <option value="airy">Espaçosa</option><option value="compact">Compacta</option>
        </select>
      </Field>
      <Field label="Tipografia">
        <select value={layout.fontSize} onChange={e => change('fontSize', Number(e.target.value))}>
          {[9, 10, 11, 12, 13, 14].map(n => <option key={n} value={n}>{n} pt</option>)}
        </select>
      </Field>
    </div>
    <details className="pm-advanced">
      <summary>Preparação para impressão</summary>
      <div className="pm-controls">
        <Field label="Faces de impressão">
          <select value={print.duplex ? 'duplex' : 'simplex'} onChange={e => {
            const duplex = e.target.value === 'duplex'
            setPrint(p => ({ ...p, duplex, booklet: duplex && p.booklet }))
          }}>
            <option value="simplex">Somente frente</option><option value="duplex">Frente e verso</option>
          </select>
        </Field>
        {print.duplex && <label className="adm-check"><input type="checkbox" checked={print.booklet}
          onChange={e => setPrint({ ...print, booklet: e.target.checked })} />Impor livreto para dobrar ao meio</label>}
        {print.booklet && <p className="pm-help">O PDF para gráfica terá duas páginas por face, na ordem de dobra. A imposição completa as folhas com páginas em branco quando necessário.</p>}
        <div className="pm-field-pair">
          <Field label="Sangria por lado (mm)">
            <input type="number" min="0" max="10" step="0.1"
              value={Number.isFinite(print.bleedMm) ? print.bleedMm : ''}
              onChange={e => setPrint({ ...print, bleedMm: e.target.valueAsNumber })} />
          </Field>
          <Field label="Margem segura (mm)">
            <input type="number" min="5" max="18" step="0.5"
              value={Number.isFinite(layout.margin) ? layout.margin : ''}
              onChange={e => change('margin', e.target.valueAsNumber)} />
          </Field>
        </div>
        <label className="adm-check"><input type="checkbox" checked={print.cropMarks}
          onChange={e => setPrint({ ...print, cropMarks: e.target.checked })} />Marcas de corte</label>
        <Field label="Qualidade das imagens">
          <select value={print.quality} onChange={e => setPrint({ ...print, quality: e.target.value as PrintOptions['quality'] })}>
            <option value="standard">Padrão · até 300 ppi</option><option value="high">Alta · até 450 ppi</option>
          </select>
        </Field>
        <p className="pm-help">Saída em RGB. A gráfica deve validar as cores e fazer a conversão para o perfil CMYK do papel escolhido.</p>
      </div>
    </details>
  </div>
}
