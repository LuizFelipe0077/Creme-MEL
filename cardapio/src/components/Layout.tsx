import { useEffect, useRef, useState } from 'react'
import { ReceiptText, Search, ShoppingCart, X } from 'lucide-react'
import { imageUrl } from '../data/images'
import type { CartLine } from '../domain/types'
import { money } from '../domain/types'
import { subtotal } from '../domain/menu'
import type { PublicSettings } from '../services/catalog'

export function Header({
  count,
  unread,
  settings,
  current,
  query,
  onQuery,
  go,
  onCart,
  onAbout,
  ordering,
  onHistory,
  showHistory,
}: {
  count: number
  unread: number
  settings?: PublicSettings
  current: string
  query: string
  onQuery(value: string): void
  go(id: string): void
  onCart(): void
  ordering: boolean
  onHistory(): void
  showHistory: boolean
  onAbout(): void
}) {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(() => window.scrollY > 3)
  useEffect(() => {
    const sync = () => setScrolled(window.scrollY > 3)
    window.addEventListener('scroll', sync, { passive: true })
    return () => window.removeEventListener('scroll', sync)
  }, [])
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open) search.current?.focus()
  }, [open])
  return (
    <header className={'cm-header' + (scrolled ? ' is-scrolled' : '')}>
      <div className="cm-header-inner">
        <a
          className="cm-brand"
          href="#inicio"
          onClick={(e) => {
            e.preventDefault()
            go('inicio')
          }}
          aria-label={(settings?.name || 'Creme & Mel') + ', início'}
        >
          <img
            src={settings?.logoUrl || imageUrl('marca-cabecalho.webp')}
            alt={settings?.name || 'Creme & Mel, Sorveteria e Açaí'}
            width="322"
            height="80"
          />
        </a>
        <nav className="cm-nav" aria-label="Navegação principal">
          {[
            ['inicio', 'Início'],
            ['cardapio', 'Cardápio'],
            ['destaques', 'Destaques'],
          ].map(([id, name]) => (
            <button key={id} aria-current={current === id ? 'page' : undefined} onClick={() => go(id)}>
              {name}
            </button>
          ))}
          {settings?.about?.trim() && <button onClick={onAbout}>Sobre</button>}
        </nav>
        <div className="cm-tools">
          <button
            className="cm-search-toggle"
            aria-label="Buscar no cardápio"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Search />}
          </button>
          <label className={'cm-search-field' + (open ? ' is-open' : '')}>
            <Search aria-hidden="true" />
            <input
              type="search"
              ref={search}
              aria-label="Buscar produtos e sabores"
              placeholder="Busque um produto ou sabor..."
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setOpen(false)
                  onQuery('')
                }
              }}
            />
          </label>
          {showHistory && (
            <button
              className="cm-history-trigger"
              title="Meus pedidos"
              onClick={onHistory}
              aria-label={unread ? 'Meus pedidos, ' + unread + (unread === 1 ? ' atualização' : ' atualizações') : 'Meus pedidos'}
            >
              <ReceiptText size={20} />
              {unread > 0 && <b className="cm-order-count" aria-hidden="true">{unread}</b>}
              <span>Meus pedidos</span>
            </button>
          )}
          {ordering && (
            <button
              id="cart-trigger"
              className="cm-cart-button"
              aria-label={'Abrir carrinho, ' + count + (count === 1 ? ' item' : ' itens')}
              onClick={onCart}
            >
              <ShoppingCart />
              <span>Carrinho</span>
              <b>{count}</b>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
export function CartDock({ lines, onClick }: { lines: CartLine[]; onClick(): void }) {
  if (!lines.length) return null
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  return (
    <div className="cm-dock">
      <button onClick={onClick}>
        <ShoppingCart size={18} />
        Ver carrinho · {count} {count === 1 ? 'item' : 'itens'} <strong>{money(subtotal(lines))}</strong>
      </button>
    </div>
  )
}
export function DeveloperFooter() {
  return (
    <p className="cm-developer">
      Desenvolvido por{' '}
      <a href="https://www.lcm-enterprise.com/" target="_blank" rel="noopener noreferrer">
        LCM Enterprise LTDA
      </a>
    </p>
  )
}
export function Footer({ demo, name }: { demo: boolean; name: string }) {
  return (
    <footer className="cm-footer">
      <span>
        {name} · {demo ? 'Modo apresentação' : 'Cardápio digital'}
      </span>
      <DeveloperFooter />
    </footer>
  )
}
