import { writeMenuPdf, type ExportOptions, type PhotoMap } from './pdf'
import type { LayoutPage } from './layout'

self.onmessage = async (event: MessageEvent<{ pages: LayoutPage[]; options: ExportOptions; photos: PhotoMap }>) => {
  try {
    const { pages, options, photos } = event.data
    const bytes = await writeMenuPdf(pages, options, photos)
    self.postMessage({ bytes }, { transfer: [bytes.buffer] })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'Falha ao gerar o PDF.' })
  }
}
