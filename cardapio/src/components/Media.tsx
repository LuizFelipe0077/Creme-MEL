import { useState } from 'react'
import {
  Banana,
  Bean,
  Cherry,
  Coffee,
  CupSoda,
  Dessert,
  Grape,
  IceCreamBowl,
  IceCreamCone,
  Milk,
  Soup,
  Sparkles,
  Wine,
} from 'lucide-react'
import type { Product } from '../domain/types'
import { imageFrameStyle } from '../domain/home'
import { getProductGallery, getProductImage, imageUrl, type MenuImage } from '../data/images'

export const categoryIcons: Record<string, typeof Coffee> = {
  destaques: Sparkles,
  expresso: IceCreamCone,
  confeitados: Grape,
  tigelas: Soup,
  barcas: Banana,
  sorvetes: Dessert,
  copos: IceCreamBowl,
  shakes: Milk,
  especiais: Wine,
  mix: Cherry,
  cafes: Coffee,
  cremes: Bean,
  coffee: Coffee,
  cup: CupSoda,
  icecream: IceCreamCone,
  grape: Grape,
  milk: Milk,
  dessert: Dessert,
}
function upload(src: string, alt: string): MenuImage {
  return { src, srcSet: '', alt, width: 896, height: 630 }
}
type ProductPhotos = Pick<Product, 'id' | 'slug' | 'name' | 'category' | 'imageUrl' | 'imageAlt' | 'imageFrames' | 'gallery'>

export function productGallery(product: ProductPhotos) {
  const initial = product.imageUrl
    ? [upload(product.imageUrl, product.imageAlt || product.name)]
    : getProductGallery(product.slug)
  const photos = [
    ...initial,
    ...[...new Set(product.gallery)]
      .filter((src) => !initial.some((photo) => photo.src === src))
      .map((src) => upload(src, product.imageAlt || product.name)),
  ]
  return photos.map((photo, index) => ({
    ...photo,
    frame: index === 0 && initial.length
      ? product.imageFrames?.detail
      : product.imageFrames?.gallery?.[photo.src],
  }))
}
const studio: Record<string, string> = {
  'kitkat-com-ovomaltine': 'kitkat',
  'ouro-branco-com-ovomaltine': 'ouro',
  'sonho-de-valsa': 'sonho',
  'cappuccino-gelado-ice-coffee': 'cafe',
  'diamante-negro-com-lacta': 'diamante',
}
export const cardPhotoSizes = '(max-width: 700px) 45vw, 270px'

export function productCardPhoto(product: ProductPhotos, editorial: boolean) {
  const illustration = editorial && studio[product.id]
  const source = product.imageUrl
    ? upload(product.imageUrl, product.imageAlt || product.name)
    : illustration
      ? upload(imageUrl('studio-' + illustration + '.webp'), product.name)
      : getProductImage(product.slug)
  const mobileSource =
    !product.imageUrl && (illustration === 'kitkat' || illustration === 'ouro')
      ? imageUrl('studio-' + illustration + '-mobile.webp')
      : undefined
  return { source, mobileSource }
}

export function ProductMedia({
  product,
  sizes = '260px',
  className = '',
  editorial = false,
  priority = false,
}: {
  product: ProductPhotos
  sizes?: string
  className?: string
  editorial?: boolean
  priority?: boolean
}) {
  const { source, mobileSource } = productCardPhoto(product, editorial)
  const [failed, setFailed] = useState('')
  const Icon = categoryIcons[product.category] || CupSoda
  return (
    <div className={'product-media ' + className}>
      {source && failed !== source.src ? (
        <picture>
          {mobileSource && <source media="(max-width: 740px)" srcSet={mobileSource} />}
          <img
            src={source.src}
            srcSet={source.srcSet || undefined}
            sizes={source.srcSet ? sizes : undefined}
            alt={source.alt}
            width={source.width}
            height={source.height}
            loading="lazy"
            fetchPriority={priority ? 'high' : undefined}
            decoding="async"
            style={editorial ? imageFrameStyle(product.imageFrames?.list) : undefined}
            onError={() => setFailed(source.src)}
          />
        </picture>
      ) : (
        <span className="media-placeholder" aria-hidden="true">
          <Icon strokeWidth={1.25} />
        </span>
      )}
    </div>
  )
}
