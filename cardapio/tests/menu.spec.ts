import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

async function openTable(page: Page, number: number) {
  const login = await page.request.post('/api/admin/login', { data: {
    username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD,
  } })
  expect(login.ok()).toBeTruthy()
  const { table } = await (await page.request.post('/api/admin/tables', { data: { number } })).json()
  await page.goto('/mesa/' + table.token)
  await expect(page.locator('#cart-trigger')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.cm-product-card').first()).toBeVisible()
})

test('busca, opções, edição e revisão pública preservam os valores do catálogo', async ({ page }) => {
  await openTable(page, 811)
  await page.getByRole('searchbox').fill('acai tropical')
  await page.getByRole('button', { name: 'Personalizar Açaí Tropical' }).click()
  await page.getByRole('radio', { name: /400 ml/ }).check()
  await page.getByRole('checkbox', { name: /Granola/ }).check()
  await page.getByRole('button', { name: 'Aumentar quantidade' }).click()
  await page.getByLabel('Observações').fill('Separar as porções')
  await page.getByRole('button', { name: /Adicionar ao carrinho.*46,00/ }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Abrir carrinho, 2 itens' }).click()
  await expect(page.getByText('Observação · Separar as porções')).toBeVisible()
  await page.getByRole('button', { name: 'Editar Açaí Tropical' }).click()
  await page.getByRole('radio', { name: /500 ml/ }).check()
  await page.getByRole('button', { name: /Salvar alterações.*50,00/ }).click()
  await page.getByRole('button', { name: 'Revisar pedido' }).click()
  await expect(page.locator('.total-row')).toContainText('50,00')
  await expect(page.getByRole('button', { name: 'Confirmar envio do pedido' })).toBeEnabled()
  await page.getByRole('button', { name: 'Voltar ao carrinho' }).click()
  await page.getByRole('button', { name: 'Remover Açaí Tropical' }).click()
  await expect(page.getByText('Seu carrinho está vazio')).toBeVisible()
})
test('sidebar troca a categoria e busca ignora acentos', async ({ page }) => {
  await expect(page.getByRole('button', { name: /favorit/i })).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Categorias de produtos' })
    .getByRole('button', { name: 'Açaí na Tigela' })
    .click()
  await expect(page.locator('.cm-product-card')).toHaveCount(6)
  await page.getByRole('searchbox').fill('rapadura')
  await expect(page.locator('.cm-product-card')).toHaveCount(1)
  await expect(page.locator('.cm-product-card')).toContainText('Energético Tribomba')
  await page.getByRole('searchbox').fill('zzzz')
  await expect(page.getByText('Nenhum sabor por aqui')).toBeVisible()
  await page.getByRole('button', { name: 'Ver todo o cardápio' }).click()
  await expect(page.getByRole('button', { name: 'Ver Petit Gâteau' })).toBeVisible()
})
test('opções móveis e carrinho respeitam o limite de acompanhamentos', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 })
  await openTable(page, 812)
  await page
    .getByRole('group', { name: 'Selecionar categoria' })
    .getByRole('button', { name: 'Cremes e Iogurtes', exact: true })
    .click()
  await page.getByRole('button', { name: 'Personalizar Iogurte Natural' }).click()
  await page.getByRole('radio', { name: /400 ml/ }).check()
  for (const name of ['Morango', 'Kiwi', 'Banana', 'Manga'])
    await page.getByRole('checkbox', { name, exact: true }).check()
  await expect(page.getByRole('checkbox', { name: 'Geleia de morango' })).toBeDisabled()
  await page.getByRole('button', { name: /Adicionar ao carrinho.*21,00/ }).click()
  await expect(page.getByText('Adicionado ao carrinho', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /Ver carrinho · 1 item/ }).click()
  await expect(page.locator('.cart-line')).toContainText('Morango, Kiwi, Banana, Manga')
  const clear = page.getByRole('button', { name: 'Limpar carrinho', exact: true })
  const confirmation = page.getByRole('alertdialog', { name: 'Remover todos os itens?' })
  await clear.click()
  await expect(confirmation).toBeVisible()
  await expect(confirmation.getByRole('button', { name: 'Manter itens' })).toBeFocused()
  await confirmation.getByRole('button', { name: 'Manter itens' }).click()
  await expect(clear).toBeFocused()
  await expect(page.locator('.cart-line')).toHaveCount(1)
  await clear.click()
  await page.keyboard.press('Escape')
  await expect(confirmation).toHaveCount(0)
  await expect(page.locator('.cart-line')).toHaveCount(1)
  await clear.click()
  await confirmation.getByRole('button', { name: 'Sim, limpar', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  await expect(page.getByText('Seu carrinho está vazio')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Explorar cardápio' })).toBeFocused()
})
test('acessibilidade nas duas vistas e na personalização', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const state of ['home', 'product']) {
      if (state === 'product')
        await page.getByRole('button', { name: 'Ver KitKat com Ovomaltine', exact: true }).click()
      const audit = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(audit.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target) }))).toEqual(
        [],
      )
      if (state === 'product') await page.keyboard.press('Escape')
    }
  }
})
