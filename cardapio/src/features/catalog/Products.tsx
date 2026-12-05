import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, ChevronLeft, Grid2X2, SearchX, ShoppingCart, Plus } from 'lucide-react'
import { categoryName, searchProducts } from '../../domain/menu'
import { defaultFeaturedImage } from '../../data/images'
import { money, type Category, type Product } from '../../domain/types'
import { cardPhotoSizes, ProductMedia } from '../../components/Media'
import { CategoryMedia, categoryIcon } from '../../components/CategoryMedia'
import type { FeaturedAppearance, ImageFrame } from '../../domain/home'
import { Dialog, DialogTitle } from '../../components/ui/Dialog'

interface CategoryTile {
  id: string
  name: string
  src?: string
  icon?: string
  frame?: ImageFrame | null
}
const featuredTile: CategoryTile = {
  id: 'destaques',
  name: 'Destaques',
  src: defaultFeaturedImage,
}
const fullMenuTile: CategoryTile = { id: 'todos', name: 'Todo o cardápio' }

export function categoryTiles(categories: Category[], appearance?: FeaturedAppearance): CategoryTile[] {
  const featured = appearance ? { ...featuredTile, src: appearance.imageUrl, frame: appearance.imageFrame } : featuredTile
  return [featured, ...categories.map((category) => ({
    id: category.id,
    name: category.name,
    icon: category.icon,
    src: category.imageUrl,
    frame: category.imageFrame,
  }))]
}

function NavigationCategoryIcon({ tile }: { tile: CategoryTile }) {
  const Icon = tile.id === fullMenuTile.id ? Grid2X2 : categoryIcon(tile.icon, tile.id)
  return <Icon aria-hidden="true" />
}

function imageIntent(id: string, prepare: (id: string) => void) {
  return {
    onMouseEnter: () => prepare(id),
    onFocus: () => prepare(id),
    onPointerDown: () => prepare(id),
  }
}

export function CategoryShortcuts({
  tiles,
  selected,
  choose,
  onIntent,
}: {
  tiles: CategoryTile[]
  selected: string
  choose(id: string): void
  onIntent(id: string): void
}) {
  const row = useRef<HTMLDivElement>(null)
  const [showList, setShowList] = useState(false)
  const [arrows, setArrows] = useState({ back: false, next: false })
  function chooseFromList(id: string) {
    choose(id)
    setShowList(false)
  }
  function measure() {
    const el = row.current
    if (!el) return
    const back = el.scrollLeft > 2
    const next = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setArrows((previous) =>
      previous.back === back && previous.next === next ? previous : { back, next },
    )
  }
  useEffect(() => {
    const el = row.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [tiles])
  function moveByPage(direction: number) {
    const el = row.current
    if (el)
      el.scrollBy({
        left: direction * el.clientWidth * 0.8,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
  }
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const el = row.current
    if (!el) return
    const buttons = Array.from(el.querySelectorAll('button'))
    const current = buttons.indexOf(event.target as HTMLButtonElement)
    if (current < 0) return
    event.preventDefault()
    const index =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : Math.max(0, Math.min(buttons.length - 1, current + (event.key === 'ArrowLeft' ? -1 : 1)))
    const next = buttons[index]
    next.focus({ preventScroll: true })
    const bounds = next.getBoundingClientRect(),
      viewport = el.getBoundingClientRect()
    if (bounds.left < viewport.left) el.scrollLeft += bounds.left - viewport.left - 4
    else if (bounds.right > viewport.right) el.scrollLeft += bounds.right - viewport.right + 4
  }
  return (
    <section className="cm-shortcuts" aria-labelledby="shortcut-heading">
      <div className="cm-shortcut-heading">
        <h2 id="shortcut-heading">Categorias</h2>
        <div className="cm-category-tools">
          {(arrows.back || arrows.next) && (
            <div className="cm-category-arrows">
              <button
                aria-label="Rolar categorias para a esquerda"
                disabled={!arrows.back}
                onClick={() => moveByPage(-1)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Rolar categorias para a direita"
                disabled={!arrows.next}
                onClick={() => moveByPage(1)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
          <button
            type="button"
            className="cm-category-picker"
            aria-label="Abrir lista de categorias"
            aria-haspopup="dialog"
            aria-expanded={showList}
            title="Abrir lista de categorias"
            onClick={() => setShowList(true)}
          >
            <Grid2X2 size={19} aria-hidden="true" />
          </button>
        </div>
      </div>
      {showList && (
        <Dialog kind="categories" onClose={() => setShowList(false)}>
          <div className="cm-sheet">
            <DialogTitle>Categorias</DialogTitle>
            <div className="cm-category-list">
              {[...tiles, fullMenuTile].map((tile) => (
                <button
                  type="button"
                  key={tile.id}
                  aria-pressed={selected === tile.id}
                  {...imageIntent(tile.id, onIntent)}
                  onClick={() => chooseFromList(tile.id)}
                >
                  <NavigationCategoryIcon tile={tile} />
                  <span>{tile.name}</span>
                </button>
              ))}
            </div>
          </div>
        </Dialog>
      )}
      <div
        className="cm-shortcut-row"
        ref={row}
        onKeyDown={keyboard}
        onScroll={measure}
        role="group"
        aria-label="Selecionar categoria"
      >
        {tiles.map((tile) => (
          <button
            key={tile.id}
            aria-label={tile.name}
            title={tile.name}
            className="cm-shortcut"
            aria-pressed={selected === tile.id}
            {...imageIntent(tile.id, onIntent)}
            onClick={() => choose(tile.id)}
          >
            <CategoryMedia {...tile} />
            <span className="cm-shortcut-label">{tile.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
type CardProps = {
  ordering: boolean
  product: Product
  grouped?: boolean
  priority?: boolean
  onOpen(product: Product): void
}
function ProductCard({ ordering, product, grouped, priority, onOpen }: CardProps) {
  const cents = Math.min(...product.variants.map((v) => v.cents))
  const first = product.variants.find((v) => v.cents === cents)
  const name = product.name === 'Cappuccino Gelado — Ice Coffee' ? 'Cappuccino Gelado' : product.name
  const Title = grouped ? 'h4' : 'h3'
  return (
    <article className="cm-product-card catalog-card">
      <button
        aria-label={'Ver ' + product.name}
        className="cm-card-photo"
        onClick={() => onOpen(product)}
      >
        <ProductMedia product={product} editorial priority={priority} sizes={cardPhotoSizes} />
      </button>
      <div className="cm-card-info">
        <span className="cm-card-cat">{categoryName(product)}</span>
        <Title className="cm-card-title">
          <button onClick={() => onOpen(product)}>
            {['kitkat-com-ovomaltine', 'ouro-branco-com-ovomaltine'].includes(product.id) &&
            name.endsWith(' com Ovomaltine') ? (
              <>
                {name.slice(0, -'Ovomaltine'.length)}
                <br />
                Ovomaltine
              </>
            ) : (
              name
            )}
          </button>
        </Title>
        <span className="cm-volume">{first?.label}</span>
        <div className="cm-card-bottom">
          <span className="cm-price">
            {product.variants.length > 1 && <small>A partir de </small>}
            <strong>{money(cents)}</strong>
          </span>
          {ordering && (
            <button
              className="cm-add"
              disabled={!product.available}
              onClick={() => onOpen(product)}
              aria-label={'Personalizar ' + product.name}
            >
              <ShoppingCart size={18} />
              <span>{product.available ? 'Adicionar' : 'Indisponível'}</span>
              <Plus className="cm-add-plus" size={13} />
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
interface CatalogProps {
  ordering: boolean
  products: Product[]
  categories: Category[]
  tiles: CategoryTile[]
  selected: string
  query: string
  choose(id: string): void
  onOpen(product: Product): void
  onIntent(id: string): void
}
export function Catalog({
  ordering,
  products,
  categories,
  tiles,
  selected,
  query,
  choose,
  onOpen,
  onIntent,
}: CatalogProps) {
  const search = query.trim()
  const showFullMenu = !search && selected === 'todos'
  const category = categories.find((c) => c.id === selected)
  const title = search
    ? 'Resultados da busca'
    : selected === 'destaques'
      ? 'Destaques da Creme & Mel'
      : selected === 'todos'
        ? 'Cardápio completo'
        : category?.name || 'Cardápio'
  const matches = search
    ? searchProducts(products, search)
    : selected === 'destaques'
      ? products
          .filter((product) => Number(product.featured) > 0 && product.available)
          .sort((a, b) => Number(a.featured) - Number(b.featured))
      : selected === 'todos'
        ? products
        : products.filter((product) => product.category === selected).sort((a, b) => a.order - b.order)
  const emptyFeatured = !search && selected === 'destaques'
  function renderGrid(items: Product[], grouped = false) {
    return (
      <div className="cm-product-grid">
        {items.map((product, index) => (
          <ProductCard
            ordering={ordering}
            key={product.id}
            product={product}
            grouped={grouped}
            priority={!!category && !search && index === 0}
            onOpen={onOpen}
          />
        ))}
      </div>
    )
  }
  return (
    <section id="cardapio" className="cm-catalog" aria-label="Cardápio">
      <nav className="cm-rail" aria-label="Categorias de produtos">
        {[...tiles, fullMenuTile].map((tile) => (
          <button
            type="button"
            key={tile.id}
            {...imageIntent(tile.id, onIntent)}
            onClick={() => choose(tile.id)}
            aria-current={(!search && tile.id === selected) || undefined}
          >
            <NavigationCategoryIcon tile={tile} />
            <span>{tile.name}</span>
            {tile.id === selected && !search && <ChevronRight className="cm-chevron" aria-hidden="true" />}
          </button>
        ))}
      </nav>
      <div className="cm-products">
        <div className="cm-section-heading">
          <h2 aria-live="polite">{title}</h2>
        </div>
        {!search && category?.description && (
          <p className="cm-category-description">{category.description}</p>
        )}
        {showFullMenu
          ? categories.map((entry) => {
              const items = matches
                .filter((product) => product.category === entry.id)
                .sort((a, b) => a.order - b.order)
              if (!items.length) return null
              const headingId = 'cm-menu-category-' + entry.id
              return (
                <section className="cm-menu-category" key={entry.id} aria-labelledby={headingId}>
                  <h3 id={headingId}>{entry.name}</h3>
                  {renderGrid(items, true)}
                </section>
              )
            })
          : renderGrid(matches)}
        {!matches.length && (
          <div className="empty-state">
            <SearchX />
            <h3>{emptyFeatured ? 'Nenhum destaque por enquanto' : 'Nenhum sabor por aqui'}</h3>
            <p>
              {emptyFeatured
                ? 'Explore as outras categorias do cardápio.'
                : 'Experimente outra categoria ou termo de busca.'}
            </p>
            <button className="primary-button" onClick={() => choose('todos')}>
              Ver todo o cardápio
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
