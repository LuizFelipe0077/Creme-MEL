import { formatOrderNumber } from '../../domain/order-number'
import { CUSTOMER_ORDER_REFRESH_MS } from '../../domain/order-sync'
import { useEffect, useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { ReceiptText } from 'lucide-react'
import { Dialog, DialogTitle } from '../../components/ui/Dialog'
import { money } from '../../domain/types'
import { fetchMenu } from '../../services/catalog'
import { deliveryMessage, hadOrder, notifyOrderTabs, orderLabels, type OrderSummary } from '../../services/checkout'

interface HistoryOrder extends OrderSummary {
  note: string
  items: {
    name: string
    quantity: number
    variant: string
    choices: Record<string, string[]>
    note: string
    totalCents: number
  }[]
}
interface HistoryPage {
  state: 'empty' | 'active' | 'expired'
  orders: HistoryOrder[]
  next: number | null
  expires?: number
}

export default function MyOrders({
  demo,
  token,
  ordering,
  live,
  onClose,
  onExplore,
}: {
  demo: boolean
  token: string
  ordering: boolean
  live: boolean
  onClose(): void
  onExplore(): void
}) {
  const client = useQueryClient()
  const history = useInfiniteQuery({
    queryKey: ['my-orders', token],
    initialPageParam: 0,
    enabled: !demo,
    gcTime: 0,
    staleTime: 0,
    retry: 0,
    queryFn: ({ pageParam }) =>
      fetchMenu<HistoryPage>('/api/me/orders' + (pageParam ? '?before=' + pageParam : ''), {
        cache: 'no-store', headers: { 'X-Table-Token': token },
      }),
    getNextPageParam: (last) => last.next ?? undefined,
    refetchInterval: (q) =>
      live && (q.state.error || q.state.data?.pages.some(page =>
        page.orders.some(order => order.status === 'em_preparacao' || order.unread))) ? CUSTOMER_ORDER_REFRESH_MS : false,
    refetchOnWindowFocus: 'always',
  })
  const first = history.data?.pages[0]
  const [time, setTime] = useState(Date.now)
  useEffect(() => {
    if (!first?.expires) return
    const timer = setTimeout(
      () => {
        setTime(Date.now())
        void history.refetch()
      },
      Math.max(0, first.expires - Date.now()) + 5,
    )
    return () => clearTimeout(timer)
  }, [first?.expires])
  const orders = history.data?.pages.flatMap((p) => p.orders) ?? []
  const expired =
    !demo &&
    (first?.state === 'expired' ||
      (first?.expires && Math.max(time, Date.now()) >= first.expires) ||
      (first?.state === 'empty' && hadOrder()))
  useEffect(() => {
    if (demo || expired || history.isError || !history.data) return
    const pending = history.data.pages.flatMap(p => p.orders)
      .filter(o => o.unread).map(({ id, version }) => ({ id, version }))
    if (!pending.length) return
    let reading = false
    async function acknowledge() {
      if (document.visibilityState !== 'visible' || reading) return
      reading = true
      try {
        for (let i = 0; i < pending.length; i += 100) {
          await fetchMenu('/api/me/order-updates', {
            method: 'POST', headers: { 'X-Table-Token': token, 'Content-Type': 'application/json' },
            body: JSON.stringify(pending.slice(i, i + 100)),
          })
        }
        await client.invalidateQueries({ queryKey: ['order-updates'] })
        notifyOrderTabs()
      } catch {
        // Retry with the next history refresh or when the tab becomes visible.
        reading = false
      }
    }
    void acknowledge()
    document.addEventListener('visibilitychange', acknowledge)
    return () => document.removeEventListener('visibilitychange', acknowledge)
  }, [demo, expired, history.isError, history.data, history.dataUpdatedAt, client])
  return (
    <Dialog kind="cart" onClose={onClose}>
      <div className="drawer-header">
        <span className="eyebrow">Creme &amp; Mel</span>
        <DialogTitle className="dialog-title">Meus pedidos</DialogTitle>
      </div>
      <div className="drawer-scroll cm-history">
        {!demo && history.isPending ? (
          <p role="status">Consultando seus pedidos…</p>
        ) : expired ? (
          <section>
            <h3>Seu histórico temporário expirou.</h3>
            <p>Por privacidade, os pedidos anteriores não estão mais disponíveis neste navegador.</p>
          </section>
        ) : history.isError ? (
          <section>
            <p>Não foi possível consultar os pedidos. Confira sua conexão.</p>
            <button className="quiet-button" onClick={() => history.refetch()}>
              Tentar novamente
            </button>
          </section>
        ) : !orders.length ? (
          <section className="cm-history-empty">
            <ReceiptText size={30} />
            <h3>Você ainda não fez nenhum pedido.</h3>
            <p>Explore o cardápio para fazer seu primeiro pedido.</p>
            {ordering && (
              <button className="primary-button" onClick={onExplore}>
                Explorar cardápio
              </button>
            )}
          </section>
        ) : (
          <>
            {orders.map((o) => (
              <article key={o.id} className="cm-ticket">
                <div>
                  <h3>Pedido #{formatOrderNumber(o.number)}</h3>
                  <b className={'cm-status-' + o.status}>{orderLabels[o.status] || o.status}</b>
                </div>
                <p>
                  {o.table?.name} ·{' '}
                  {new Date(o.createdAt).toLocaleString('pt-BR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                    timeZone: 'America/Sao_Paulo',
                  })}
                </p>
                {o.status === 'em_preparacao' && <p>Seu pedido foi recebido e está sendo preparado.</p>}
                {o.status === 'finalizado' && <p><strong>Seu pedido está pronto!</strong> {deliveryMessage(o.fulfillmentMode, o.table?.name)}</p>}
                {o.status === 'cancelado' && (o.cancellationReasonPublic ? (
                  <p className="cm-cancellation"><strong>Motivo do cancelamento</strong>{o.cancellationReasonPublic}</p>
                ) : <p>Seu pedido foi cancelado. Para mais informações, fale com nossa equipe.</p>)}
                <ul>
                  {o.items.map((i, n) => (
                    <li key={n}>
                      <strong>
                        {i.quantity} × {i.name}
                      </strong>
                      <small>
                        {[i.variant, ...Object.values(i.choices).flat()].filter(Boolean).join(' · ')}
                      </small>
                      {i.note && <small>Observação: {i.note}</small>}
                    </li>
                  ))}
                </ul>
                {o.note && <p>Observação do pedido: {o.note}</p>}
                <div>
                  <span>Total</span>
                  <strong>{money(o.total)}</strong>
                </div>
              </article>
            ))}
            {history.hasNextPage && (
              <button
                className="quiet-button"
                disabled={history.isFetchingNextPage}
                onClick={() => history.fetchNextPage()}
              >
                Ver pedidos anteriores
              </button>
            )}
          </>
        )}
        <p className="cm-privacy">
          Um cookie funcional guarda o acesso temporário aos pedidos deste navegador. Quem compartilha
          este navegador também pode consultá-los.
        </p>
      </div>
    </Dialog>
  )
}
