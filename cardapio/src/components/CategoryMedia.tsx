import { useState } from 'react'
import { CupSoda } from 'lucide-react'
import type { ImageFrame } from '../domain/home'
import { categoryIcons } from './Media'

export const categoryIconOptions = [
  ['expresso', 'Açaí Expresso'],
  ['copos', 'Copos Especiais'],
  ['confeitados', 'Açaís Confeitados'],
  ['tigelas', 'Açaí na Tigela'],
  ['barcas', 'Barcas e Especiais de Açaí'],
  ['shakes', 'Milk-Shakes'],
  ['especiais', 'Shakes Especiais'],
  ['cafes', 'Cafés Gelados'],
  ['sorvetes', 'Sorvetes e Sobremesas'],
  ['cremes', 'Cremes e Iogurtes'],
  ['mix', 'Shake Mix'],
  ['cup', 'Copo'],
] as const

const aliases: Record<string, string> = {
  icecream: 'expresso',
  grape: 'confeitados',
  milk: 'shakes',
  coffee: 'cafes',
  dessert: 'sorvetes',
}

export function categoryIconKey(value: string, id: string) {
  const key = Object.hasOwn(aliases, value) ? aliases[value] : value
  if (categoryIconOptions.some(([option]) => option === key)) return key
  return categoryIconOptions.some(([option]) => option === id) ? id : 'cup'
}

export function categoryIcon(icon: string | undefined, id: string) {
  if (icon && Object.hasOwn(categoryIcons, icon)) return categoryIcons[icon]
  return Object.hasOwn(categoryIcons, id) ? categoryIcons[id] : CupSoda
}

export function CategoryMedia({
  id,
  icon,
  src,
  frame,
  eager = false,
}: {
  id: string
  icon?: string
  src?: string
  frame?: ImageFrame | null
  eager?: boolean
}) {
  const [failed, setFailed] = useState('')
  const Icon = categoryIcon(icon, id)
  return (
    <span className="cm-shortcut-image">
      {src && failed !== src ? (
        <img
          src={src}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          width="92"
          height="82"
          draggable={false}
          style={frame ? {
            objectFit: frame.fit,
            transform: `translate(${frame.x}%, ${frame.y}%) scale(${frame.zoom / 100})`,
          } : undefined}
          onError={() => setFailed(src)}
        />
      ) : (
        <Icon aria-hidden="true" />
      )}
    </span>
  )
}
