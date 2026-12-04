import { slugify } from '../domain/types'

declare const __MENU_MEDIA__: Record<string, string> | undefined
const embedded = __MENU_MEDIA__
export function imageUrl(filename: string) {
  return embedded?.[filename] ?? `${import.meta.env.BASE_URL}images/${filename}`
}
export const defaultFeaturedImage = imageUrl('hero-cutout-sm.webp')

export interface MenuImage {
  src: string
  srcSet: string
  alt: string
  width: number
  height: number
}

function photo(file: string, alt: string, width = 896, height = 630, smallWidth = 448): MenuImage {
  const src = imageUrl(file + '.webp')
  return {
    src,
    srcSet: `${imageUrl(file + '-sm.webp')} ${smallWidth}w, ${src} ${width}w`,
    alt,
    width,
    height,
  }
}

export const menuImages = {
  kitkat: photo('kitkat', 'Copo KitKat coberto com pedaços de chocolate e wafer.'),
  ouroBranco: photo('ouro-branco', 'Copo amarelo Ouro Branco com bombons cortados sobre a sobremesa.'),
  sonhoDeValsa: photo(
    'sonho-de-valsa',
    'Copo rosa Sonho de Valsa com pedaços de bombom sobre a cobertura.',
  ),
  cappuccino: photo(
    'cappuccino',
    'Cappuccino gelado da Creme & Mel com cobertura sob a tampa transparente.',
  ),
  prestigio: photo('prestigio', 'Copo Prestígio vermelho com chocolate em pedaços e coco ralado.'),
  diamanteNegro: photo(
    'diamante-negro',
    'Copo preto Diamante Negro com pedaços de chocolate claros e escuros.',
  ),
  tacas: photo(
    'tacas',
    'Duas taças de vidro com calda de chocolate, cerejas, confeitos e canudos de wafer.',
  ),
  iogurte: photo('hero', 'Três copos de iogurte com camadas de geleia, morango e kiwi.'),
  hero: photo(
    'hero-cutout',
    'Copos KitKat e Ouro Branco com pedaços de chocolate e bombom.',
    1060,
    838,
    600,
  ),
  coposDupla: photo('copos-dupla', 'Copos KitKat e Ouro Branco lado a lado no balcão da sorveteria.'),
  sonhoDupla: photo(
    'sonho-dupla',
    'Dois copos Sonho de Valsa no balcão, cobertos com pedaços de bombom.',
  ),
  sobremesaBanana: photo('acai-banana', 'Copo em camadas claras e roxas com banana fatiada.'),
}

const productPhotos: Record<string, MenuImage> = {
  'kitkat-com-ovomaltine': menuImages.kitkat,
  'ouro-branco-com-ovomaltine': menuImages.ouroBranco,
  'sonho-de-valsa': menuImages.sonhoDeValsa,
  'cappuccino-gelado-ice-coffee': menuImages.cappuccino,
  prestigio: menuImages.prestigio,
  'diamante-negro-com-lacta': menuImages.diamanteNegro,
  'taca-especial': menuImages.tacas,
  'iogurte-natural': menuImages.iogurte,
}

export function getProductImage(name: string): MenuImage | undefined {
  return productPhotos[slugify(name)]
}

export function getProductGallery(name: string): MenuImage[] {
  const id = slugify(name)
  const primary = productPhotos[id]
  if (!primary) return []
  if (id === 'sonho-de-valsa') return [primary, menuImages.sonhoDupla]
  if (id === 'kitkat-com-ovomaltine' || id === 'ouro-branco-com-ovomaltine') {
    return [primary, menuImages.coposDupla]
  }
  return [primary]
}
