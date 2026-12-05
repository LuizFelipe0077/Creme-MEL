import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query'
import { Check, MapPin, X } from 'lucide-react'
import { ConsultationNotice, type Notice } from './components/ConsultationNotice'
import { Footer, Header, CartDock } from './components/Layout'
import { Dialog, DialogTitle } from './components/ui/Dialog'
import { Hero } from './features/catalog/Hero'
import { Catalog, CategoryShortcuts, categoryTiles } from './features/catalog/Products'
import { useCategoryPrefetch } from './features/catalog/prefetch'
import { lineKey, productById } from './domain/menu'
import { CUSTOMER_ORDER_REFRESH_MS } from './domain/order-sync'
import type { CartLine, Product } from './domain/types'
import { catalogService, lastCatalog, fetchMenu, getTableToken, presentationMode } from './services/catalog'
import { OrderNotice, type OrderNoticeData } from './features/cart/OrderNotice'
import { ensureGuest, notifyOrderTabs } from './services/checkout'
import { initializeCart, useCart } from './store/cart'
import './styles/customer.css'

const ProductSheet = lazy(() => import('./features/product/ProductSheet'))
const Cart = lazy(() => import('./features/cart/Cart'))
const MyOrders = lazy(() => import('./features/cart/MyOrders'))
type Panel =
  | { type: 'product'; product: Product; existing?: CartLine }
  | { type: 'cart' | 'about' | 'history' }
  | null
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 20_000 } } })
class Recovery extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <main className="empty-state">
        <h1>O cardápio precisa recarregar</h1>
        <button className="primary-button" onClick={() => location.reload()}>
          Recarregar cardápio
        </button>
      </main>
    ) : (
      this.props.children
    )
  }
}
function Menu() {
  const token = getTableToken()
  const demo = presentationMode()
  const scope = demo ? 'apresentacao' : token || 'publico'
  const catalog = useQuery({
    queryKey: ['public-menu', scope],
    queryFn: async () => {
      const data = await catalogService.list()
      data.products = data.products.map((p) => ({
        ...p,
        maxQuantity: Math.min(p.maxQuantity, data.settings.maxQuantity),
        available: p.available && p.minQuantity <= data.settings.maxQuantity,
      }))
      initializeCart(data.products, data.categories, scope, data.settings.maxNote)
      return data
    },
    placeholderData: lastCatalog,
    refetchInterval: q => q.state.error ? 8000 : 60000,
    refetchOnReconnect: true,
  })
  const table = useQuery({
    queryKey: ['table', token],
    queryFn: () => catalogService.table(token),
    enabled: !!token && !demo,
    refetchInterval: q => q.state.error ? 8000 : 60000,
    refetchOnWindowFocus: 'always',
  })
  const validTable = !!table.data?.table && !table.isError
  const tableHeaders = { 'X-Table-Token': token }
  const [selected, setSelected] = useState('destaques')
  const [current, setCurrent] = useState('cardapio')
  const [query, setQuery] = useState('')
  const [panel, setPanel] = useState<Panel>(null)
  const [toast, setToast] = useState('')
  const availability = useQuery({
    queryKey: ['table-ordering'],
    queryFn: () =>
      fetchMenu<{ mode?: 'cloud'; active: boolean; enabled: boolean; leaseRemainingMs?: number; notice: Notice | null; refreshInMs: number | null }>(
        '/api/ordering',
        { cache: 'no-store' },
      ),
    enabled: !demo,
    retry: false,
    staleTime: 0,
    refetchInterval: q => !token && q.state.data?.mode === 'cloud' && !q.state.error ? 60000 : 8000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })
  const [elapsedLease, setElapsedLease] = useState(0)
  useEffect(() => {
    const remaining = availability.data?.leaseRemainingMs
    if (remaining == null) return
    const timer = setTimeout(() => setElapsedLease(availability.dataUpdatedAt), Math.min(300000, Math.max(0, remaining)))
    return () => clearTimeout(timer)
  }, [availability.dataUpdatedAt, availability.data?.leaseRemainingMs])
  const active = availability.data?.active === true && !availability.isError && elapsedLease !== availability.dataUpdatedAt
  const ordering = (demo && location.protocol === 'file:') || (active && validTable && catalog.isSuccess && !catalog.isPlaceholderData && availability.data?.enabled === true)
  useEffect(() => {
    const delay = availability.data?.refreshInMs
    if (delay == null || delay > 8000) return
    const timer = setTimeout(() => void availability.refetch(), delay + 50)
    return () => clearTimeout(timer)
  }, [availability.dataUpdatedAt])
  const tracking = active && validTable && !!catalog.data?.settings.tracking
  const [preparing, setPreparing] = useState<OrderNoticeData | null>(null)
  const [dismissed, setDismissed] = useState('')
  const preparingId = useRef('')
  const updates = useQuery({
    queryKey: ['order-updates', token],
    enabled: !demo && tracking,
    queryFn: async ({ signal }) => {
      const checkedPreparingId = preparingId.current
      const params = checkedPreparingId ? '?preparing=' + encodeURIComponent(checkedPreparingId) : ''
      const data = await fetchMenu<{
        unread: number
        watching: boolean
        expires: number | null
        preparingActive?: boolean
        notification?: OrderNoticeData | null
      }>('/api/me/order-updates' + params, {
        cache: 'no-store',
        headers: tableHeaders,
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      return { ...data, checkedPreparingId }
    },
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: (q) =>
      panel?.type !== 'history' && (q.state.error || q.state.data?.watching) ? CUSTOMER_ORDER_REFRESH_MS : false,
  })
  const { mutate: acknowledge } = useMutation({
    mutationFn: ({ id, version }: OrderNoticeData) => fetchMenu('/api/me/order-updates', {
      method: 'POST', headers: { ...tableHeaders, 'Content-Type': 'application/json' }, body: JSON.stringify([{ id, version }]),
    }),
    retry: 2,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['order-updates'] })
      notifyOrderTabs()
    },
  })
  useEffect(() => {
    if (demo || !tracking || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('creme-mel-order-updates')
    channel.onmessage = () => {
      void client.invalidateQueries({ queryKey: ['order-updates'] })
      void client.invalidateQueries({ queryKey: ['my-orders'] })
    }
    return () => channel.close()
  }, [demo, tracking])
  const [expiredAt, setExpiredAt] = useState(0)
  const expires = updates.data?.expires
  useEffect(() => {
    if (!expires) return
    const timer = setTimeout(() => {
      setExpiredAt(expires)
      preparingId.current = ''
      setPreparing(null)
      void client.invalidateQueries({ queryKey: ['order-updates'] })
    }, Math.max(0, expires - Date.now()))
    return () => clearTimeout(timer)
  }, [expires])
  const validUpdates = tracking && expires && expires > Math.max(expiredAt, Date.now())
  const latest = validUpdates ? updates.data?.notification : null
  const noticeKey = (notice: OrderNoticeData) => notice.id + ':' + notice.version
  const noLongerPreparing = preparing && updates.data?.checkedPreparingId === preparing.id
    && !updates.data.preparingActive
  const candidate = active && validTable ? latest ?? (noLongerPreparing ? null : preparing) : null
  const notice = candidate && noticeKey(candidate) !== dismissed ? candidate : null
  const unread = validUpdates ? Math.max(0, (updates.data?.unread ?? 0) - Number(!!latest && noticeKey(latest) === dismissed)) : 0
  function dismissNotice() {
    if (!notice) return
    setDismissed(noticeKey(notice))
    preparingId.current = ''
    setPreparing(null)
    if (notice.status !== 'em_preparacao') acknowledge(notice)
  }
  const previousMode = useRef<boolean | undefined>(undefined)
  useEffect(() => {
    if (ordering && previousMode.current === false && !demo && catalog.data) void catalog.refetch()
    if (availability.data) previousMode.current = ordering
  }, [ordering])
  useEffect(() => {
    if (active && validTable) {
      try {
        sessionStorage.removeItem('creme-mel.receipt.' + token)
      } catch {
        /* Storage may be disabled. */
      }
      void ensureGuest().catch(() => {})
    }
  }, [token, validTable, active])
  async function checkMode() {
    if (demo) return true
    await table.refetch({ throwOnError: true })
    const result = await availability.refetch({ throwOnError: true })
    return !!result.data?.enabled
  }
  const { lines, save } = useCart()
  const menu = catalog.isError ? lastCatalog() : catalog.data ?? lastCatalog()
  const { products, categories, settings, featuredAppearance } = menu
  const tiles = useMemo(() => categoryTiles(categories, featuredAppearance), [categories, featuredAppearance])
  const activeCategory =
    selected === 'todos' || tiles.some((tile) => tile.id === selected) ? selected : 'destaques'
  const preparePhotos = useCategoryPrefetch(products, tiles, !demo && catalog.isSuccess && !catalog.isPlaceholderData)
  const photoIntent = (id: string) => { if (id !== activeCategory) preparePhotos(id) }
  const count = lines.reduce((sum, line) => sum + line.quantity, 0)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3200)
    return () => clearTimeout(timer)
  }, [toast])
  const scrollMenu = () =>
    requestAnimationFrame(() => document.getElementById('cardapio')?.scrollIntoView({ block: 'start' }))
  function choose(id: string) {
    setPanel(null)
    setQuery('')
    setSelected(id)
    setCurrent(id === 'destaques' ? 'destaques' : 'cardapio')
  }
  function go(id: string) {
    if (id === 'inicio') {
      setQuery('')
      setSelected('destaques')
      setCurrent('inicio')
      window.scrollTo({ top: 0 })
      return
    }
    choose(id === 'cardapio' ? 'todos' : id)
    scrollMenu()
  }
  function search(value: string) {
    setQuery(value)
    setCurrent('cardapio')
    if (value) scrollMenu()
  }
  function openProduct(product: Product) {
    setToast('')
    setPanel({ type: 'product', product })
  }
  function closePanel() {
    if (panel?.type === 'history') void client.invalidateQueries({ queryKey: ['order-updates'] })
    setPanel(panel?.type === 'product' && panel.existing ? { type: 'cart' } : null)
  }
  const openCart = () => {
    if (!ordering) return
    if (!demo) void availability.refetch()
    setToast('')
    setPanel({ type: 'cart' })
  }
  const tableName = table.data?.table?.name
  return (
    <div id="inicio" className={'cm-shop' + (ordering && lines.length ? ' cm-has-dock' : '')}>
      <a className="skip-link" href="#cardapio">
        Pular para o cardápio
      </a>
      <Header
        count={count}
        unread={unread}
        showHistory={(active && validTable) || ordering}
        onHistory={() => setPanel({ type: 'history' })}
        ordering={ordering}
        settings={settings}
        current={current}
        query={query}
        onQuery={search}
        go={go}
        onCart={openCart}
        onAbout={() => setPanel({ type: 'about' })}
      />
      <main className="cm-main">
        {!demo && !active ? <ConsultationNotice notice={{ title: 'Cardápio disponível para consulta', message: 'Neste momento, os pedidos são realizados diretamente com nossa equipe.' }} />
          : validTable && availability.data?.notice && <ConsultationNotice notice={availability.data.notice} />}
        <div role="status" aria-atomic="true">
          {notice ? <OrderNotice notice={notice} dismiss={dismissNotice} /> : token && !demo && (
            <div className="cm-service-bar">
              <span>
                <MapPin size={16} aria-hidden="true" />
                {table.isError ? 'Esta mesa não está disponível para pedidos no momento.' : tableName || 'Verificando mesa…'}
              </span>
              {table.isError && <a className="quiet-button" href="/">Abrir cardápio</a>}
            </div>
          )}
        </div>
        <Hero
          banners={menu.banners}
          ordering={ordering}
          exploreOnly={!validTable && !ordering}
          products={products}
          onExplore={() => go('cardapio')}
          onOpen={openProduct}
        />
        <CategoryShortcuts
          tiles={tiles}
          selected={query.trim() ? '' : activeCategory}
          choose={choose}
          onIntent={photoIntent}
        />
        <Catalog
          ordering={ordering}
          products={products}
          categories={categories}
          tiles={tiles}
          selected={activeCategory}
          query={query}
          choose={choose}
          onIntent={photoIntent}
          onOpen={openProduct}
        />
      </main>
      <Footer demo={demo} name={settings?.name || 'Creme & Mel'} />
      {ordering && <CartDock lines={lines} onClick={openCart} />}
      <Suspense
        fallback={
          <span role="status" className="loading-panel">
            Carregando…
          </span>
        }
      >
        {panel?.type === 'product' && (
          <ProductSheet
            key={panel.product.id}
            ordering={ordering}
            product={panel.product}
            existing={panel.existing}
            maxNote={settings?.maxNote}
            onClose={closePanel}
            onSave={(line) => {
              if (!save(line, panel.existing ? lineKey(panel.existing) : undefined)) return false
              closePanel()
              if (panel.existing) setToast('Item atualizado')
              return true
            }}
          />
        )}
        {panel?.type === 'cart' && settings && ordering && (
          <Cart
            token={token}
            table={table.data?.table}
            settings={settings}
            demo={demo}
            checkMode={checkMode}
            refresh={() =>
              Promise.all([catalog.refetch(), ...(token && !demo ? [table.refetch()] : [])])
            }
            onSent={({ order }) => {
              if (order.status === 'em_preparacao') {
                preparingId.current = order.id
                setPreparing({ ...order, tableName: order.table?.name })
              }
              void client.invalidateQueries({ queryKey: ['order-updates'] })
              setPanel(null)
              requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'instant' }))
            }}
            onClose={closePanel}
            onExplore={() => go('todos')}
            onEdit={(line) => {
              const product = productById.get(line.productId)
              if (product) setPanel({ type: 'product', product, existing: line })
            }}
          />
        )}
        {panel?.type === 'cart' && !settings && (
          <Dialog onClose={closePanel}>
            <div className="cm-sheet">
              <DialogTitle>Carrinho</DialogTitle>
              <p>Carregue o cardápio para acessar seu carrinho.</p>
              <button
                className="primary-button"
                onClick={() => {
                  closePanel()
                  catalog.refetch()
                }}
              >
                Tentar novamente
              </button>
            </div>
          </Dialog>
        )}
        {panel?.type === 'history' && ((validTable && active) || ordering) && (
          <MyOrders
            token={token}
            live={!!settings?.tracking}
            demo={demo}
            ordering={ordering}
            onClose={closePanel}
            onExplore={() => go('todos')}
          />
        )}
        {panel?.type === 'cart' && settings && !ordering && (
          <Dialog onClose={closePanel}>
            <div className="cm-sheet">
              <DialogTitle>Pedidos temporariamente indisponíveis</DialogTitle>
              <p>O envio de pedidos está indisponível. Você pode continuar consultando o cardápio.</p>
              <button className="quiet-button" onClick={closePanel}>
                Voltar ao cardápio
              </button>
            </div>
          </Dialog>
        )}
      </Suspense>
      {panel?.type === 'about' && (
        <Dialog onClose={closePanel}>
          <div className="cm-sheet">
            <DialogTitle>Sobre {settings?.name}</DialogTitle>
            <p>{settings?.about}</p>
          </div>
        </Dialog>
      )}
      <div className="toast-region" role="status" aria-live="polite">
        {ordering && toast && !panel && (
          <div className="toast">
            <Check size={17} />
            {toast}
            <button onClick={openCart}>Ver carrinho</button>
            <button aria-label="Fechar aviso" onClick={() => setToast('')}>
              <X size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
export default function App() {
  return (
    <Recovery>
      <QueryClientProvider client={client}>
        <Menu />
      </QueryClientProvider>
    </Recovery>
  )
}
