import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { once } from 'node:events'
import { gzipSync } from 'node:zlib'
import { chromium, devices } from '@playwright/test'

const [baseline, candidate, repetitions = '3'] = process.argv.slice(2)
if (!baseline || !candidate) throw Error('Uso: node scripts/measure-menu.mjs BASELINE_DIST CANDIDATE_DIST [REPETIÇÕES]')

const fixture = (await readFile(new URL('../src/data/published-catalog.json', import.meta.url), 'utf8'))
const catalog = JSON.parse(fixture)
for (const product of catalog.products) {
  if (!product.imageUrl.startsWith('/catalog/')) continue
  product.imageBytes = (await stat(resolve(candidate, '.' + product.imageUrl))).size
}
// Serve snapshot photos through the same URL class as R2, with equivalent browser cache headers.
const json = gzipSync(JSON.stringify(catalog).replaceAll('"/catalog/', '"/api/media/'))
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' }

async function serve(directory) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost')
    try {
      if (pathname.startsWith('/api/') && !pathname.startsWith('/api/media/')) {
        const data = pathname === '/api/catalog' ? json : gzipSync(JSON.stringify(
          pathname.startsWith('/api/tables/') ? { table: { id: 'qa', number: 1, name: 'Mesa 1' } } :
            { active: false, enabled: false, mode: 'cloud', notice: null },
        ))
        response.writeHead(200, {
          'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip',
        }).end(data)
        return
      }
      let path = pathname.startsWith('/api/media/') ? '/catalog/' + pathname.slice(11) : pathname
      if (!extname(path)) path = '/index.html'
      const body = await readFile(resolve(directory, '.' + path))
      const compressed = /\.(?:js|css|html)$/.test(path)
      response.writeHead(200, {
        ...(compressed && { 'Content-Encoding': 'gzip' }),
        'Content-Type': types[extname(path)] || 'application/octet-stream',
        'Cache-Control': path === '/index.html' ? 'no-store' : 'public, max-age=31536000, immutable',
      }).end(compressed ? gzipSync(body) : body)
    } catch {
      response.writeHead(404).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, url: 'http://127.0.0.1:' + server.address().port }
}

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
const measures = () => {
  const resources = performance.getEntriesByType('resource')
  return {
    requests: resources.length + 1,
    bytes: resources.reduce((sum, item) => sum + item.transferSize, performance.getEntriesByType('navigation')[0].transferSize),
    worker: resources.filter(item => new URL(item.name).pathname.startsWith('/api/') && item.transferSize > 0).length,
    r2: resources.filter(item => new URL(item.name).pathname.startsWith('/api/media/') && item.transferSize > 0).length,
    lcp: window.menuStats.lcp,
    cls: window.menuStats.cls,
    interactionMax: window.menuStats.interactionMax,
  }
}

async function visit(page, session, url, warmed) {
  const liveCatalog = page.waitForResponse(response => new URL(response.url()).pathname === '/api/catalog' && response.ok())
  await page.goto(url + '/mesa/teste', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => {
    const hero = document.querySelector('.cm-banner-slide[aria-hidden="false"] img')
    return hero?.complete && hero.naturalWidth > 0 && document.querySelector('.cm-shortcut-row button')
  })
  const useful = await page.evaluate(() => performance.now())
  await (await liveCatalog).finished()
  await page.waitForTimeout(Math.max(600, 5000 - await page.evaluate(() => performance.now())))
  const home = await page.evaluate(measures)
  const category = async (name, hoverMs = 0) => {
    await page.getByRole('button', { name: 'Abrir lista de categorias' }).tap()
    const choice = page.getByRole('dialog').getByRole('button', { name, exact: true })
    if (hoverMs) {
      await choice.focus()
      await page.waitForTimeout(hoverMs)
    }
    const started = await page.evaluate(() => performance.now())
    await choice.tap()
    await page.waitForFunction(title => document.querySelector('#cardapio h2')?.textContent === title, name)
    await page.locator('.cm-product-card').first().evaluate(card => card.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await page.waitForFunction(() => {
      const image = document.querySelector('.cm-product-card img')
      return image?.complete && image.naturalWidth > 0
    }, undefined, { timeout: 30000 }).catch(async (error) => {
      const photos = await page.locator('.cm-product-card img').evaluateAll(images => images.slice(0, 3).map(image => ({
        src: image.currentSrc || image.src, complete: image.complete, width: image.naturalWidth,
      })))
      throw new Error(name + ' sem primeira foto: ' + JSON.stringify(photos), { cause: error })
    })
    return Math.round(await page.evaluate(start => performance.now() - start, started))
  }
  const acai = await category('Açaí Expresso')
  const sorvetes = await category('Sorvetes e Sobremesas', 1600)
  const shake = await category('Shake Mix', 1600)
  const start = await page.evaluate(() => performance.now())
  await page.locator('.cm-product-card button').first().tap()
  await page.getByRole('dialog').waitFor()
  const modal = Math.round(await page.evaluate(begin => performance.now() - begin, start))
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const back = await category('Sorvetes e Sobremesas')
  const end = await page.evaluate(measures)
  const heap = await session.send('Runtime.getHeapUsage')
  return { warmed, useful: Math.round(useful), acai, sorvetes, shake, modal, back, home, end, heap: heap.usedSize }
}

try {
  for (const [version, dir] of [['antes', baseline], ['depois', candidate]]) {
    const { server, url } = await serve(dir)
    console.error('Medindo ' + version)
    try {
      for (let repeat = 0; repeat < Number(repetitions); repeat++) {
        const context = await browser.newContext({ ...devices['Pixel 7'], reducedMotion: 'reduce' })
        try {
          const page = await context.newPage()
          await page.addInitScript(() => {
            window.menuStats = { lcp: 0, cls: 0, interactionMax: 0 }
            new PerformanceObserver(list => {
              for (const entry of list.getEntries()) window.menuStats.lcp = entry.startTime
            }).observe({ type: 'largest-contentful-paint', buffered: true })
            new PerformanceObserver(list => {
              for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.menuStats.cls += entry.value
            }).observe({ type: 'layout-shift', buffered: true })
            new PerformanceObserver(list => {
              for (const entry of list.getEntries()) {
                if (entry.interactionId) window.menuStats.interactionMax = Math.max(window.menuStats.interactionMax, entry.duration)
              }
            }).observe({ type: 'event', buffered: true, durationThreshold: 16 })
            Object.defineProperty(navigator, 'connection', {
              value: { saveData: false, effectiveType: '4g', downlink: 5 },
            })
          })
          const session = await context.newCDPSession(page)
          await session.send('Network.enable')
          await session.send('Network.emulateNetworkConditions', {
            offline: false, latency: 100, downloadThroughput: 625000, uploadThroughput: 125000, connectionType: 'cellular4g',
          })
          await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
          for (const warmed of [false, true]) {
            const record = { version, repeat, ...(await visit(page, session, url, warmed)) }
            console.log(JSON.stringify(record))
          }
        } finally {
          await context.close()
        }
      }
    } finally {
      server.close()
    }
  }
} finally {
  await browser.close()
}
