import { StandardFontEmbedder } from 'pdf-lib'
import { FontNames } from '@pdf-lib/standard-fonts'
import type { FontRole } from './layout'

export const fontNames = {
  serif: FontNames.TimesRoman,
  serifBold: FontNames.TimesRomanBold,
  sans: FontNames.Helvetica,
  sansBold: FontNames.HelveticaBold,
  italic: FontNames.TimesRomanItalic,
} satisfies Record<FontRole, FontNames>

const widths = new Map<FontRole, Map<string, number>>()
const metrics = new Map<FontRole, StandardFontEmbedder>()

// pdf-lib writes individual glyph advances without kerning when it draws text.
export function measureText(text: string, font: FontRole, size: number): number {
  let face = metrics.get(font)
  let cache = widths.get(font)
  if (!face || !cache) {
    face = StandardFontEmbedder.for(fontNames[font])
    metrics.set(font, face)
    cache = new Map()
    widths.set(font, cache)
  }
  let width = 0
  for (const char of text.normalize('NFC')) {
    let advance = cache.get(char)
    if (advance === undefined) {
      try {
        advance = face.widthOfTextAtSize(char, 1)
      } catch {
        // Keep the page available for review. The preflight identifies unsupported glyphs.
        advance = 1
      }
      cache.set(char, advance)
    }
    width += advance
  }
  return width * size
}

const winAnsi = StandardFontEmbedder.for(FontNames.Helvetica)

export function unsupportedGlyphs(text: string): string[] {
  return [...new Set(text.normalize('NFC'))].filter(char => {
    try {
      winAnsi.encodeText(char)
      return false
    } catch {
      return true
    }
  })
}
