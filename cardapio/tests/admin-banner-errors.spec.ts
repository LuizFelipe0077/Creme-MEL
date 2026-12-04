import { expect, test } from '@playwright/test'

test('explica falhas ao salvar o banner e preserva o enquadramento para tentar novamente', async ({ page }) => {
  const login = await page.request.post('/api/admin/login', {
    data: { username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD },
  })
  expect(login.ok()).toBe(true)
  const original = await (await page.request.get('/api/admin/banners')).json()
  await page.goto('/admin/banners')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const confirm = (name = 'Confirmar') => page.locator('.adm-confirm').getByRole('button', { name, exact: true }).click()
  const save = async () => {
    await button('Salvar banner').click()
    await confirm()
  }
  await button('Editar KitKat com Ovomaltine').click()
  await confirm('Continuar para edição')

  const title = page.getByLabel('Título', { exact: true })
  const originalTitle = await title.inputValue()
  await title.fill('<b>Promoção</b>')
  await button('Prévia').click()
  await save()
  const editor = page.getByRole('dialog', { name: 'Editar banner' })
  const alert = editor.getByRole('alert')
  await expect(alert).toHaveText('Banner 1 · Título. Use texto simples.')
  await expect(title).toBeVisible()
  await title.fill(originalTitle)
  await expect(alert).toHaveCount(0)

  await button('Prévia').click()
  await button('Aumentar zoom').click()
  await button('Aumentar zoom').click()
  const zoom = page.getByLabel('Zoom da imagem')
  await zoom.press('ArrowRight')
  await zoom.press('ArrowRight')
  await expect(zoom).toHaveValue('122')

  const legacyResponse = {
    error: 'Revise o campo banners.0.',
    code: 'VALIDATION',
    fields: ['banners.0'],
  }
  await page.route('**/api/admin/banners', async (route) => {
    if (route.request().method() === 'PATCH')
      await route.fulfill({ status: 422, json: legacyResponse })
    else
      await route.continue()
  })
  await save()
  await expect(alert).toContainText('O serviço em execução não aceitou o enquadramento por dispositivo.')
  await expect(alert).toContainText('Abrir sistema.cmd')
  await expect(zoom).toHaveValue('122')

  await page.unroute('**/api/admin/banners')
  await save()
  await expect(editor).toHaveCount(0)
  const current = await page.request.get('/api/admin/banners')
  const { banners } = await current.json()
  expect(banners.find((banner: { id: string }) => banner.id === 'home-kitkat').frames.desktop.zoom).toBe(122)
  const restored = await page.request.patch('/api/admin/banners', {
    data: original,
    headers: { 'If-Match': current.headers().etag },
  })
  expect(restored.ok()).toBe(true)
})
