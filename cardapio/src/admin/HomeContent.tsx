import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, IceCreamCone } from 'lucide-react'
import { api } from './api'
import type { AdminCategory, AdminProduct } from './types'
import { getProductImage } from '../data/images'

export interface Revision<T> {
  value: T
  etag: string
}

export function useHomeContent<T>(path: 'banners' | 'featured') {
  return useQuery({
    queryKey: ['admin', path],
    queryFn: async (): Promise<Revision<T>> => {
      let etag = ''
      const value = await api<T>(path, 'GET', undefined, {
        onRead: (tag) => {
          etag = tag
        },
      })
      return { value, etag }
    },
  })
}

export function moveItem<T>(items: T[], index: number, step: number): T[] {
  const target = index + step
  if (index < 0 || target < 0 || target >= items.length) return items
  const next = [...items]
  next.splice(target, 0, ...next.splice(index, 1))
  return next
}

export function MoveButtons({
  label,
  index,
  length,
  busy,
  onMove,
}: {
  label: string
  index: number
  length: number
  busy?: boolean
  onMove(step: number): void
}) {
  return (
    <>
      <button
        type="button"
        className="adm-icon"
        aria-label={'Subir ' + label}
        title="Subir"
        disabled={busy || index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={16} />
      </button>
      <button
        type="button"
        className="adm-icon"
        aria-label={'Descer ' + label}
        title="Descer"
        disabled={busy || index === length - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={16} />
      </button>
    </>
  )
}

export function ProductIdentity({
  product,
  categories,
  showId = false,
}: {
  product: AdminProduct
  categories: AdminCategory[]
  showId?: boolean
}) {
  const image = product.imageUrl || getProductImage(product.slug || product.id)?.src
  const category = categories.find((c) => c.id === product.category)?.name || product.category
  return (
    <div className="adm-cell-title adm-home-product">
      {image ? (
        <img src={image} alt="" loading="lazy" />
      ) : (
        <span className="adm-thumb">
          <IceCreamCone size={18} />
        </span>
      )}
      <div>
        <strong>{product.name}</strong>
        <small>
          {category}
          {product.status !== 'active'
            ? ' · Produto oculto'
            : !product.available
              ? ' · Indisponível'
              : ''}
        </small>
        {showId && <small className="adm-product-id">ID · {product.id}</small>}
      </div>
    </div>
  )
}
