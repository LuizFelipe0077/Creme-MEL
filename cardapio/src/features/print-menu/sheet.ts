export const pointsPerMm = 72 / 25.4

export function sheetGeometry(width: number, height: number, bleedMm: number, marks: boolean) {
  const bleed = bleedMm * pointsPerMm
  const offset = bleed + (marks ? 6 * pointsPerMm : 0)
  const outerWidth = width + 2 * offset
  const outerHeight = height + 2 * offset
  const lines: { x1: number; y1: number; x2: number; y2: number }[] = []
  if (marks) {
    const start = bleed + pointsPerMm
    const end = bleed + 5 * pointsPerMm
    for (const x of [0, width]) {
      for (const y of [0, height]) {
        const dx = x === 0 ? -1 : 1
        const dy = y === 0 ? -1 : 1
        lines.push({ x1: x + dx * start, y1: y, x2: x + dx * end, y2: y })
        lines.push({ x1: x, y1: y + dy * start, x2: x, y2: y + dy * end })
      }
    }
  }
  return { bleed, offset, outerWidth, outerHeight, lines }
}

type Rect = { x: number; y: number; width: number; height: number }
export function edgeBleed(rect: Rect, width: number, height: number, bleed: number): Rect {
  const epsilon = 0.01
  const left = rect.x <= epsilon ? bleed : 0
  const top = rect.y <= epsilon ? bleed : 0
  const right = rect.x + rect.width >= width - epsilon ? bleed : 0
  const bottom = rect.y + rect.height >= height - epsilon ? bleed : 0
  return { x: rect.x - left, y: rect.y - top, width: rect.width + left + right, height: rect.height + top + bottom }
}

// Pagination stays in reading order. Only a requested press booklet is imposed.
export function bookletSheets(count: number): (number | null)[][] {
  const padded = Math.ceil(count / 4) * 4
  const index = (page: number) => page >= count ? null : page
  const sheets: (number | null)[][] = []
  for (let layer = 0; layer < padded / 4; layer++) {
    sheets.push([index(padded - 1 - 2 * layer), index(2 * layer)])
    sheets.push([index(2 * layer + 1), index(padded - 2 - 2 * layer)])
  }
  return sheets
}
