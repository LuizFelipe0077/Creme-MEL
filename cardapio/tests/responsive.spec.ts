import { expect, test } from '@playwright/test'
for (const width of [320, 360, 375, 390, 414, 480, 603, 768, 1024, 1280, 1440, 1600, 1920]) {
  test('layout em ' + width + ' px', async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 603 ? 992 : width === 1600 ? 897 : 850 })
    await page.goto('/?modo=apresentacao')
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('inicio.png') })
    await page.getByRole('button', { name: 'Ver KitKat com Ovomaltine', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('button', { name: /Adicionar ao carrinho/ })).toHaveCount(0)
    const box = await page.getByRole('dialog').boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(-0.5)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1)
  })
}
test('produto consultável em orientação horizontal de baixa altura', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 320 })
  await page.goto('/?modo=apresentacao')
  await page.getByRole('button', { name: 'Ver KitKat com Ovomaltine', exact: true }).click()
  const price = page.getByRole('dialog').getByText('R$ 18,00').first()
  await price.scrollIntoViewIfNeeded()
  await expect(price).toBeInViewport()
})
