import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, FileDown, Image as ImageIcon, Type } from 'lucide-react'
import { defaultSelection, loadPrintCatalog, selectPrintCategories, type PrintCatalog } from './catalog'
import { composeMenu, DEFAULT_LAYOUT } from './layout'
import { imageScale, inspectAssets, loadMenuAssets, type MenuAssets } from './assets'
import { PrintMenuPreview } from './Preview'
import ContentPicker from './ContentPicker'
import Presentation, { type PrintOptions } from './Presentation'
import './print-menu.css'

const steps = ['Modelo', 'Conteúdo', 'Apresentação', 'Exportar']
const templates = [
  { id: 'editorial', name: 'Editorial Premium', note: 'Títulos em destaque, fotografias selecionadas e páginas arejadas.', Icon: BookOpen },
  { id: 'classic', name: 'Clássico Elegante', note: 'Tipografia em primeiro plano e divisórias delicadas.', Icon: Type },
  { id: 'photo', name: 'Fotográfico Premium', note: 'Fotografias maiores para valorizar os produtos.', Icon: ImageIcon },
] as const

const emptyAssets: MenuAssets = {}
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

function Generator({ initialCatalog }: { initialCatalog: PrintCatalog }) {
  const [catalog, setCatalog] = useState(initialCatalog)
  const [step, setStep] = useState(0)
  const [selection, setSelection] = useState(defaultSelection)
  const [layout, setLayout] = useState(() => {
    const photo = initialCatalog.products.filter(p => p.imageUrl && p.available)
      .sort((a, b) => (a.featured ?? Infinity) - (b.featured ?? Infinity))[0]
    return { ...DEFAULT_LAYOUT, logo: initialCatalog.logo || DEFAULT_LAYOUT.logo, coverPhoto: photo?.imageUrl || '' }
  })
  const [print, setPrint] = useState<PrintOptions>({
    bleedMm: 3, cropMarks: false, quality: 'standard', duplex: false, booklet: false,
  })
  const [accepted, setAccepted] = useState('')
  const [feedback, setFeedback] = useState('')
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)
  const exportLock = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const sections = useMemo(() => selectPrintCategories(catalog, selection), [catalog, selection])
  const { pages, errors } = useMemo(() => {
    if (!Number.isFinite(layout.margin) || layout.margin < 5 || layout.margin > 18)
      return { pages: [], errors: ['Informe uma margem de segurança entre 5 e 18 mm.'] }
    return composeMenu(sections, { ...layout, highlights: selection.featured })
  }, [layout, sections, selection.featured])
  const bleedValid = Number.isFinite(print.bleedMm) && print.bleedMm >= 0 && print.bleedMm <= 10

  // Only reload photos when their sources or the catalogue revision change.
  const sources = useMemo(() => JSON.stringify([...new Set(pages.flatMap(page =>
    page.items.flatMap(item => item.type === 'image' ? [item.src] : [])))].sort()), [pages])
  const assetKey = catalog.revision + ':' + sources
  const [loaded, setLoaded] = useState<{ key: string; images: MenuAssets; error?: string }>()
  useEffect(() => {
    const ctrl = new AbortController()
    loadMenuAssets(JSON.parse(sources) as string[], ctrl.signal).then(images => {
      if (!ctrl.signal.aborted) setLoaded({ key: assetKey, images })
    }).catch(error => {
      if (!ctrl.signal.aborted) setLoaded({ key: assetKey, images: emptyAssets, error: message(error, 'Falha ao carregar as imagens.') })
    })
    return () => ctrl.abort()
  }, [assetKey, sources])
  const ready = loaded?.key === assetKey
  const images = ready ? loaded.images : emptyAssets
  const warnings = useMemo(() => ready ? inspectAssets(pages, images) : [], [ready, pages, images])
  const coverArea = layout.cover && pages[0]?.items.find(item => item.type === 'image' && item.src === layout.coverPhoto)
  const coverAsset = images[layout.coverPhoto]
  const warnCover = ready && coverArea && coverArea.type === 'image' && (!coverAsset || 72 / imageScale(coverArea, coverAsset) < 300)
  const warningKey = JSON.stringify([catalog.revision, warnings])
  const acknowledged = warnings.length === 0 || accepted === warningKey
  const faults = [...errors]
  if (!sections.length && !faults.length) faults.push('Selecione pelo menos um produto em Conteúdo.')
  if (!bleedValid) faults.push('Informe uma sangria entre 0 e 10 mm por lado.')
  if (ready && loaded.error) faults.push(loaded.error)
  const canExport = ready && pages.length > 0 && !faults.length && acknowledged
  const count = sections.reduce((sum, section) => sum + section.products.length, 0)

  async function download(target: 'review' | 'press') {
    if (!canExport || exportLock.current) return
    exportLock.current = true
    setExporting(true)
    setExportError('')
    setFeedback('Conferindo o catálogo antes de gerar o PDF…')
    try {
      const fresh = await loadPrintCatalog()
      if (!mounted.current) return
      if (fresh.revision !== catalog.revision) {
        setCatalog(fresh)
        setLayout(previous => ({
          ...previous, logo: fresh.logo || DEFAULT_LAYOUT.logo,
          coverPhoto: fresh.products.some(p => p.imageUrl === previous.coverPhoto || p.gallery?.includes(previous.coverPhoto))
            ? previous.coverPhoto : '',
        }))
        setAccepted('')
        setFeedback('O catálogo mudou. Confira os dados atualizados na prévia e clique novamente em baixar.')
        return
      }
      setFeedback('Gerando o PDF…')
      const { exportMenuPdf } = await import('./render')
      const bytes = await exportMenuPdf(pages, { ...print, target }, images)
      if (!mounted.current) return
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type: 'application/pdf' }))
      const anchor = document.createElement('a')
      anchor.href = url
      const template = { editorial: 'Editorial', classic: 'Classico', photo: 'Fotografico' }[layout.template]
      const purpose = target === 'review' ? 'Revisao' : print.booklet ? 'Grafica_Livreto' : 'Grafica'
      anchor.download = 'Creme-e-Mel_Cardapio_' + layout.format + '_' + template + '_' + purpose + '.pdf'
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      setFeedback('PDF gerado. O download foi iniciado.')
    } catch (error) {
      if (mounted.current) {
        setFeedback('')
        setExportError(message(error, 'Falha ao gerar o PDF. Tente novamente.'))
      }
    } finally {
      exportLock.current = false
      if (mounted.current) setExporting(false)
    }
  }

  return <section className="pm-generator" aria-labelledby="pm-title">
    <header className="pm-heading">
      <div><h2 id="pm-title">Cardápio impresso</h2><p>Escolha o modelo e os produtos para gerar o PDF.</p></div>
      <span className="pm-total">{count} {count === 1 ? 'produto' : 'produtos'} · {pages.length} {pages.length === 1 ? 'página' : 'páginas'}</span>
    </header>
    <fieldset disabled={exporting} className="pm-workspace">
      <nav className="pm-steps" aria-label="Etapas do cardápio impresso">
        {steps.map((name, i) => <button key={name} type="button" aria-current={step === i ? 'step' : undefined}
          onClick={() => setStep(i)}>{name}</button>)}
      </nav>
      <div className="pm-workbench">
        <div className="pm-settings">
          {step === 0 && <div className="pm-controls">
            <h3>Escolher modelo</h3>
            <div className="pm-models" role="radiogroup" aria-label="Modelo visual">
              {templates.map(({ id, name, note, Icon }) => <label className="pm-model" key={id}>
                <input name="pm-template" type="radio" value={id} checked={layout.template === id}
                  onChange={() => setLayout({ ...layout, template: id })} />
                <Icon size={21} aria-hidden="true" /><span><strong>{name}</strong><small>{note}</small></span>
              </label>)}
            </div>
          </div>}
          {step === 1 && <ContentPicker catalog={catalog} selection={selection} setSelection={setSelection} />}
          {step === 2 && <Presentation catalog={catalog} layout={layout} setLayout={setLayout} print={print} setPrint={setPrint} />}
          {step === 3 && <div className="pm-controls">
            <h3>Exportar cardápio</h3>
            <p className="pm-help">{layout.format} · {layout.orientation === 'portrait' ? 'Retrato' : 'Paisagem'} · {print.duplex ? 'Frente e verso' : 'Somente frente'}</p>
            {ready && !faults.length && !warnings.length && <p className="pm-notice">Documento pronto para exportar.</p>}
            {warnings.length > 0 && <div className="pm-warnings">
              <details><summary>Avisos de impressão ({warnings.length})</summary>
                <ul>{warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>
              </details>
              {warnCover && <button type="button" className="adm-btn" onClick={() => {
                setLayout({ ...layout, coverPhoto: '' })
                setFeedback('')
              }}>Usar capa tipográfica</button>}
              <label className="adm-check"><input type="checkbox" checked={acknowledged}
                onChange={e => setAccepted(e.target.checked ? warningKey : '')} />Li os avisos de impressão.</label>
            </div>}
            <div className="pm-export">
              <button type="button" className="adm-btn" disabled={!canExport} onClick={() => download('review')}>
                <FileDown size={16} />Baixar PDF de revisão</button>
              <small>Páginas individuais no tamanho final para conferir o conteúdo.</small>
            </div>
            <div className="pm-export">
              <button type="button" className="adm-btn primary" disabled={!canExport} onClick={() => download('press')}>
                <FileDown size={16} />Baixar PDF para gráfica</button>
              <small>{print.booklet ? 'Livreto imposto' : 'Páginas individuais'} com {bleedValid ? print.bleedMm : '—'} mm de sangria.
                {' '}Arquivo RGB. Confirme o perfil de cor e o acabamento com a gráfica.</small>
            </div>
            {feedback && <p className="pm-notice" role="status">{feedback}</p>}
            {exportError && <p className="pm-fault" role="alert">{exportError}</p>}
          </div>}
          <div className="pm-navigation">
            {step > 0 && <button type="button" className="adm-btn" onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Voltar</button>}
            {step < 3 && <button type="button" className="adm-btn primary" onClick={() => setStep(step + 1)}>Continuar<ArrowRight size={15} /></button>}
          </div>
        </div>
        <section className="pm-proof" aria-label="Prévia do cardápio">
          {faults.length > 0 && <div className="pm-fault" role="alert">{faults.map(fault => <p key={fault}>{fault}</p>)}</div>}
          {!ready && !faults.length && <p className="pm-notice" role="status">Carregando as fotografias…</p>}
          {!!pages.length && bleedValid && <PrintMenuPreview pages={pages} images={images} duplex={print.duplex}
            bleedMm={print.bleedMm} cropMarks={print.cropMarks} />}
        </section>
      </div>
    </fieldset>
  </section>
}

export default function PrintMenuSettings() {
  const [catalog, setCatalog] = useState<PrintCatalog>()
  const [failure, setFailure] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    loadPrintCatalog().then(data => { if (current) setCatalog(data) }).catch(error => {
      if (current) setFailure(message(error, 'Falha ao abrir o catálogo.'))
    })
    return () => { current = false }
  }, [attempt])
  if (failure) return <div><p role="alert">{failure}</p><button type="button" className="adm-btn"
    onClick={() => { setFailure(''); setAttempt(attempt + 1) }}>Tentar novamente</button></div>
  if (!catalog) return <p role="status">Carregando o catálogo da loja…</p>
  return <Generator initialCatalog={catalog} />
}
