import { formatOrderNumber } from '../../domain/order-number'
import { CheckCircle2, Clock3, X, XCircle } from 'lucide-react'
import { deliveryMessage, type FulfillmentMode } from '../../services/checkout'

export interface OrderNoticeData {
  id: string
  version: number
  number: number | string
  status: 'em_preparacao' | 'finalizado' | 'cancelado'
  tableName?: string
  fulfillmentMode: FulfillmentMode
  hasReason?: boolean
}

export function OrderNotice({ notice, dismiss }: { notice: OrderNoticeData; dismiss(): void }) {
  const labels = {
    em_preparacao: 'em andamento',
    finalizado: 'pronto!',
    cancelado: 'cancelado',
  }
  const Icon = { em_preparacao: Clock3, finalizado: CheckCircle2, cancelado: XCircle }[
    notice.status
  ]
  const title = 'Pedido #' + formatOrderNumber(notice.number) + ' ' + labels[notice.status]
  const message =
    notice.status === 'finalizado'
      ? deliveryMessage(notice.fulfillmentMode, notice.tableName, true)
      : notice.status === 'cancelado' && notice.hasReason
        ? 'Motivo em Meus pedidos.'
        : ''
  return (
    <div className={'cm-service-bar cm-order-notice cm-order-notice-' + notice.status}>
      <Icon size={16} aria-hidden="true" />
      <strong>{title}</strong>
      {message && <span className="cm-order-notice-message">{message}</span>}
      <button
        type="button"
        className="cm-order-notice-close"
        aria-label={'Dispensar aviso · ' + title}
        onClick={dismiss}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  )
}
