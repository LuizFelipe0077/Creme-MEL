export type BannerDevice = 'desktop' | 'tablet' | 'mobile'

export interface ImageFrame {
  fit: 'contain' | 'cover'
  x: number
  y: number
  zoom: number
}

export interface ProductImageFrames {
  list?: ImageFrame | null
  detail?: ImageFrame | null
  gallery?: Record<string, ImageFrame>
}

export function imageFrameStyle(frame?: ImageFrame | null) {
  if (!frame) return undefined
  if (frame.fit === 'contain') {
    const size = frame.zoom + '%'
    const x = 50 + frame.x
    const y = 50 + frame.y
    // Keep the reduced box inside the frame and preserve the pan direction when enlarged.
    const anchorX = frame.zoom > 100 ? 100 - x : x
    const anchorY = frame.zoom > 100 ? 100 - y : y
    return {
      position: 'absolute' as const,
      width: size,
      height: size,
      maxWidth: 'none',
      left: anchorX + '%',
      top: anchorY + '%',
      objectFit: frame.fit,
      objectPosition: `${x}% ${y}%`,
      transform: `translate(${-anchorX}%, ${-anchorY}%)`,
      scale: 'none',
    }
  }
  return {
    objectFit: frame.fit,
    transform: `translate(${frame.x}%, ${frame.y}%) scale(${frame.zoom / 100})`,
  }
}

export interface FeaturedAppearance {
  imageUrl: string
  imageFrame: ImageFrame | null
}

export interface BannerFrame extends ImageFrame {
  layout: 'editorial' | 'inset'
}

export interface Banner {
  id: string
  name: string
  title: string
  description: string
  button: string
  eyebrow: string
  image: string
  mobileImage: string
  productId: string
  active: boolean
  positionX: number
  positionY: number
  fit: 'contain' | 'cover'
  layout?: 'editorial' | 'inset'
  desktopTitle?: string
  desktopDescription?: string
  frames?: Partial<Record<BannerDevice, BannerFrame>>
}

export function bannerFrame(banner: Banner, device: BannerDevice): BannerFrame {
  return (
    banner.frames?.[device] ?? {
      layout: banner.layout ?? 'inset',
      fit: banner.fit,
      x: 0,
      y: 0,
      zoom: 100,
    }
  )
}
