import { test, expect } from '@playwright/test'
test('modo de apresentação na web consulta o catálogo local', async ({ page }) => {
  const api: string[] = []
  await page.route('**/api/**', (route) => {
    api.push(route.request().url())
    return route.abort()
  })
  await page.goto('/?modo=apresentacao')
  await page.getByRole('searchbox').fill('petit')
  await page.getByRole('button', { name: 'Ver Petit Gâteau' }).press('Enter')
  await expect(page.getByRole('dialog')).toContainText('26,90')
  await expect(page.locator('#cart-trigger, .cm-add')).toHaveCount(0)
  expect(api).toEqual([])
})
test('menu móvel, campanhas e foto ausente', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/images/studio-kitkat*.webp', (route) => route.abort())
  await page.goto('/?modo=apresentacao')
  await expect(page.locator('.cm-product-card').first().locator('.media-placeholder')).toBeVisible()
  await page.getByRole('button', { name: 'Exibir Ouro Branco com Ovomaltine' }).click()
  await expect(
    page
      .getByRole('region', { name: 'Campanhas do cardápio' })
      .getByRole('heading', { name: 'Ouro Branco com Ovomaltine' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Buscar no cardápio' }).click()
  await expect(page.getByRole('searchbox')).toBeFocused()
})
