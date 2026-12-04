import { formatOrderNumber } from '../domain/order-number'
import { useEffect, useState } from 'react'
import {
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Printer as PrinterIcon,
  QrCode,
  RefreshCw,
  ReceiptText,
} from 'lucide-react'
import { api, downloadApi, saveBlob, useAction, useOrders, useResource } from './api'
import { Badge, Confirm, Empty, Feedback, Field, Form, Modal, PageTitle, State, useConfirmEdit } from './UI'
import {
  dateTime,
  labelOrder,
  labelStatus,
  money,
  type AdminOrder,
  type Settings,
  type Status,
  type TableRecord,
} from './types'
import { exportQR, qrPdf, tableArtwork, tableUrl } from './qr'

function TableForm({ initial, onClose }: { initial: TableRecord | null; onClose(): void }) {
  const [number, setNumber] = useState(initial?.number ?? 1),
    [name, setName] = useState(initial?.name || ''),
    [note, setNote] = useState(initial?.note || '')
  const [status, setStatus] = useState<Status>(initial?.status || 'active'),
    [count, setCount] = useState(1),
    action = useAction()
  return (
    <Modal title={initial ? 'Editar mesa' : 'Cadastrar mesas'} onClose={onClose}>
      <Form
        onSubmit={() =>
          action.run(
            () => {
              if (!initial && count > 1) return api('tables/batch', 'POST', { start: number, count })
              return api('tables' + (initial ? '/' + initial.id : ''), initial ? 'PATCH' : 'POST', {
                number,
                name: name.trim() || 'Mesa ' + String(number).padStart(2, '0'),
                note,
                status,
              })
            },
            count > 1 ? 'Mesas cadastradas.' : 'Mesa salva com sucesso.',
            onClose,
          )
        }
        busy={action.busy}
        error={action.error}
        submit={initial ? 'Salvar mesa' : 'Cadastrar'}
        onCancel={onClose}
      >
        <div className="adm-two">
          <Field label={count > 1 ? 'Número inicial' : 'Número da mesa'}>
            <input
              required
              type="number"
              min="1"
              max="9999"
              value={number}
              onChange={(e) => setNumber(Number(e.target.value))}
            />
          </Field>
          {!initial && (
            <Field label="Quantidade de mesas">
              <input
                required
                type="number"
                min="1"
                max="100"
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
              />
            </Field>
          )}
        </div>
        {count === 1 ? (
          <>
            <Field label="Nome exibido">
              <input
                value={name}
                placeholder={'Mesa ' + String(number).padStart(2, '0')}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Status">
              <select value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                {Object.entries(labelStatus).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Observação interna">
              <textarea value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        ) : (
          <p className="adm-callout">
            Serão criadas {count} mesas, da {number} à {number + count - 1}. Numerações existentes
            impedem o cadastro do lote.
          </p>
        )}
      </Form>
    </Modal>
  )
}
function TableHistory({ table, onClose }: { table: TableRecord; onClose(): void }) {
  const q=useOrders({tableId:table.id})
  const detail=useResource<{table:TableRecord;summary?:{total:number;open:number;orders:number}}>('tables/'+table.id,{poll:30000})
  const orders=q.data?.pages.flatMap(page => page.orders)||[],summary=detail.data?.summary
  return (
    <Modal wide title={'Pedidos · ' + table.name} onClose={onClose}>
      <div className="adm-pad">
        <State loading={q.isLoading} error={q.error} retry={q.refetch} />
        {orders.length > 0 ? (
          <>
            {summary&&<p className="adm-callout">Total registrado sem cancelados · <strong>{money(summary.total)}</strong> · {summary.open} em aberto</p>}
            {orders.map((o) => (
              <div key={o.id} className="adm-list-row">
                <div>
                  <strong>Pedido #{formatOrderNumber(o.number)}</strong>
                  <small>
                    {dateTime(o.createdAt)} · {labelOrder[o.status]}
                  </small>
                </div>
                <b>{money(o.total)}</b>
              </div>
            ))}
            {q.hasNextPage&&<button className="adm-btn" disabled={q.isFetchingNextPage} onClick={()=>q.fetchNextPage()}>Carregar pedidos anteriores</button>}
          </>
        ) : (
          !q.isLoading && !q.error && <Empty title="Esta mesa ainda não fez pedidos" />
        )}
      </div>
    </Modal>
  )
}
function QRPreview({
  table,
  settings,
  onClose,
}: {
  table: TableRecord
  settings: Settings
  onClose(): void
}) {
  const [image, setImage] = useState(''),
    [failure, setFailure] = useState(''),
    action = useAction()
  useEffect(() => {
    let alive = true,
      url = ''
    tableArtwork(table, settings)
      .then(({ source }) => {
        if (!alive) return
        url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }))
        setImage(url)
      })
      .catch((e) => {
        if (alive) setFailure(String(e.message))
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [table, settings])
  async function print() {
    if (!image) return
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;left:-10000px;width:1px;height:1px;border:0'
    document.body.append(frame)
    try {
      const doc = frame.contentDocument!,
        style = doc.createElement('style'),
        side = settings.qrSizeMm + 2 * settings.qrBleedMm
      style.textContent =
        '@page{margin:0;size:' +
        side +
        'mm ' +
        side +
        'mm}body{margin:0}img{display:block;width:' +
        side +
        'mm;}'
      doc.head.append(style)
      const img = doc.createElement('img')
      img.src = image
      doc.body.append(img)
      await img.decode()
      frame.contentWindow!.focus()
      frame.contentWindow!.print()
    } finally {
      window.setTimeout(() => frame.remove(), 60000)
    }
  }
  return (
    <Modal title={'QR Code · ' + table.name} onClose={onClose}>
      <div className="adm-pad">
        <Feedback error={failure || action.error} />
        {image && (
          <>
            <img className="adm-qr-art" src={image} alt={'Arte do QR Code para ' + table.name} />
            <a
              className="adm-link"
              href={tableUrl(table, settings.publicUrl)}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={15} />
              Abrir cardápio da mesa
            </a>
          </>
        )}
        {!settings.publicUrl && (
          <p className="adm-muted">
            A arte usa o endereço desta instalação. Configure a URL pública HTTPS antes de imprimir para
            a loja.
          </p>
        )}
      </div>
      <div className="adm-bottom">
        {(['svg', 'png'] as const).map((f) => (
          <button
            key={f}
            className="adm-btn"
            disabled={action.busy || !image}
            onClick={() => action.run(() => exportQR(table, settings, f))}
          >
            {f.toUpperCase()}
          </button>
        ))}
        <button
          className="adm-btn"
          disabled={action.busy || !image}
          onClick={() =>
            action.run(async () =>
              saveBlob(await qrPdf([table], settings), 'mesa-' + table.number + '.pdf'),
            )
          }
        >
          PDF
        </button>
        <button
          className="adm-btn primary"
          disabled={!image || action.busy}
          onClick={() => action.run(print)}
        >
          <PrinterIcon size={15} />
          Imprimir
        </button>
      </div>
    </Modal>
  )
}
export function Tables() {
  const confirmEdit = useConfirmEdit()
  const q = useResource<{ tables: TableRecord[] }>('tables'),
    setting = useResource<{ settings: Settings }>('settings')
  const [form, setForm] = useState<TableRecord | null | undefined>(undefined),
    [qr, setQr] = useState<TableRecord | null>(null),
    [rotate, setRotate] = useState<TableRecord | null>(null),
    [history, setHistory] = useState<TableRecord | null>(null)
  const [selected, setSelected] = useState<string[]>([]),
    [showArchived, setShowArchived] = useState(false)
  const action = useAction(),
    tables = q.data?.tables || [],
    settings = setting.data?.settings,
    active = tables.filter((t) => t.status === 'active'),
    visible = tables.filter((t) => showArchived || t.status !== 'archived')
  const chosen = active.filter((t) => selected.includes(t.id))
  return (
    <>
      <PageTitle
        title="Mesas e QR Codes"
        description="Vincule cada pedido à mesa e prepare as artes para impressão."
        actions={
          <button className="adm-btn primary" onClick={() => setForm(null)}>
            <Plus size={16} />
            Cadastrar mesas
          </button>
        }
      />
      <div className="adm-panel">
        <div className="adm-filters">
          <label className="adm-check">
            <input
              type="checkbox"
              checked={!!active.length && chosen.length === active.length}
              onChange={(e) => setSelected(e.target.checked ? active.map((t) => t.id) : [])}
            />
            Selecionar ativas
          </label>
          <label className="adm-check">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Mostrar arquivadas
          </label>
          <button
            className="adm-btn"
            disabled={!chosen.length || !settings || action.busy}
            onClick={() =>
              settings &&
              action.run(async () => saveBlob(await qrPdf(chosen, settings), 'mesas-creme-e-mel.pdf'))
            }
          >
            <Download size={15} />
            PDF do lote{chosen.length ? ' (' + chosen.length + ')' : ''}
          </button>
          <button
            className="adm-btn"
            disabled={!chosen.length || !settings || action.busy}
            onClick={() =>
              settings &&
              action.run(async () => {
                const { strToU8, zipSync } = await import('fflate')
                const files: Record<string, Uint8Array> = {}
                for (const t of chosen) {
                  files['mesa-' + t.number + '.svg'] = strToU8((await tableArtwork(t, settings)).source)
                }
                saveBlob(
                  new Blob([new Uint8Array(zipSync(files)).buffer], { type: 'application/zip' }),
                  'artes-das-mesas.zip',
                )
              })
            }
          >
            SVG em lote
          </button>
          <button
            className="adm-link"
            disabled={action.busy}
            onClick={() => action.run(() => downloadApi('export/tables', 'mesas.json'))}
          >
            Exportar cadastro
          </button>
        </div>
        <Feedback error={action.error} />
        <State
          loading={q.isLoading || setting.isLoading}
          error={q.error || setting.error}
          retry={() => {
            void q.refetch()
            void setting.refetch()
          }}
        />
        {visible.length ? (
          <div className="adm-table-grid">
            {visible.map((t) => (
              <div className="adm-table-card" key={t.id}>
                <div className="adm-between">
                  <label className="adm-check">
                    <input
                      aria-label={'Selecionar ' + t.name}
                      type="checkbox"
                      disabled={t.status !== 'active'}
                      checked={chosen.some((a) => a.id === t.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked ? [...selected, t.id] : selected.filter((v) => v !== t.id),
                        )
                      }
                    />
                    <b>{t.name}</b>
                  </label>
                  <Badge tone={t.status === 'active' ? 'green' : 'neutral'}>
                    {labelStatus[t.status]}
                  </Badge>
                </div>
                {t.note && <p>{t.note}</p>}
                <div className="adm-actions">
                  <button
                    className="adm-btn"
                    disabled={!settings || t.status !== 'active'}
                    onClick={() => setQr(t)}
                  >
                    <QrCode size={16} />
                    QR Code
                  </button>
                  <button
                    className="adm-icon"
                    aria-label={'Histórico de ' + t.name}
                    title="Ver pedidos"
                    onClick={() => setHistory(t)}
                  >
                    <ReceiptText size={16} />
                  </button>
                  <button
                    className="adm-icon"
                    aria-label={'Editar ' + t.name}
                    title="Editar mesa"
                    onClick={() => confirmEdit('“' + t.name + '”', () => setForm(t))}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="adm-icon"
                    aria-label={'Regerar QR de ' + t.name}
                    title="Regerar QR"
                    disabled={t.status !== 'active'}
                    onClick={() => {
                      action.clear()
                      setRotate(t)
                    }}
                  >
                    <RefreshCw size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          !q.isLoading &&
          !q.error && (
            <Empty
              title="Nenhuma mesa nesta lista"
              description="Cadastre uma mesa para gerar o primeiro QR Code."
            />
          )
        )}
      </div>
      {form !== undefined && <TableForm initial={form} onClose={() => setForm(undefined)} />}
      {qr && settings && <QRPreview table={qr} settings={settings} onClose={() => setQr(null)} />}
      {history && <TableHistory table={history} onClose={() => setHistory(null)} />}
      {rotate && (
        <Confirm
          title="Regerar QR Code?"
          message={'O QR atual de ' + rotate.name + ' será revogado. Substitua a arte que está na mesa.'}
          action="Regerar QR Code"
          onClose={() => setRotate(null)}
          onConfirm={() =>
            action.run(
              () => api('tables/' + rotate.id + '/rotate', 'POST', {}),
              'Novo QR gerado.',
              () => setRotate(null),
            )
          }
          busy={action.busy}
          error={action.error}
        />
      )}
    </>
  )
}
