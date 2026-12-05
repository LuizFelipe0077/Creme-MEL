import { expect, test } from '@playwright/test'
import { PNG } from 'pngjs'

for (const profile of ['4g', 'save-data', '2g', 'offline'] as const) {
  test('prefetch do cardápio em ' + profile, async ({ page }) => {
    const response = await page.request.get('/api/catalog')
    const catalog = await response.json()
    const category = catalog.categories[0]
    const product = catalog.products.find((row: { category: string }) => row.category === category.id)
    product.imageUrl = '/api/media/qa-prefetch'
    product.imageBytes = 4096
    product.featured = 0
    product.order = 0
    const pixel = new PNG({ width: 2, height: 2 })
    const body = PNG.sync.write(pixel)
    let photos = 0
    await page.route('**/api/catalog', route => route.fulfill({ json: catalog }))
    await page.route('**/api/media/qa-prefetch', route => {
      photos++
      return route.fulfill({ contentType: 'image/png', body })
    })
    await page.addInitScript(mode => {
      Object.defineProperty(navigator, 'connection', { value: {
        saveData: mode === 'save-data', effectiveType: mode === '2g' ? '2g' : '4g', downlink: 5,
      } })
      if (mode === 'offline') Object.defineProperty(navigator, 'onLine', { value: false })
    }, profile)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const open = page.getByRole('button', { name: 'Abrir lista de categorias' })
    if (profile === '4g') {
      await expect.poll(() => photos).toBe(1)
      await expect(page.locator('#cardapio h2')).toHaveText('Destaques da Creme & Mel')
    } else {
      await open.click()
      const choice = page.getByRole('dialog').getByRole('button', { name: category.name, exact: true })
      await choice.focus()
      // Check that neither focus nor the background timer starts a speculative request.
      await page.waitForTimeout(1500)
      expect(photos).toBe(0)
      await choice.click()
      await page.locator('.cm-product-card').first().scrollIntoViewIfNeeded()
      await expect.poll(() => photos).toBe(1)
      return
    }
    await open.click()
    await page.getByRole('dialog').getByRole('button', { name: category.name, exact: true }).click()
    await expect(page.locator('#cardapio h2')).toHaveText(category.name)
  })
}

test('uma conexão interrompida mantém a troca de categoria com o catálogo em memória', async ({ page, context }) => {
  const catalog = page.waitForResponse(response => new URL(response.url()).pathname === '/api/catalog' && response.ok())
  await page.goto('/')
  await (await catalog).finished()
  await context.setOffline(true)
  try {
    await page.getByRole('button', { name: 'Abrir lista de categorias' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Shake Mix', exact: true }).click()
    await expect(page.locator('#cardapio h2')).toHaveText('Shake Mix')
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
  } finally {
    await context.setOffline(false)
  }
})
