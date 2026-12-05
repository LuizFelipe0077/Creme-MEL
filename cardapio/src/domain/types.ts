import type { ImageFrame, ProductImageFrames } from './home'

export type CategoryId = string
export interface Category {
  id: CategoryId
  imageUrl?: string
  imageFrame?: ImageFrame | null
  description?: string
  icon?: string
  order?: number
  name: string
}
export interface Variant {
  label: string
  cents: number
}
export interface Option {
  name: string
  cents: number
}
export interface OptionGroup {
  id: string
  label: string
  min: number
  max: number
  options: Option[]
}
export interface Product {
  id: string
  slug: string
  category: CategoryId
  imageUrl?: string
  imageAlt?: string
  imageBytes?: number
  gallery?: string[]
  imageFrames?: ProductImageFrames | null
  section?: string
  name: string
  description: string
  ingredients: string[]
  variants: Variant[]
  groups: OptionGroup[]
  minQuantity: number
  maxQuantity: number
  featured?: number
  available: boolean
  source: string
  validation?: string
  order: number
}
export interface Selection {
  variant: string
  choices: Record<string, string[]>
  note: string
  quantity: number
}
export interface CartLine extends Selection {
  productId: string
}
export const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100)
export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
export const slugify = (value: string) =>
  normalize(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

