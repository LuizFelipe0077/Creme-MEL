import { useRef, useState } from 'react'
import { BookOpen, Check, Pencil, ReceiptText, ShoppingBag, Trash2 } from 'lucide-react'
import { Dialog, DialogTitle } from '../../components/ui/Dialog'
import { Quantity } from '../../components/ui/Quantity'
import { ProductMedia } from '../../components/Media'
import { lineKey, lineTotal, productById, subtotal, unitPrice } from '../../domain/menu'
import { money, type CartLine } from '../../domain/types'
import { useCart } from '../../store/cart'
import { buildReview, type CartReview } from '../../services/orders'
import { MenuRequestError, type PublicSettings, type Table } from '../../services/catalog'
import { sendOrder, type PricedLine, type Receipt } from '../../services/checkout'

export default function Cart({
  onClose,
  onExplore,
  onEdit,
  table,
  token,
  settings,
  demo,
  refresh,
  checkMode,
  onSent,
}: {
  table?: Table
  token: string
  settings: PublicSettings
  demo: boolean
  checkMode(): Promise<boolean>
  refresh(): Promise<unknown>
  onSent(receipt: Receipt): void
  onClose(): void
  onExplore(): void
  onEdit(line: CartLine): void
}) {
  const { lines, changeQuantity, remove, clear } = useCart()
  const [confirmClear, setConfirmClear] = useState(false)
  const [order, setOrder] = useState<CartReview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [pricedLines, setPricedLines] = useState<PricedLine[]>([])
  const sending = useRef(false)
  const emptyCartAction = useRef<HTMLButtonElement>(null)
  const blocked = demo
    ? ''
    : !table
      ? 'Escaneie o QR Code da sua mesa para enviar o pedido.'
      : settings.receiving !== 'open'
        ? settings.message || 'O recebimento de pedidos está pausado.'
        : ''
  async function confirm() {
    if (sending.current || blocked || !order || !pricedLines.length || demo) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      if (!(await checkMode())) return
      const receipt = await sendOrder(token, pricedLines, note.trim())
      clear()
      onSent(receipt)
    } catch (e) {
      if (e instanceof MenuRequestError && [400, 404, 409, 410, 422].includes(e.status)) {
        if (e.code === 'ORDERING_DISABLED') await checkMode().catch(() => false)
        await refresh()
        setOrder(null)
      }
      setError(e instanceof Error ? e.message : 'Não foi possível enviar. Tente novamente.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  async function review() {
    setError('')
    if (lines.length > settings.maxLines) {
      setError('O pedido permite até ' + settings.maxLines + ' combinações de produtos.')
      return
    }
    setBusy(true)
    try {
      if (!(await checkMode())) return
      const snapshot = buildReview(lines)
      setPricedLines(
        lines.map((line) => ({
          ...line,
          expectedUnitCents: unitPrice(productById.get(line.productId)!, line),
        })),
      )
      setOrder(snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confira seu carrinho e tente novamente.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      kind="cart"
      onClose={() => {
        if (!sending.current) onClose()
      }}
    >
      <div className="drawer-header">
        <span className="eyebrow">
          <span />
          Creme &amp; Mel
        </span>
        <DialogTitle className="dialog-title">{order ? 'Revisar pedido' : 'Seu carrinho'}</DialogTitle>
      </div>
      {order ? (
        <>
          <div className="drawer-scroll">
            <div className="demo-notice" role="status">
              <Check size={20} />
              <p>
                {demo
                  ? 'Modo apresentação. Esta revisão é uma simulação.'
                  : table
                    ? 'Você está fazendo um pedido para ' + table.name + '.'
                    : 'Escaneie o QR Code da sua mesa para enviar.'}
              </p>
            </div>
            <h3 className="summary-heading">Itens do pedido</h3>
            {note.trim() && <p className="cm-order-hint">Observação do pedido · {note.trim()}</p>}
            {order.items.map((item, i) => (
              <div className="review-item" key={i}>
                <div>
                  <strong>
                    {item.quantity} × {item.name}
                  </strong>
                  <p>{[item.variant, ...item.selections].filter(Boolean).join(' · ')}</p>
                  {item.note && <p>Observação · {item.note}</p>}
                </div>
                <b>{money(item.totalCents)}</b>
              </div>
            ))}
          </div>
          <div className="drawer-footer">
            <div className="total-row">
              <span>Total do pedido</span>
              <strong>{money(order.total)}</strong>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {!demo && blocked && <p className="cm-order-hint">{blocked}</p>}
            {!demo && (
              <button className="primary-button" disabled={busy || !!blocked} onClick={confirm}>
                {busy ? 'Enviando…' : 'Confirmar envio do pedido'}
              </button>
            )}
            <button
              className="quiet-button"
              disabled={busy}
              onClick={() => {
                setOrder(null)
                setError('')
              }}
            >
              Voltar ao carrinho
            </button>
          </div>
        </>
      ) : !lines.length ? (
        <div className="empty-state empty-cart">
          <div className="empty-icon">
            <ShoppingBag size={32} />
          </div>
          <h3>Seu carrinho está vazio</h3>
          <p>Escolha um sabor para começar.</p>
          <button ref={emptyCartAction} className="primary-button" onClick={onExplore}>
            <BookOpen size={17} />
            Explorar cardápio
          </button>
        </div>
      ) : (
        <>
          <div className="drawer-scroll">
            <div className="cart-toolbar">
              <span>
                {lines.reduce((sum, l) => sum + l.quantity, 0)}{' '}
                {lines.reduce((sum, l) => sum + l.quantity, 0) === 1 ? 'item' : 'itens'}
              </span>
              <button className="text-button" onClick={() => setConfirmClear(true)}>
                <Trash2 size={15} />
                Limpar carrinho
              </button>
            </div>
            {lines.map((line) => {
              const key = lineKey(line)
              const product = productById.get(line.productId)!
              return (
                <article className="cart-line" key={key}>
                  <ProductMedia product={product} sizes="82px" />
                  <div>
                    <h3>{product.name}</h3>
                    <p>{[line.variant, ...(line.choices.flavor ?? [])].join(' · ')}</p>
                    {line.choices.sides?.length > 0 && (
                      <p>Acompanhamentos · {line.choices.sides.join(', ')}</p>
                    )}
                    {line.choices.extras?.length > 0 && (
                      <p>Adicionais · {line.choices.extras.join(', ')}</p>
                    )}
                    {product.groups
                      .filter(
                        (group) =>
                          !['sides', 'extras', 'flavor'].includes(group.id) &&
                          line.choices[group.id]?.length,
                      )
                      .map((group) => (
                        <p key={group.id}>
                          {group.label} · {line.choices[group.id].join(', ')}
                        </p>
                      ))}
                    {line.note && <p className="line-note">Observação · {line.note}</p>}
                    <small>{money(unitPrice(product, line))} por unidade</small>
                    <div className="line-tools">
                      <Quantity
                        value={line.quantity}
                        min={product.minQuantity}
                        max={product.maxQuantity}
                        onChange={(n) => changeQuantity(key, n)}
                      />
                      <button
                        className="round"
                        aria-label={'Editar ' + product.name}
                        onClick={() => onEdit(line)}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        className="round"
                        aria-label={'Remover ' + product.name}
                        onClick={() => remove(key)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  <b className="line-total">{money(lineTotal(line))}</b>
                </article>
              )
            })}
            {settings.maxNote > 0 && (
              <label className="cm-order-note">
                Observação do pedido <small>Opcional</small>
                <textarea
                  rows={2}
                  value={note}
                  maxLength={settings.maxNote}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Alguma observação para a equipe?"
                />
              </label>
            )}
          </div>
          <div className="drawer-footer">
            <div className="total-row">
              <span>Subtotal</span>
              <strong aria-live="polite">{money(subtotal(lines))}</strong>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary-button" disabled={busy} onClick={review}>
              <ReceiptText size={18} />
              Revisar pedido
            </button>
            <button className="text-button" onClick={onExplore}>
              Continuar escolhendo
            </button>
          </div>
        </>
      )}
      {confirmClear && (
        <Dialog kind="confirmation" fallbackFocus={emptyCartAction} onClose={() => setConfirmClear(false)}>
          <div className="cm-sheet">
            <DialogTitle>Remover todos os itens?</DialogTitle>
            <div className="cart-clear-actions">
              <button type="button" className="quiet-button" onClick={() => setConfirmClear(false)}>
                Manter itens
              </button>
              <button type="button" className="primary-button" onClick={() => {
                clear()
                setConfirmClear(false)
              }}>
                Sim, limpar
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </Dialog>
  )
}
