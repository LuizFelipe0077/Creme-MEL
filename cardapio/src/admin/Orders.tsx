import { useEffect, useRef, useState } from 'react'
import { Bell, BellOff, Check, Clock3, Printer, RefreshCw, X } from 'lucide-react'
import { formatOrderNumber } from '../domain/order-number'
import { ADMIN_ORDER_REFRESH_MS } from '../domain/order-sync'
import { api, useAction, useOrders, useResource } from './api'
import { Badge, Confirm, Empty, Feedback, Field, Modal, PageTitle, State } from './UI'
import {
  dateTime,
  labelOrder,
  historyLabels,
  money,
  printLabels,
  type AdminOrder,
  type Item,
  type OrderStatus,
  type Role,
  type Settings,
} from './types'
function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge tone={status === 'em_preparacao' ? 'gold' : status === 'finalizado' ? 'green' : 'red'}>
      {labelOrder[status]}
    </Badge>
  )
}
type StatusChange = 'finalizado' | 'cancelado'

function OrderDetail({ o, onClose, onChange }: {
  o: AdminOrder
  onClose(): void
  onChange(status: StatusChange): void
}) {
  const a = useAction(),
    [reprint, setReprint] = useState(false),
    [reason, setReason] = useState('')
  const completed = o.status === 'finalizado' || o.status === 'cancelado'
  return (
    <Modal
      wide
      title={'Pedido #' + formatOrderNumber(o.number)}
      description={o.table.name + ' · ' + dateTime(o.createdAt)}
      onClose={onClose}
    >
      <div className="adm-pad">
        <div className="adm-actions">
          <StatusBadge status={o.status} />
          <Badge>
            {'Impressão · ' + (printLabels[o.printStatus] || o.printStatus || 'Pendente')}
          </Badge>
        </div>
        <div className="adm-receipt">
          {o.items.map((item, i) => (
            <div key={i} className="adm-receipt-line">
              <span>{item.quantity}×</span>
              <div>
                <strong>{item.name}</strong>
                <small>
                  {[item.variant, ...Object.values(item.choices || {}).flat()]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                {item.note && <p>{item.note}</p>}
              </div>
              <b>{money(item.totalCents)}</b>
            </div>
          ))}
          {o.note && <p>Observação do pedido · {o.note}</p>}
          <div className="adm-total">
            <span>Total registrado</span>
            <strong>{money(o.total)}</strong>
          </div>
        </div>
        <h3>Histórico do pedido</h3>
        {(o.history || []).map((h, i) => (
          <div className="adm-timeline" key={i}>
            <Clock3 size={14} />
            <div>
              <strong>{historyLabels[h.status]}</strong>
              <small>
                {dateTime(h.createdAt)}
                {h.actor ? ' · ' + h.actor : ''}
                {h.reason ? ' · ' + h.reason : ''}
              </small>
            </div>
          </div>
        ))}
        {o.cancellationReasonPublic && (
          <p>
            <strong>Motivo informado ao cliente:</strong> {o.cancellationReasonPublic}
          </p>
        )}
        {reprint && (
          <div className="adm-callout">
            <h3>Emitir uma nova via?</h3>
            <p>Confira o papel e a fila antes de solicitar outra via.</p>
            <Field label="Motivo">
              <textarea
                required
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <div className="adm-actions">
              <button className="adm-btn" onClick={() => setReprint(false)}>
                Voltar
              </button>
              <button
                className="adm-btn primary"
                disabled={!reason.trim() || a.busy}
                onClick={() => void a.run(
                  () => api('orders/' + o.id + '/reprint', 'POST', { reason }),
                  'Reimpressão solicitada.',
                  () => setReprint(false),
                )}
              >
                Confirmar reimpressão
              </button>
            </div>
          </div>
        )}
        <Feedback error={a.error} />
      </div>
      <div className="adm-bottom">
        {!completed && (
          <button
            className="adm-link danger"
            disabled={a.busy || reprint}
            onClick={() => onChange('cancelado')}
          >
            Cancelar pedido
          </button>
        )}
        <button
          className="adm-btn"
          disabled={a.busy || reprint}
          onClick={() => {
            setReason('')
            setReprint(true)
          }}
        >
          <Printer size={15} />
          Reimprimir
        </button>
        {!completed && (
          <button
            className="adm-btn primary"
            disabled={a.busy || reprint}
            onClick={() => onChange('finalizado')}
          >
            Finalizar pedido
          </button>
        )}
      </div>
    </Modal>
  )
}

function OrderStatusDialog({ order, status, onClose }: {
  order: AdminOrder
  status: StatusChange
  onClose(): void
}) {
  const a = useAction()
  const [reason, setReason] = useState('')
  const cancel = status === 'cancelado'
  const invalidReason = /[<>]/.test(reason) || reason.trim().length > 180
  const label = 'Pedido #' + formatOrderNumber(order.number) + ' · ' + order.table.name + '.'
  function perform() {
    void a.run(
      () => api('orders/' + order.id, 'PATCH', {
        status,
        ...(cancel ? { cancellationReasonPublic: reason.trim() } : {}),
      }),
      cancel ? 'Pedido cancelado.' : 'Pedido finalizado.',
      onClose,
    )
  }
  if (!cancel) return (
    <Confirm
      title="Finalizar pedido?"
      message={label + ' O cliente receberá a atualização de que o pedido está pronto.'}
      action="Confirmar finalização"
      busy={a.busy}
      error={a.error}
      onClose={onClose}
      onConfirm={perform}
    />
  )
  return (
    <Modal
      title="Cancelar pedido?"
      description={label + ' O cliente receberá a atualização do cancelamento.'}
      explicitClose
      onClose={() => {
        if (!a.busy) onClose()
      }}
    >
      <div className="adm-pad">
        <Field
          label="Motivo do cancelamento"
          hint={'Opcional e visível ao cliente. ' + reason.length + ' / 180 caracteres'}
        >
          <textarea
            autoFocus
            maxLength={180}
            placeholder="Informe brevemente o motivo do cancelamento."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <Feedback
          error={
            invalidReason
              ? 'Use até 180 caracteres em texto simples, sem marcação HTML.'
              : a.error
          }
        />
      </div>
      <div className="adm-bottom">
        <button className="adm-btn" disabled={a.busy} onClick={onClose}>
          Voltar
        </button>
        <button
          className="adm-btn primary"
          disabled={a.busy || invalidReason}
          onClick={perform}
        >
          {a.busy ? 'Cancelando…' : 'Confirmar cancelamento'}
        </button>
      </div>
    </Modal>
  )
}
export function Orders({ role }: { role: Role }) {
  const [filter, setFilter] = useState('em_preparacao'),
    [open, setOpen] = useState(''),
    [change, setChange] = useState<{ order: AdminOrder; status: StatusChange } | null>(null),
    [sound, setSound] = useState(false)
  const q = useOrders(filter ? { status: filter } : {})
  const latest = useResource<{ number: number }>('orders/latest', { enabled: sound, poll: ADMIN_ORDER_REFRESH_MS })
  const latestNumber = latest.data?.number
  const current = useResource<{ order: AdminOrder }>('orders/' + open, {
    enabled: !!open,
    poll: ADMIN_ORDER_REFRESH_MS,
  })
  const settings = useResource<{ settings: Settings }>('settings', { enabled: role === 'owner' })
  const lastCount = useRef<number | undefined>(undefined),
    audio = useRef<AudioContext | null>(null)
  useEffect(() => {
    if (settings.data?.settings.alertSound) setSound(true)
  }, [settings.data?.settings.alertSound])
  useEffect(
    () => () => {
      void audio.current?.close()
    },
    [],
  )
  useEffect(() => {
    if (latestNumber == null) return
    if (
      lastCount.current != null &&
      sound &&
      audio.current?.state === 'running' &&
      latestNumber > lastCount.current
    ) {
      const ctx = audio.current,
        osc = ctx.createOscillator(),
        gain = ctx.createGain()
      osc.frequency.value = 685
      gain.gain.setValueAtTime(0.035, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start()
      osc.stop(ctx.currentTime + 0.16)
    }
    lastCount.current = latestNumber
  }, [latestNumber, sound])
  const visible = q.data?.pages.flatMap(page => page.orders) || [],
    detail = open ? current.data?.order : undefined
  return (
    <>
      <PageTitle
        title="Pedidos"
        description="Pedidos das últimas 24 horas."
        actions={
          <>
            <button
              className="adm-btn"
              onClick={async () => {
                const enable = !sound || !audio.current
                if (enable) {
                  try {
                    audio.current ??= new AudioContext()
                    await audio.current.resume()
                  } catch {
                    return
                  }
                }
                setSound(enable)
              }}
            >
              {sound && audio.current ? <Bell size={16} /> : <BellOff size={16} />}Som{' '}
              {sound && audio.current ? 'ligado' : 'desligado'}
            </button>
            <button className="adm-btn" onClick={() => q.refetch()} disabled={q.isFetching}>
              <RefreshCw size={16} />
              Atualizar
            </button>
          </>
        }
      />
      <div className="adm-tabs" aria-label="Filtrar pedidos">
        {[['', 'Todos'], ...Object.entries(labelOrder)].map(([id, label]) => (
          <button
            key={id}
            className={filter === id ? 'selected' : ''}
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <State loading={q.isLoading} error={q.error} retry={q.refetch} />
      {!q.isLoading && !q.error && !visible.length && (
        <Empty
          title="Nenhum pedido neste filtro"
        />
      )}
      <OrderCards
        orders={visible}
        openOrder={setOpen}
        changeStatus={filter === 'em_preparacao' ? (order, status) => setChange({ order, status }) : undefined}
      />
      {q.hasNextPage && (
        <button
          className="adm-btn"
          disabled={q.isFetchingNextPage}
          onClick={() => q.fetchNextPage()}
        >
          Carregar mais pedidos
        </button>
      )}
      {open && !detail && (
        <Modal title="Detalhes do pedido" onClose={() => setOpen('')}>
          <div className="adm-pad">
            <State loading={current.isLoading} error={current.error} retry={current.refetch} />
          </div>
        </Modal>
      )}
      {detail && <OrderDetail o={detail} onClose={() => setOpen('')} onChange={(status) => setChange({ order: detail, status })} />}
      {change && <OrderStatusDialog {...change} onClose={() => setChange(null)} />}
    </>
  )
}

const legacyChoiceLabels = new Map([
  ['extras', 'Adicionais'],
  ['sides', 'Acompanhamentos'],
])

function OrderCardItem({ item }: { item: Item }) {
  const { flavor, ...groups } = item.choices
  const category = item.categoryName?.trim()
  return (
    <li className="adm-order-item">
      {category && <p className="adm-order-item-category">{category}</p>}
      <p className="adm-order-item-name"><strong>{item.quantity}×</strong> {item.name}</p>
      {(item.variant || !!flavor?.length) && (
        <p className="adm-order-item-variant">
          {item.variant}
          {flavor?.length ? <>{item.variant && ' · '}<strong>Sabor</strong> {flavor.join(', ')}</> : null}
        </p>
      )}
      {Object.entries(groups).filter(([, names]) => names.length).map(([key, names]) => {
        const label = item.choiceLabels && Object.hasOwn(item.choiceLabels, key)
          ? item.choiceLabels[key]
          : legacyChoiceLabels.get(key) ?? 'Opções escolhidas'
        return <p key={key}><strong>{label}</strong> {names.join(', ')}</p>
      })}
      {item.note && <p className="adm-order-note"><strong>Observação</strong> {item.note}</p>}
      {item.description && <p className="adm-order-description">{item.description}</p>}
    </li>
  )
}

function OrderCards({ orders, openOrder, changeStatus }: {
  orders: AdminOrder[]
  openOrder(id: string): void
  changeStatus?(order: AdminOrder, status: StatusChange): void
}) {
  return (
    <div className="adm-orders-grid">
      {orders.map((order) => (
        <article className="adm-order" key={order.id}>
          <div className="adm-between">
            <strong>#{formatOrderNumber(order.number)}</strong>
            <StatusBadge status={order.status} />
          </div>
          <h3>{order.table.name}</h3>
          <small>{dateTime(order.createdAt)}</small>
          <ul className="adm-order-items">
            {order.items.map((item) => <OrderCardItem key={item.id} item={item} />)}
          </ul>
          {order.note && <p className="adm-order-note"><strong>Observação do pedido</strong> {order.note}</p>}
          <div className="adm-order-footer">
            <small>Impressão · {printLabels[order.printStatus] || order.printStatus || 'Pendente'}</small>
            <div className="adm-between">
              <b>{money(order.total)}</b>
              <div className="adm-order-actions">
                {changeStatus && order.status === 'em_preparacao' && (
                  <>
                    <button type="button" className="adm-btn" aria-label="Finalizar pedido" title="Finalizar pedido"
                      onClick={() => changeStatus(order, 'finalizado')}><Check size={16} /></button>
                    <button type="button" className="adm-btn danger" aria-label="Cancelar pedido" title="Cancelar pedido"
                      onClick={() => changeStatus(order, 'cancelado')}><X size={16} /></button>
                  </>
                )}
                <button className="adm-btn" onClick={() => openOrder(order.id)}>Ver pedido</button>
              </div>
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}
