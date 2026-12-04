import { expect, test } from '@playwright/test'

test.use({ trace: 'off' })
test('avisos configuráveis, expediente, bloqueio no servidor e categorias selecionadas', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(100000)
  const admin = await browser.newContext({ baseURL, viewport: { width: 1440, height: 950 } })
  try {
    expect(
      (
        await admin.request.post('/api/admin/login', {
          data: { username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD },
        })
      ).ok(),
    ).toBeTruthy()
    const panel = await admin.newPage()
    const confirm = (name = 'Confirmar') => panel.locator('.adm-confirm').getByRole('button', { name, exact: true }).click()
    const { table } = await (
      await admin.request.post('/api/admin/tables', { data: { number: 44 } })
    ).json()
    await page.setViewportSize({ width: 390, height: 900 })
    await page.goto('/mesa/' + table.token)
    const history = page.getByRole('button', { name: 'Meus pedidos', exact: true })
    await expect(history).toBeVisible()
    await expect(page.locator('.cm-banner-media img')).toBeVisible()
    await page.screenshot({ path: info.outputPath('mobile-disponivel.png') })
    for (const name of ['Sorvetes e Sobremesas', 'Açaí Expresso', 'Milk-Shakes', 'Cafés Gelados', 'Açaí na Tigela']) {
      await page.locator('.cm-shortcut-row').getByRole('button', { name, exact: true }).click()
      await expect(page.locator('.cm-shortcut[aria-pressed=true]')).toHaveCount(1)
      await expect(page.locator('.cm-shortcut[aria-pressed=true]')).toHaveAccessibleName(name)
    }
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: info.outputPath('mobile-categoria-acai.png') })
    await panel.goto('/admin/configuracoes')
    const toggle = panel.getByRole('switch', { name: 'Pedidos pelo QR Code' })
    await toggle.click()
    await panel.getByRole('button', { name: 'Desativar pedidos', exact: true }).click()
    const notice = page.locator('.cm-table-service')
    await expect(notice).toContainText('Atendimento diretamente na mesa', { timeout: 12000 })
    await expect(history).toBeVisible()
    await expect(page.locator('#cart-trigger,.cm-add,.cm-dock')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('mobile-desativado.png') })
    const manual = panel.getByRole('group', { name: 'Pedidos desligados' })
    await manual.getByLabel('Título do aviso').fill('Atendimento da equipe')
    await manual.getByLabel('Mensagem', { exact: true }).fill('Veja os sabores da casa.')
    await expect(manual.locator('.cm-table-service')).toContainText('Veja os sabores da casa.')
    await panel
      .locator('.adm-notice-settings')
      .screenshot({ path: info.outputPath('admin-mensagens.png') })
    const saveMessage = panel.getByRole('button', { name: 'Salvar mensagem' })
    await saveMessage.click()
    await confirm()
    await expect(notice).toContainText('Atendimento da equipe', { timeout: 12000 })
    await manual.getByRole('button', { name: 'Limpar mensagem' }).click()
    await confirm('Confirmar remoção')
    await saveMessage.click()
    await confirm()
    await expect(notice).toHaveCount(0, { timeout: 12000 })
    await page.reload()
    await expect(history).toBeVisible()
    await expect(notice).toHaveCount(0)
    await manual.getByRole('button', { name: 'Restaurar mensagem padrão' }).click()
    await confirm()
    await saveMessage.click()
    await confirm()
    await expect(notice).toContainText('Atendimento diretamente na mesa', { timeout: 12000 })
    const hours = panel.getByRole('button', { name: 'Salvar horários' })
    const sunday = panel.getByLabel('Funcionamento · Domingo')
    await sunday.selectOption('open')
    await panel.getByLabel('Abertura · Domingo').fill('22:00')
    await panel.getByLabel('Fechamento · Domingo').fill('08:00')
    await hours.click()
    await confirm()
    await expect(
      panel.getByText('O fechamento precisa ocorrer após a abertura, no mesmo dia.'),
    ).toBeVisible()
    await panel.getByLabel('Abertura · Domingo').fill('08:00')
    await panel.getByLabel('Fechamento · Domingo').fill('20:00')
    await panel.getByRole('button', { name: 'Copiar horário para os outros dias · Domingo' }).click()
    await confirm()
    await panel.getByLabel('Abertura · Segunda-feira').fill('09:30')
    await panel.getByLabel('Funcionamento · Sábado').selectOption('closed')
    await hours.click()
    await confirm()
    await expect(panel.getByText('Horários salvos.')).toBeVisible()
    await panel.reload()
    await expect(panel.getByLabel('Abertura · Segunda-feira')).toHaveValue('09:30')
    await panel.locator('.adm-week').screenshot({ path: info.outputPath('admin-semana.png') })
    await panel.setViewportSize({ width: 320, height: 880 })
    const overflowing = await panel.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth
        ? []
        : [...document.querySelectorAll('main *')]
            .filter((el) => el.getBoundingClientRect().right > innerWidth)
            .map((el) => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)])
            .slice(0, 10),
    )
    expect(overflowing).toEqual([])
    await panel.locator('.adm-week').screenshot({ path: info.outputPath('admin-semana-mobile.png') })
    expect(
      (await admin.request.patch('/api/admin/settings/weeklyHours', { data: Array(7).fill(null) })).ok(),
    ).toBeTruthy()
    await toggle.click()
    await panel.getByRole('button', { name: 'Reativar pedidos', exact: true }).click()
    await expect(notice).toContainText('Estamos fora do horário de atendimento', { timeout: 12000 })
    await expect(notice).toHaveCount(1)
    await expect(history).toBeVisible()
    await page.request.post('/api/guest-session')
    const blocked = await page.request.post('/api/orders', {
      data: {
        tableToken: table.token,
        idempotencyKey: 'expediente-teste-01',
        lines: [
          {
            productId: 'kitkat-com-ovomaltine',
            variant: '300 ml',
            quantity: 1,
            expectedUnitCents: 1800,
          },
        ],
      },
    })
    expect(blocked.status()).toBe(409)
    expect((await blocked.json()).code).toBe('ORDERING_DISABLED')
    expect(
      (await (await admin.request.get('/api/admin/orders?tableId=' + table.id)).json()).orders,
    ).toHaveLength(0)
    for (const width of [320, 360, 390, 430, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await expect(notice).toBeVisible()
    }
    await page.setViewportSize({ width: 390, height: 900 })
    await page.screenshot({ path: info.outputPath('mobile-fora-expediente.png') })
    await notice.screenshot({ path: info.outputPath('aviso-premium.png') })
  } finally {
    await admin.close()
  }
})
