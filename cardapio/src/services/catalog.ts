import type { Banner, FeaturedAppearance } from '../domain/home'
import banners from '../data/home-banners.json'
import { catalog, categories } from '../data/catalog'
import { imageUrl } from '../data/images'
import type { Category, Product } from '../domain/types'

export interface PublicSettings {
  tableOrderingEnabled: boolean
  name: string
  about: string
  logoUrl?: string
  receiving: 'open' | 'paused' | 'closed'
  message: string
  hours?: string
  tracking: boolean
  maxNote: number
  maxQuantity: number
  maxLines: number
}
export interface PublicCatalog {
  products: Product[]
  featuredAppearance?: FeaturedAppearance
  banners: Banner[]
  categories: Category[]
  settings: PublicSettings
}
export interface Table {
  id: string
  name: string
  number: string | number
}

export function presentationMode() {
  return (
    location.protocol === 'file:' || new URLSearchParams(location.search).get('modo') === 'apresentacao'
  )
}
export function getTableToken() {
  const path = /^\/mesa\/([^/]+)\/?$/.exec(location.pathname)
  return path?.[1] ?? ''
}
export class MenuRequestError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message)
  }
}
export async function fetchMenu<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { ...init, signal: init?.signal ?? AbortSignal.timeout(15000) })
  } catch {
    throw new MenuRequestError('Confira a conexão e tente novamente.', 'NETWORK', 0)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new MenuRequestError(
      data?.error || 'O serviço está indisponível. Tente novamente.',
      data?.code || 'UNAVAILABLE',
      response.status,
    )
  }
  return data as T
}
const presentationOrder = [
  'copos',
  'expresso',
  'confeitados',
  'tigelas',
  'barcas',
  'shakes',
  'especiais',
  'cafes',
  'sorvetes',
  'cremes',
  'mix',
]
const presentationCategoryImages: Record<string, string> = {
  expresso: 'atalho-acai.webp',
  confeitados: 'acai-banana-sm.webp',
  tigelas: 'atalho-acai.webp',
  barcas: 'atalho-acai.webp',
  copos: 'hero-cutout-sm.webp',
  shakes: 'atalho-shakes.webp',
  cafes: 'atalho-cafes.webp',
  especiais: 'atalho-shakes.webp',
  mix: 'atalho-shakes.webp',
  sorvetes: 'atalho-sobremesas.webp',
  cremes: 'hero-sm.webp',
}
export const catalogService = {
  async list(): Promise<PublicCatalog> {
    if (presentationMode())
      return {
        products: catalog,
        banners: banners as Banner[],
        categories: categories
          .map((category) => ({ ...category, imageUrl: imageUrl(presentationCategoryImages[category.id]) }))
          .sort((a, b) => presentationOrder.indexOf(a.id) - presentationOrder.indexOf(b.id)),
        settings: {
          name: 'Creme & Mel',
          about: '',
          tableOrderingEnabled: true,
          receiving: 'open',
          message: '',
          tracking: false,
          maxNote: 240,
          maxQuantity: 99,
          maxLines: 40,
        },
      }
    return fetchMenu<PublicCatalog>('/api/catalog')
  },
  table(token: string) {
    return fetchMenu<{ table: Table }>('/api/tables/' + encodeURIComponent(token))
  },
}
