import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
test('apresentação portátil abre direto do disco, inclui os assets e revisa sem rede', async ({
  page,
  context,
}) => {
  const remote: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) remote.push(req.url())
  })
  await context.setOffline(true)
  await page.goto(pathToFileURL(resolve('dist/Creme-e-Mel.html')).href)
  await expect(page.locator('.cm-product-card')).toHaveCount(4)
  await expect
    .poll(() => page.locator('.cm-banner-media img').evaluate((im: HTMLImageElement) => im.naturalWidth))
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Ver KitKat com Ovomaltine', exact: true }).click()
  await expect
    .poll(() =>
      page.locator('.detail-photo img').evaluate((im: HTMLImageElement) => im.naturalWidth),
    )
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: /Adicionar ao carrinho.*18,00/ }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Abrir carrinho, 1 item', exact: true }).click()
  await page.getByRole('button', { name: 'Revisar pedido' }).click()
  await expect(page.locator('.total-row')).toContainText('18,00')
  expect(remote).toEqual([])
})
