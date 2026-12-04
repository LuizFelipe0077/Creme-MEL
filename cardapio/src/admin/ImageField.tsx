import { useEffect, useId, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { api } from './api'
import { Feedback, Field, useConfirmation, useConfirmDraftRemoval } from './UI'

export interface ImageFieldHandle {
  uploadPending(): Promise<string | undefined>
}

export function ImageField({
  value,
  onChange,
  label = 'Imagem',
  onBusy,
  maxDimension = 1280,
  renderPreview,
  showThumbnail = false,
  ref,
}: {
  value?: string
  onChange(value: string, pendingSource?: string): void
  label?: string
  onBusy?: (busy: boolean) => void
  maxDimension?: number
  renderPreview?(src: string | undefined): ReactNode
  showThumbnail?: boolean
  ref?: Ref<ImageFieldHandle>
}) {
  const confirm = useConfirmation()
  const confirmRemove = useConfirmDraftRemoval()
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(''),
    [mode, setMode] = useState('fit')
  const [x, setX] = useState(50),
    [y, setY] = useState(50),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const id = useId()
  const selection = useRef(0)
  useImperativeHandle(ref, () => ({ uploadPending: () => upload(false) }))
  useEffect(() => {
    if (!file) {
      setPreview('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  async function select(next?: File) {
    if (!next || busy) return
    const sequence = ++selection.current
    const extension = next.name.split('.').pop()?.toLowerCase() || ''
    const expectedType = ({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'} as Record<string,string>)[extension]
    if (!expectedType || (next.type && next.type !== expectedType) || !next.size || next.size > 12 * 1024 * 1024) {
      setError('Selecione uma imagem JPEG, PNG ou WebP de até 12 MB.')
      if (ref) onBusy?.(false)
      return
    }
    if (ref) onBusy?.(true)
    try {
      const header = new Uint8Array(await next.slice(0, 12).arrayBuffer())
      if (selection.current !== sequence) return
      const matches = (expectedType === 'image/jpeg' && header[0] === 255 && header[1] === 216 && header[2] === 255)
        || (expectedType === 'image/png' && [137,80,78,71,13,10,26,10].every((n,i)=>header[i]===n))
        || (expectedType === 'image/webp' && String.fromCharCode(...header.slice(0,4)) === 'RIFF' && String.fromCharCode(...header.slice(8,12)) === 'WEBP')
      if (!matches) {setError('O conteúdo da imagem não corresponde à extensão do arquivo.');return}
    } catch {
      if (selection.current === sequence) setError('Não foi possível ler o arquivo selecionado.')
      return
    } finally {
      if (ref && selection.current === sequence) onBusy?.(false)
    }
    setError('')
    setFile(next.type ? next : new File([next], next.name, { type:expectedType }))
    setMode('fit')
    setX(50)
    setY(50)
  }
  async function upload(showError: boolean) {
    if (!file || busy) return
    setBusy(true)
    onBusy?.(true)
    setError('')
    try {
      const bitmap = await createImageBitmap(file)
      try {
        let sw = bitmap.width,
          sh = bitmap.height
        if (sw * sh > 48000000) throw Error('A imagem excede 48 megapixels. Reduza suas dimensões.')
        if (mode === 'square') {
          sw = sh = Math.min(sw, sh)
        }
        if (mode === 'wide') {
          sw = Math.min(sw, sh * 1.5)
          sh = Math.min(sh, sw / 1.5)
        }
        const shrink = Math.min(1, maxDimension / Math.max(sw, sh)),
          canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(sw * shrink))
        canvas.height = Math.max(1, Math.round(sh * shrink))
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(
          bitmap,
          ((bitmap.width - sw) * x) / 100,
          ((bitmap.height - sh) * y) / 100,
          sw,
          sh,
          0,
          0,
          canvas.width,
          canvas.height,
        )
        const preserveAlpha = file.type === 'image/png' || (file.type === 'image/webp' && ctx.getImageData(0, 0, canvas.width, canvas.height).data.some((v, i) => (i % 4 === 3) && v < 255))
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error('Falha ao preparar a imagem.'))),
            preserveAlpha?'image/png':'image/jpeg',
            0.86,
          ),
        )
        const form = new FormData()
        form.append('file', blob, preserveAlpha?'foto.png':'foto.jpg')
        const { url } = await api<{ url: string }>('uploads', 'POST', form)
        onChange(url, preview)
        setFile(null)
        return url
      } finally {
        bitmap.close()
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Não foi possível enviar a imagem.'
      if (!showError) throw Error(message)
      setError(message)
    } finally {
      setBusy(false)
      onBusy?.(false)
    }
  }
  return (
    <div className="adm-image-field" data-photo-pending={file ? 'true' : undefined}>
      <span>{label}</span>
      <div
        className="adm-image-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          select(e.dataTransfer.files[0])
        }}
      >
        {(!renderPreview || showThumbnail) && (preview || value) && (
          <img
            src={preview || value}
            alt={'Prévia de ' + label.toLowerCase()}
            style={{
              aspectRatio: mode === 'square' ? '1' : mode === 'wide' ? '1.5' : 'auto',
              objectFit: mode === 'fit' ? 'contain' : 'cover',
              objectPosition: x + '% ' + y + '%',
            }}
          />
        )}
        <label className="adm-btn" htmlFor={id}>
          <ImagePlus size={16} />
          {value ? 'Substituir imagem' : 'Escolher imagem'}
        </label>
        <input
          id={id}
          className="adm-visually-hidden"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(e) => {
            select(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {value && !file && (
          <button
            className="adm-icon"
            type="button"
            aria-label={'Remover ' + label}
            onClick={() => confirmRemove(label.toLowerCase(), () => onChange(''))}
          >
            <Trash2 size={16} />
          </button>
        )}
        {!value && !file && <small>Ou arraste uma foto para cá.</small>}
      </div>
      {renderPreview?.(preview || value)}
      {file && (
        <div className="adm-image-tools">
          {!renderPreview && (
            <Field label="Enquadramento">
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="fit">Imagem inteira</option>
                <option value="square">Quadrado</option>
                <option value="wide">Horizontal 3 × 2</option>
              </select>
            </Field>
          )}
          {mode !== 'fit' && (
            <>
              <Field label="Posição horizontal">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={x}
                  onChange={(e) => setX(Number(e.target.value))}
                />
              </Field>
              <Field label="Posição vertical">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={y}
                  onChange={(e) => setY(Number(e.target.value))}
                />
              </Field>
            </>
          )}
          <div className="adm-actions">
            <button type="button" className="adm-btn" disabled={busy} onClick={() => setFile(null)}>
              Descartar foto
            </button>
            <button type="button" className="adm-btn primary" disabled={busy} onClick={() =>
              confirm({
                title: 'Aplicar imagem?',
                message: 'A foto será enviada e ficará disponível neste formulário.',
                action: 'Confirmar envio',
              }, () => { void upload(true) })
            }>
              {busy ? 'Enviando…' : 'Aplicar imagem'}
            </button>
          </div>
        </div>
      )}
      <Feedback error={error} />
    </div>
  )
}
