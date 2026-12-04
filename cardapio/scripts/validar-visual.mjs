import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const base = new URL(process.argv[2] || 'http://127.0.0.1:8787/')
const output = process.argv[3] || 'docs/visual'
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) throw Error('Use a prévia local.')
const chrome =
  process.env.PLAYWRIGHT_EXECUTABLE_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync)
await mkdir(output, { recursive: true })
const browser = await chromium.launch({ executablePath: chrome, headless: true })
const checks = []
try {
  for (const [width, height] of [
    [1600, 897],
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [603, 992],
    [414, 896],
    [390, 844],
    [375, 812],
    [360, 800],
    [320, 710],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
      locale: 'pt-BR',
    })
    await page.goto(base.href)
    await page.locator('.cm-product-card').first().waitFor({ timeout: 20000 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(
        [...document.images]
          .filter((i) => i.getClientRects().length && i.getBoundingClientRect().bottom > 0 && i.getBoundingClientRect().top < innerHeight)
          .map((i) => { i.loading = 'eager'; return i })
          .map((i) => i.decode().catch(() => {})),
      )
    })
    const layout = await page.evaluate(() => {
      const bounds = (sel) => {
        const rect = document.querySelector(sel).getBoundingClientRect()
        return [rect.x, rect.y, rect.width, rect.height].map(Math.round)
      }
      const mobile = innerWidth <= 740
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        header: bounds('.cm-header'),
        hero: bounds('.cm-banner-carousel'),
        card: bounds('.cm-product-card'),
        cards: document.querySelectorAll('.cm-product-card').length,
      }
    })
    if (layout.overflow) throw Error('Transbordamento horizontal em ' + width + ' px.')
    checks.push({ width, height, ...layout })
    await page.screenshot({ path: join(output, 'cardapio-' + width + '.png') })
    await page.close()
  }
  await writeFile(join(output, 'medidas.json'), JSON.stringify(checks, null, 2) + '\n')
  console.log(checks)
} finally {
  await browser.close()
}
