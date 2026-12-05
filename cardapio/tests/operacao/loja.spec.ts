import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, writeFile, readdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import jsQR from 'jsqr'
import { PDFDocument } from 'pdf-lib'

const run = promisify(execFile)
test.use({ trace: 'off' })
async function signIn(page: Page) {
  const login = await page.request.post('/api/admin/login', {
    data: {
      username: process.env.CREME_QA_USERNAME,
      password: process.env.CREME_QA_PASSWORD,
    },
  })
  expect(login.ok()).toBeTruthy()
}

test('Configurações mantém as cinco abas visíveis e acessíveis no celular', async ({ page }, info) => {
  await signIn(page)
  await page.goto('/admin/configuracoes')
  const group = page.getByRole('group', { name: 'Seções de Configurações' })
  const tabs = group.getByRole('button')
  await expect(tabs).toHaveText(['Geral', 'Pedidos', 'Artes de mesa', 'Cardápio impresso', 'Segurança'])

  for (const width of [320, 393, 480, 600, 760, 1024]) {
    await page.setViewportSize({ width, height: 850 })
    const boxes = await tabs.evaluateAll(buttons => buttons.map(button => {
      const { left, right, top, bottom, height } = button.getBoundingClientRect()
      return { left, right, top, bottom, height }
    }))
    const [first, second, third, fourth, last] = boxes
    expect(boxes.every(box => box.left >= 0 && box.right <= width)).toBe(true)
    if (width <= 760) {
      expect(boxes.every(box => box.height >= 44)).toBe(true)
    }
    expect(first.top).toBe(second.top)
    expect(first.top).toBe(third.top)
    if (width <= 520) {
      expect(fourth.top).toBeGreaterThan(first.bottom)
      expect(fourth.top).toBe(last.top)
      expect(fourth.left).toBe(first.left)
      expect(last.right).toBeCloseTo(third.right, 0)
    } else {
      expect(boxes.every(box => box.top === first.top)).toBe(true)
    }
  }

  await page.setViewportSize({ width: 393, height: 850 })
  const routes = [
    ['Pedidos', page.getByRole('heading', { name: 'Entrega dos pedidos' })],
    ['Artes de mesa', page.getByLabel('Modelo da arte')],
    ['Segurança', page.getByRole('heading', { name: 'Usuários e permissões' })],
    ['Geral', page.getByRole('heading', { name: 'Pedidos pelo QR Code' })],
    ['Cardápio impresso', page.getByRole('heading', { name: 'Escolher modelo' })],
  ] as const
  for (const [name, content] of routes) {
    const button = group.getByRole('button', { name, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(group.getByRole('button', { pressed: true })).toHaveCount(1)
    await expect(content).toBeVisible()
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(393)
  await page.screenshot({ path: info.outputPath('configuracoes-mobile.png') })
})

test('produtos agrupam os resultados pela ordem das categorias e respeitam os filtros', async ({ page }) => {
  await signIn(page)
  await page.route('**/api/admin/products', async (route) => {
    const response = await route.fetch()
    const { products } = await response.json()
    const first = products.find((p: { id: string }) => p.id === 'kitkat-com-ovomaltine')
    const second = products.find((p: { category: string }) => p.category === 'expresso')
    const third = products.find((p: { id: string }) => p.id === 'ouro-branco-com-ovomaltine')
    await route.fulfill({ response, json: { products: [first, { ...second, status: 'inactive' }, third] } })
  })
  await page.goto('/admin/produtos')
  const table = page.getByRole('table')
  const headings = table.getByRole('heading', { level: 2 })
  await expect(headings).toHaveText(['Copos Especiais', 'Açaí Expresso'])
  const cups = table.locator('tbody').filter({ has: page.getByRole('heading', { name: 'Copos Especiais' }) })
  await expect(cups.getByRole('row')).toHaveCount(3)
  await page.getByRole('searchbox', { name: 'Buscar produtos' }).fill('ouro')
  await expect(headings).toHaveText(['Copos Especiais'])
  await expect(cups.getByRole('row')).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Buscar produtos' }).clear()
  const status = page.getByLabel('Filtrar status')
  await status.selectOption('inactive')
  await expect(headings).toHaveText(['Açaí Expresso'])
  await status.selectOption('')
  await page.getByLabel('Filtrar categoria').selectOption('copos')
  await expect(headings).toHaveCount(0)
  await expect(table.locator('tbody tr')).toHaveCount(2)
  const actions = table.locator('td.adm-product-actions').first()
  const lastAction = actions.getByRole('button', { name: /^Excluir / })
  await expect(table.getByRole('columnheader', { name: 'Ações' })).toHaveCSS('text-align', 'end')
  const cell = (await actions.boundingBox())!
  const button = (await lastAction.boundingBox())!
  expect(cell.x + cell.width - (button.x + button.width)).toBeCloseTo(15, 0)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await lastAction.scrollIntoViewIfNeeded()
  await expect(lastAction).toBeInViewport()
})

test('setas e edição reordenam produtos somente na categoria selecionada', async ({ page }) => {
  await signIn(page)
  const getProducts = async () => (await (await page.request.get('/api/admin/products')).json()).products as
    { id: string; name: string; category: string; order: number }[]
  const before = await getProducts()
  const category = 'expresso'
  const siblings = before.filter(product => product.category === category)
  const [first, second, third] = siblings
  expect([first.order, second.order, third.order]).toEqual([1, 2, 3])
  const other = before.find(product => product.category !== category)!
  const blocked = await page.request.patch('/api/admin/products/' + first.id + '/move', {
    data: { direction: 1, neighborId: other.id },
  })
  expect(blocked.status()).toBe(409)
  await page.goto('/admin/produtos')
  await page.getByLabel('Filtrar categoria').selectOption(category)
  await expect(page.getByRole('button', { name: 'Subir ' + first.name, exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Descer ' + siblings.at(-1)!.name, exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Arquivar / })).toHaveCount(0)
  const down = page.getByRole('button', { name: 'Descer ' + first.name, exact: true })
  await down.click()
  const confirmation = page.locator('.adm-confirm')
  await expect(confirmation).toContainText(second.name)
  await confirmation.getByRole('button', { name: 'Cancelar', exact: true }).click()
  expect(await getProducts()).toEqual(before)
  await down.click()
  await confirmation.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(page.getByRole('table').locator('tbody .adm-cell-title strong')).toHaveText(
    [second, first, ...siblings.slice(2)].map(product => product.name),
  )
  await page.getByRole('button', { name: 'Editar ' + first.name, exact: true }).click()
  await confirmation.getByRole('button', { name: 'Continuar para edição' }).click()
  const editor = page.getByRole('dialog', { name: 'Editar produto' })
  await expect(editor.getByLabel('Status', { exact: true }).locator('option[value=archived]')).toHaveText('Arquivado')
  const order = editor.getByLabel('Ordem no cardápio')
  await expect(order).toHaveValue('2')
  await order.fill('3')
  await editor.getByRole('button', { name: 'Salvar produto' }).click()
  await confirmation.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(editor).toHaveCount(0)
  const after = await getProducts()
  expect(after.filter(product => product.category !== category)).toEqual(before.filter(product => product.category !== category))
  await page.goto('/')
  await page.getByRole('group', { name: 'Selecionar categoria' }).getByRole('button', { name: 'Açaí Expresso', exact: true }).click()
  const labels = await page.locator('.cm-card-photo').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')))
  expect(labels).toEqual([second, third, first, ...siblings.slice(3)].map(product => 'Ver ' + product.name))
})

test('produto salva enquadramentos separados da lista, do detalhe e da galeria', async ({ page }, info) => {
  await signIn(page)
  await page.goto('/admin/produtos')
  const name = 'Produto de enquadramento'
  await page.getByRole('button', { name: 'Novo produto' }).click()
  const editor = page.getByRole('dialog', { name: 'Novo produto' })
  await editor.getByLabel('Nome do produto').fill(name)
  await editor.getByLabel('Preço (R$) 1', { exact: true }).fill('15,00')
  const main = editor.locator('.adm-image-field').first()
  await main.locator('input[type=file]').setInputFiles(resolve('public/images/kitkat-sm.webp'))
  const list = main.locator('details').filter({ hasText: 'Ver ajustes da imagem na lista' })
  const detail = main.locator('details').filter({ hasText: 'Ver ajustes da imagem no produto aberto' })
  await expect(list.locator('fieldset')).toBeHidden()
  await expect(detail.locator('fieldset')).toBeHidden()
  await list.locator('summary').click()
  await list.getByLabel('Ajuste da imagem').selectOption('contain')
  await list.getByRole('button', { name: 'Aumentar zoom' }).click()
  await expect(list.getByLabel('Zoom da imagem')).toHaveValue('110')
  const enlargedWidth = await list.locator('.adm-product-image-preview').evaluate(frame =>
    frame.querySelector('img')!.getBoundingClientRect().width / frame.getBoundingClientRect().width,
  )
  expect(enlargedWidth).toBeCloseTo(1.1)
  await list.getByRole('button', { name: 'Diminuir zoom' }).click()
  await list.getByRole('button', { name: 'Diminuir zoom' }).click()
  await list.getByLabel('Posição horizontal').press('End')
  await list.getByLabel('Posição vertical').press('Home')
  await list.locator('summary').click()
  await detail.locator('summary').click()
  await detail.getByLabel('Ajuste da imagem').selectOption('contain')
  await detail.getByRole('button', { name: 'Diminuir zoom' }).click()
  await detail.getByLabel('Posição horizontal').press('Home')
  await detail.getByLabel('Posição vertical').press('End')
  await detail.locator('summary').click()
  const confirm = page.locator('.adm-confirm')
  async function apply(field: typeof main) {
    await field.getByRole('button', { name: 'Aplicar imagem' }).click()
    await confirm.getByRole('button', { name: 'Confirmar envio' }).click()
    await expect(field.locator('input[type=file]')).toBeEnabled()
  }
  await apply(main)
  await expect(main.locator('.adm-image-drop img')).toHaveAttribute('src', /^\/api\/media\//)
  const gallery = editor.locator('.adm-image-field').last()
  await gallery.locator('input[type=file]').setInputFiles(resolve('public/images/ouro-branco-sm.webp'))
  await gallery.locator('summary').click()
  const galleryZoom = gallery.getByLabel('Zoom da imagem')
  await galleryZoom.press('Home')
  await expect(galleryZoom).toHaveValue('50')
  await galleryZoom.press('End')
  await expect(galleryZoom).toHaveValue('250')
  await apply(gallery)
  await expect(editor.getByText('Ver ajustes de foto 1', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Salvar produto' }).click()
  await confirm.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(editor).toHaveCount(0)
  await page.getByRole('button', { name: 'Editar ' + name, exact: true }).click()
  await confirm.getByRole('button', { name: 'Continuar para edição' }).click()
  const reopened = page.getByRole('dialog', { name: 'Editar produto' })
  await reopened.getByText('Ver ajustes da imagem na lista', { exact: true }).click()
  await expect(reopened.locator('details[open]').getByLabel('Zoom da imagem')).toHaveValue('90')
  await expect(reopened.locator('details[open] .adm-product-image-preview')).toHaveCSS('outline-width', '2px')
  async function expectWholeImage(container: typeof main) {
    const { within, ratio } = await container.evaluate(frame => {
      const box = frame.getBoundingClientRect()
      const image = frame.querySelector('img')!.getBoundingClientRect()
      const tolerance = 1
      return {
        within: image.left >= box.left - tolerance && image.top >= box.top - tolerance &&
          image.right <= box.right + tolerance && image.bottom <= box.bottom + tolerance,
        ratio: image.height / box.height,
      }
    })
    expect(within).toBe(true)
    expect(ratio).toBeCloseTo(0.9)
  }
  await expectWholeImage(reopened.locator('details[open] .adm-product-image-preview'))
  await reopened.locator('details[open] fieldset').screenshot({ path: info.outputPath('previa-produto-lista.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Abrir lista de categorias' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Todo o cardápio', exact: true }).click()
  const card = page.getByRole('button', { name: 'Ver ' + name, exact: true })
  await expect(card.locator('img')).toHaveCSS('object-fit', 'contain')
  const transform = (selector: string) =>
    page.locator(selector).evaluate((img: HTMLImageElement) => img.style.transform)
  await expectWholeImage(card)
  await card.click()
  const photo = page.locator('.detail-photo')
  await expect(photo.locator('img')).toHaveCSS('object-fit', 'contain')
  await expectWholeImage(photo)
  await page.getByRole('button', { name: 'Foto 2', exact: true }).click()
  expect(await transform('.detail-photo img')).toBe('translate(0%, 0%) scale(2.5)')
  const { products } = await (await page.request.get('/api/admin/products')).json()
  const product = products.find((entry: { name: string }) => entry.name === name)
  const saved = await page.request.patch('/api/admin/products/' + product.id, {
    data: { imageFrames: { ...product.imageFrames, list: { ...product.imageFrames.list, zoom: 0 } } },
  })
  expect(saved.status()).toBe(422)
})

test('destaques publicam a foto e preservam o enquadramento do card', async ({ page }, info) => {
  await signIn(page)
  const { ids } = await (await page.request.get('/api/admin/featured')).json()
  const openEditor = async () => {
    await page.goto('/admin/categorias')
    await page.getByRole('button', { name: 'Editar destaques', exact: true }).click()
    await page.getByRole('button', { name: 'Continuar para edição' }).click()
  }
  const editor = page.getByRole('dialog', { name: 'Destaques da Home' })
  const save = async () => {
    await editor.getByRole('button', { name: 'Salvar destaques', exact: true }).click()
    await page.locator('.adm-confirm').getByRole('button', { name: 'Confirmar', exact: true }).click()
    await expect(editor).toHaveCount(0)
  }
  await openEditor()
  const adjustments = editor.getByText('Ver ajustes da imagem', { exact: true })
  const preview = editor.getByRole('group', { name: 'Prévia no cardápio' })
  await expect(preview).toBeHidden()
  await adjustments.focus()
  await adjustments.press('Enter')
  await expect(preview).toBeVisible()
  await expect(preview.locator('img')).toHaveAttribute('src', /hero-cutout-sm\.webp$/)
  await editor.locator('input[type=file]').setInputFiles(resolve('public/images/kitkat-sm.webp'))
  await expect(preview.locator('img')).toHaveAttribute('src', /^blob:/)
  await preview.getByLabel('Ajuste da imagem').selectOption('cover')
  await preview.getByLabel('Posição horizontal').press('ArrowRight')
  await preview.getByLabel('Posição vertical').press('ArrowLeft')
  await preview.getByRole('button', { name: 'Aumentar zoom' }).click()
  await adjustments.click()
  await expect(preview).toBeHidden()
  await save()
  const saved = await (await page.request.get('/api/admin/featured')).json()
  expect(saved.ids).toEqual(ids)
  expect(saved.appearance.imageFrame).toEqual({ fit: 'cover', x: 1, y: -1, zoom: 110 })
  await page.goto('/')
  const tile = page.getByRole('group', { name: 'Selecionar categoria' }).getByRole('button', { name: 'Destaques', exact: true })
  await expect(tile.locator('img')).toHaveAttribute('src', saved.appearance.imageUrl)
  await expect(tile.locator('img')).toHaveCSS('object-fit', 'cover')
  expect(await tile.locator('img').evaluate((img: HTMLImageElement) => img.style.transform)).toBe('translate(1%, -1%) scale(1.1)')
  await openEditor()
  await expect(preview).toBeHidden()
  await adjustments.click()
  await expect(preview.getByLabel('Zoom da imagem')).toHaveValue('110')
  await preview.screenshot({ path: info.outputPath('previa-destaques.png') })
  await preview.getByRole('button', { name: 'Restaurar enquadramento' }).click()
  await page.locator('.adm-confirm').getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(preview.getByLabel('Zoom da imagem')).toHaveValue('100')
  await save()
  expect((await (await page.request.get('/api/catalog')).json()).featuredAppearance.imageFrame).toBeNull()
})

test('categoria pré-visualiza ícones e publica o enquadramento da foto', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin/categorias')
  const modal = page.getByRole('dialog')
  const confirmation = page.locator('.adm-confirm')
  const confirm = (name = 'Confirmar') => confirmation.getByRole('button', { name, exact: true }).click()
  const save = async () => {
    await modal.getByRole('button', { name: 'Salvar categoria' }).click()
    await confirm()
    await expect(modal).toHaveCount(0)
  }
  const name = 'Categoria de enquadramento'
  await page.getByRole('button', { name: 'Nova categoria' }).click()
  await modal.getByLabel('Nome da categoria').fill(name)
  await modal.getByLabel('Ordem de exibição').fill('0')
  const icons = modal.getByRole('combobox', { name: 'Ícone', exact: true })
  await expect(icons.locator('option')).toHaveCount(12)
  await expect(icons.locator('option[value=""]')).toHaveCount(0)
  await icons.selectOption('mix')
  await expect(modal.locator('.adm-category-icon-field .lucide-cherry')).toBeVisible()
  const preview = modal.locator('.cm-category-card-preview')
  await expect(preview.locator('.lucide-cherry')).toBeVisible()
  await modal.locator('input[type=file]').setInputFiles(resolve('public/images/kitkat-sm.webp'))
  await expect(preview.locator('img')).toHaveAttribute('src', /^blob:/)
  await modal.getByLabel('Ajuste da imagem').selectOption('cover')
  await modal.getByRole('button', { name: 'Aumentar zoom' }).click()
  await preview.scrollIntoViewIfNeeded()
  const bounds = (await preview.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2 + 10, bounds.y + bounds.height / 2 + 8)
  await page.mouse.up()
  const x = Number(await modal.getByLabel('Posição horizontal').inputValue())
  const y = Number(await modal.getByLabel('Posição vertical').inputValue())
  expect(x).toBeGreaterThan(0)
  expect(y).toBeGreaterThan(0)
  await page.route('**/api/admin/categories', async (route) => {
    const response = await route.fetch()
    const { categories } = await response.json()
    await route.fulfill({ response, json: { categories } })
  })
  await modal.getByRole('button', { name: 'Salvar categoria' }).click()
  await confirm()
  await expect(modal.getByRole('alert')).toContainText('não confirma suporte ao enquadramento')
  await expect(preview.locator('img')).toHaveAttribute('src', /^blob:/)
  await expect(modal.getByLabel('Zoom da imagem')).toHaveValue('110')
  await page.unroute('**/api/admin/categories')
  await save()

  await page.goto('/')
  const categoryRow = page.getByRole('group', { name: 'Selecionar categoria' })
  const publicTile = categoryRow.getByRole('button', { name, exact: true })
  await expect(categoryRow.getByRole('button').nth(1)).toHaveAccessibleName(name)
  await page.getByRole('button', { name: 'Abrir lista de categorias' }).click()
  const publicList = page.getByRole('dialog', { name: 'Categorias' }).locator('.cm-category-list')
  await expect(publicList.getByRole('button').nth(1)).toHaveAccessibleName(name)
  await expect(publicList.getByRole('button', { name, exact: true }).locator('.lucide-cherry')).toBeVisible()
  await page.keyboard.press('Escape')
  const image = publicTile.locator('img')
  await expect(image).toHaveCSS('object-fit', 'cover')
  expect(await image.evaluate((img: HTMLImageElement) => img.style.transform)).toBe(`translate(${x}%, ${y}%) scale(1.1)`)

  await page.setViewportSize({ width: 390, height: 850 })
  await page.goto('/admin/categorias')
  await page.getByRole('button', { name: 'Editar ' + name, exact: true }).click()
  await confirm('Continuar para edição')
  await expect(modal.getByLabel('Zoom da imagem')).toHaveValue('110')
  await expect(modal.getByLabel('Posição horizontal')).toHaveValue(String(x))
  await expect(modal.getByLabel('Posição vertical')).toHaveValue(String(y))
  await modal.getByRole('button', { name: 'Aumentar zoom' }).click()
  await save()
  await page.reload()
  await page.getByRole('button', { name: 'Editar ' + name, exact: true }).click()
  await confirm('Continuar para edição')
  await expect(modal.getByLabel('Zoom da imagem')).toHaveValue('120')
  await modal.getByRole('button', { name: 'Remover Imagem' }).click()
  await confirm('Confirmar remoção')
  await expect(preview.locator('.lucide-cherry')).toBeVisible()
  await save()
  await page.goto('/')
  await expect(publicTile.locator('.lucide-cherry')).toHaveCount(1)
  await page.goto('/admin/categorias')
  await page.getByRole('button', { name: 'Excluir ' + name, exact: true }).click()
  await confirm('Excluir categoria')
  await expect(modal).toHaveCount(0)
})

test('categoria só pode ser excluída após remover ou realocar todos os produtos', async ({ page }) => {
  await signIn(page)
  const name = 'Categoria para exclusão'
  const created = await page.request.post('/api/admin/categories', { data: { name } })
  expect(created.status()).toBe(201)
  const { category } = await created.json()
  const path = '/api/admin/categories/' + category.id
  async function createProduct(name: string, status: 'active' | 'archived') {
    const result = await page.request.post('/api/admin/products', {
      data: { name, status, category: category.id, variants: [{ label: 'Unidade', cents: 1000 }] },
    })
    expect(result.status()).toBe(201)
    return (await result.json()).product.id as string
  }
  const active = await createProduct('Produto para realocar', 'active')
  const archived = await createProduct('Produto arquivado que ainda está vinculado', 'archived')
  await page.goto('/admin/categorias')
  const remove = page.getByRole('button', { name: 'Excluir ' + name, exact: true })
  const blocked = page.getByRole('dialog', { name: 'Categoria com produtos vinculados' })
  const confirm = page.getByRole('dialog', { name: 'Excluir categoria?' })
  await remove.click()
  await expect(blocked).toContainText('2 produtos vinculados')
  await expect(blocked.getByRole('button', { name: 'Excluir categoria', exact: true })).toHaveCount(0)
  const rejected = await page.request.delete(path)
  expect(rejected.status()).toBe(409)
  expect((await rejected.json()).code).toBe('CATEGORY_HAS_PRODUCTS')
  await blocked.getByRole('button', { name: 'Entendi' }).click()
  expect((await page.request.patch('/api/admin/products/' + active, { data: { category: 'copos' } })).ok()).toBe(true)
  await remove.click()
  await expect(blocked).toContainText('1 produto vinculado')
  await blocked.getByRole('button', { name: 'Entendi' }).click()
  expect((await page.request.delete('/api/admin/products/' + archived)).ok()).toBe(true)
  await remove.click()
  await expect(confirm).toBeVisible()
  const lateProduct = await createProduct('Produto cadastrado durante a confirmação', 'active')
  await confirm.getByRole('button', { name: 'Excluir categoria', exact: true }).click()
  await expect(blocked).toContainText('1 produto vinculado')
  await blocked.getByRole('button', { name: 'Entendi' }).click()
  expect((await page.request.delete('/api/admin/products/' + lateProduct)).ok()).toBe(true)
  await remove.click()
  await confirm.getByRole('button', { name: 'Excluir categoria', exact: true }).click()
  await expect(remove).toHaveCount(0)
  expect((await page.request.get(path)).status()).toBe(404)
})

test('a foto de fábrica da categoria aparece como imagem e aceita enquadramento', async ({ page }) => {
  await signIn(page)
  const path = '/api/admin/categories/expresso'
  const { category: original } = await (await page.request.get(path)).json()
  expect(original.imageUrl).toBe('/images/atalho-acai.webp')
  const modal = page.getByRole('dialog')
  const confirmation = page.locator('.adm-confirm')
  await page.goto('/admin/categorias')
  await page.getByRole('button', { name: 'Editar Açaí Expresso', exact: true }).click()
  await confirmation.getByRole('button', { name: 'Continuar para edição' }).click()
  await expect(modal.getByLabel('Ícone', { exact: true })).toHaveValue('expresso')
  await expect(modal.getByText('Substituir imagem')).toBeVisible()
  await expect(modal.locator('.cm-category-card-preview img')).toHaveAttribute('src', original.imageUrl)
  await modal.getByRole('button', { name: 'Diminuir zoom' }).click()
  await modal.getByLabel('Posição horizontal').press('ArrowRight')
  await modal.getByRole('button', { name: 'Salvar categoria' }).click()
  await confirmation.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(modal).toHaveCount(0)
  try {
    const { category } = await (await page.request.get(path)).json()
    expect(category.imageUrl).toBe(original.imageUrl)
    expect(category.imageFrame).toMatchObject({ zoom: 90, x: 1 })
    await page.goto('/')
    const image = page.getByRole('button', { name: 'Açaí Expresso', exact: true }).locator('img')
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.style.transform)).toBe('translate(1%, 0%) scale(0.9)')
  } finally {
    const { updatedAt, ...originalData } = original
    const restored = await page.request.patch(path, { data: { ...originalData, imageFrame: null } })
    expect(restored.ok()).toBe(true)
  }
})

test('cadastro com foto → QR exportado → pedido → agente → histórico e ranking', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(100000)
  await signIn(page)
  await page.goto('/admin/produtos')
  await page.getByRole('button', { name: 'Novo produto' }).click()
  const modal = page.getByRole('dialog')
  const confirmation = page.locator('.adm-confirm')
  const writes: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/admin/') && ['POST', 'PATCH', 'DELETE'].includes(request.method()))
      writes.push(pathname)
  })
  const name = 'Item de homologação ' + randomUUID().slice(0, 6)
  await modal.getByLabel('Nome do produto').fill(name)
  await modal.getByRole('combobox', { name: /^Categoria/ }).selectOption('copos')
  await modal.getByLabel('Descrição', { exact: true }).fill('Amostra do banco isolado de testes.')
  await modal.getByLabel('Tamanho 1', { exact: true }).fill('300 ml')
  await modal.getByLabel('Preço (R$) 1', { exact: true }).fill('18,00')
  await modal.locator('input[type=file]').first().setInputFiles(resolve('public/images/favicon.png'))
  await modal.getByRole('button', { name: 'Aplicar imagem' }).click()
  await confirmation.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await expect(modal.getByRole('button', { name: 'Aplicar imagem' })).toBeVisible()
  expect(writes).toEqual([])
  await modal.getByRole('button', { name: 'Aplicar imagem' }).click()
  await confirmation.getByRole('button', { name: 'Confirmar envio' }).click()
  await expect(modal.getByRole('button', { name: 'Aplicar imagem' })).toHaveCount(0)
  await modal.getByRole('button', { name: 'Salvar produto' }).click()
  const cancel = confirmation.getByRole('button', { name: 'Cancelar', exact: true })
  await expect(cancel).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(confirmation).toHaveCount(0)
  await expect(modal.getByLabel('Nome do produto')).toHaveValue(name)
  expect(writes).toEqual(['/api/admin/uploads'])
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith('/admin/products'),
  )
  await modal.getByRole('button', { name: 'Salvar produto' }).click()
  await confirmation.getByRole('button', { name: 'Confirmar', exact: true }).click()
  const savedResponse = await saved
  expect(savedResponse.ok()).toBe(true)
  const { product } = await savedResponse.json()
  expect(product.imageUrl).toMatch(/^\/api\/(v1\/)?media\//)
  await expect(modal).toHaveCount(0)
  await page.goto('/admin/mesas')
  await page.getByRole('button', { name: 'Cadastrar mesas' }).click()
  await modal.getByLabel('Número da mesa').fill('5')
  await modal.getByRole('button', { name: 'Cadastrar', exact: true }).click()
  await confirmation.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(modal).toHaveCount(0)
  const card = page.locator('.adm-table-card').filter({ hasText: 'Mesa 05' })
  await card.getByRole('button', { name: 'QR Code' }).click()
  const link = await modal.getByRole('link', { name: 'Abrir cardápio da mesa' }).getAttribute('href')
  expect(link).toMatch(/\/mesa\/[a-f0-9]{64}$/)
  const download = page.waitForEvent('download')
  await modal.getByRole('button', { name: 'PNG', exact: true }).click()
  const pngFile = await (await download).path()
  const png = PNG.sync.read(await readFile(pngFile!))
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)
  expect(decoded?.data).toBe(link)
  const pdfDownload = page.waitForEvent('download')
  await modal.getByRole('button', { name: 'PDF', exact: true }).click()
  const pdf = await PDFDocument.load(await readFile((await (await pdfDownload).path())!))
  expect(pdf.getPageCount()).toBe(1)
  const shopper = await browser.newContext({ baseURL })
  try {
    const customer = await shopper.newPage()
    await customer.goto(decoded!.data)
    await expect(customer.getByText('Mesa 05', { exact: true }).first()).toBeVisible()
    await customer.getByRole('searchbox').first().fill(name)
    await customer.getByRole('button', { name: 'Personalizar ' + name, exact: true }).click()
    await customer.getByRole('button', { name: 'Aumentar quantidade' }).click()
    await customer.getByRole('button', { name: /Adicionar ao carrinho.*36,00/ }).click()
    await customer.locator('#cart-trigger').click()
    await customer.getByRole('button', { name: 'Revisar pedido', exact: true }).click()
    await expect(customer.getByRole('dialog')).toContainText('Mesa 05')
    const posted = customer.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/orders'),
    )
    await customer.getByRole('button', { name: 'Confirmar envio do pedido' }).click()
    const response = await posted
    expect(response.ok()).toBe(true)
    const { order } = await response.json()
    expect(order.total).toBe(3600)
    await page.goto('/admin/pedidos')
    const ticket = page.locator('.adm-order').filter({ hasText: name })
    await expect(ticket).toContainText('Mesa 05')
    await expect(ticket).toContainText('Pendente')
    const agentResult = await page.request.post('/api/admin/agents', {
      data: { name: 'Simulador da suíte' },
    })
    expect(agentResult.ok()).toBeTruthy()
    const { secret } = await agentResult.json()
    const state = await mkdtemp(join(tmpdir(), 'creme-estacao-'))
    const cfg = join(state, 'agent.json')
    await writeFile(cfg, JSON.stringify({ backend: baseURL, stateDirectory: state, pollSeconds: 5 }))
    await run(process.execPath, ['print-agent/agent.ts', '--config', cfg, '--once'], {
      windowsHide: true,
      env: { ...process.env, CREME_AGENT_TOKEN: secret },
      timeout: 25000,
    })
    const logs = await readdir(join(state, 'simulacoes'))
    expect(logs).toHaveLength(1)
    const receipt = await readFile(join(state, 'simulacoes', logs[0]), 'utf8')
    expect(receipt).toContain('MESA 05')
    expect(receipt).toContain('36,00')
    await page.goto('/admin/impressoras')
    const printHistory = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Fila e histórico recente' }) })
    await expect(printHistory.getByText('Últimas 24 horas', { exact: true })).toBeVisible()
    await expect(printHistory.getByRole('row', { name: /Pedido #\d{2}.*Simulação concluída/ })).toBeVisible()
    await page.goto('/admin/pedidos')
    await expect(ticket).toContainText('Simulação concluída')
    await ticket.getByRole('button', { name: 'Ver pedido' }).click()
    await modal.getByRole('button', { name: 'Finalizar pedido', exact: true }).click()
    await page.getByRole('button', { name: 'Confirmar finalização' }).click()
    await expect(modal.locator('.adm-badge.green')).toHaveText('Finalizado')
    await page.goto('/admin')
    await expect(page.locator('.adm-bars')).toContainText(name)
    const metrics = await (await page.request.get('/api/admin/dashboard')).json()
    expect(metrics.dashboard.products.find((p: { id: string }) => p.id === product.id)).toMatchObject({
      units: 2,
      total: 3600,
    })
    await page.goto('/admin/produtos')
    const edit = page.getByRole('button', { name: 'Editar ' + name, exact: true })
    await edit.click()
    await cancel.click()
    await expect(modal).toHaveCount(0)
    await expect(edit).toBeFocused()
    await edit.click()
    await confirmation.getByRole('button', { name: 'Continuar para edição' }).click()
    await modal.getByLabel('Preço (R$) 1', { exact: true }).fill('24,50')
    await modal.getByRole('button', { name: 'Salvar produto' }).click()
    await confirmation.getByRole('button', { name: 'Confirmar', exact: true }).click()
    await expect(modal).toHaveCount(0)
    const menu = await (await shopper.request.get('/api/catalog')).json()
    expect(menu.products.find((p: { id: string }) => p.id === product.id).variants[0].cents).toBe(2450)
    const snapshot = await (await page.request.get('/api/admin/orders/' + order.id)).json()
    expect(snapshot.order.items[0].unitCents).toBe(1800)
    await page.getByRole('button', { name: 'Excluir ' + name, exact: true }).click()
    const beforeDelete = writes.length
    await cancel.click()
    await expect(edit).toBeVisible()
    expect(writes).toHaveLength(beforeDelete)
    await page.getByRole('button', { name: 'Excluir ' + name, exact: true }).click()
    await modal.getByRole('button', { name: 'Confirmar exclusão' }).click()
    await expect(modal).toHaveCount(0)
    const after = await (await shopper.request.get('/api/catalog')).json()
    expect(after.products.some((p: { id: string }) => p.id === product.id)).toBe(false)
    const preserved = await (await page.request.get('/api/admin/orders/' + order.id)).json()
    expect(preserved.order.total).toBe(3600)
    await page.goto('/admin')
    await page.screenshot({ path: info.outputPath('visao-geral.png') })
  } finally {
    await shopper.close()
  }
})

test('consulta na raiz, mesa por QR e configurações de pedidos', async ({ page, browser, baseURL }, info) => {
  await signIn(page)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible()
  await expect(page.getByText('nas últimas 24 horas', { exact: false })).toBeVisible()
  await expect(page.getByText('neste mês', { exact: false })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Relatórios' })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('visao-geral.png') })
  await page.goto('/admin/relatorios')
  await expect(page.getByRole('heading', { name: 'Área indisponível' })).toBeVisible()
  expect((await page.request.get('/api/admin/reports')).status()).toBe(404)
  await page.getByRole('link', { name: 'Pedidos', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Pedidos', exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('pedidos.png') })
  await page.goto('/admin/configuracoes')
  await page.getByRole('button', { name: 'Pedidos', exact: true }).click()
  await expect(page.getByLabel('Período do histórico de pedidos')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Entrega dos pedidos' })).toBeVisible()
  expect((await page.request.get('/api/admin/settings/order-cycle')).status()).toBe(404)
  const { table } = await (await page.request.post('/api/admin/tables', { data: { number: 821 } })).json()
  await page.goto('/admin/mesas')
  await expect(page.getByRole('heading', { name: 'Mesas e QR Codes' })).toBeVisible()
  await expect(page.getByText('Mesa 821', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('mesas.png') })
  const customer = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  try {
    const menu = await customer.newPage()
    const waitForPhotos = async () => {
      for (const selector of ['.cm-shortcut img', '.cm-product-card img']) {
        const photo = menu.locator(selector).first()
        await expect(photo).toBeVisible()
        await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
      }
    }
    await menu.goto('/mesa/' + table.token)
    await expect(menu.locator('.cm-service-bar')).toContainText('Mesa 821')
    await expect(menu.locator('#cart-trigger')).toBeVisible()
    await expect(menu.locator('.cm-history-trigger')).toBeVisible()
    await waitForPhotos()
    await menu.screenshot({ path: info.outputPath('cardapio-mesa.png') })
    await menu.goto('/?mesa=821')
    await expect(menu.getByRole('button', { name: 'Explorar cardápio', exact: true }).first()).toBeVisible()
    await expect(menu.locator('.cm-product-card').first()).toBeVisible()
    await expect(menu.locator('.cm-add, #cart-trigger, .cm-history-trigger, .cm-order-notice')).toHaveCount(0)
    expect(await menu.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await waitForPhotos()
    await menu.screenshot({ path: info.outputPath('cardapio-raiz.png') })
    expect((await customer.request.get('/api/me/orders')).status()).toBe(404)
    await page.request.post('/api/admin/tables/' + table.id + '/rotate', { data: {} })
    await menu.goto('/mesa/' + table.token)
    await expect(menu.getByText('Esta mesa não está disponível para pedidos no momento.')).toBeVisible()
    await expect(menu.locator('.cm-add, #cart-trigger, .cm-history-trigger')).toHaveCount(0)
    await menu.getByRole('link', { name: 'Abrir cardápio' }).click()
    await expect(menu).toHaveURL(new URL('/', baseURL!).href)
  } finally {
    await customer.close()
  }
})

test('visão geral atualiza à meia-noite e pedidos indicam a janela de 24 horas', async ({ page }, info) => {
  await signIn(page)
  let overview = 0
  await page.route('**/api/admin/dashboard', route => {
    const first = ++overview === 1
    return route.fulfill({ json: { dashboard: {
      day: first ? '2026-12-01' : '2026-12-02',
      last24Hours: 7,
      summary: {
        orders: first ? 7 : 0, units: 0, preparing: 0, completed: 0, cancelled: 0,
        total: first ? 5000 : 0, completedTotal: first ? 2750 : 0, cancelledTotal: first ? 2100 : 0,
      },
      products: [],
      refreshInMs: first ? 600 : 60000,
    } } })
  })
  await page.clock.install()
  await page.goto('/admin')
  await expect(page.locator('.adm-dashboard-banner')).toContainText('01/12/2026')
  await expect(page.locator('.adm-kpis section').filter({ hasText: 'Valor registrado' })).toContainText('27,50')
  await expect(page.locator('.adm-list-row').filter({ hasText: 'Valor dos cancelados' })).toContainText('21,00')
  await page.clock.runFor(1800)
  await expect(page.locator('.adm-dashboard-banner')).toContainText('02/12/2026')
  await expect(page.getByText('7 nas últimas 24 horas')).toBeVisible()
  const item = {
    id: 'pedido', number: 7, sequence: 99, table: { name: 'Mesa 21' },
    status: 'em_preparacao', printStatus: 'pending', total: 1800,
    items: [{ id: 'item', name: 'KitKat com Ovomaltine', quantity: 1, choices: {} }],
    createdAt: '2026-12-01T02:58:00.000Z',
  }
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: { orders: [item] } }))
  await page.goto('/admin/pedidos')
  await expect(page.getByRole('button', { name: 'Em preparação', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const card = page.locator('.adm-order')
  await expect(card).toContainText('Mesa 21')
  await expect(page.getByText('Pedidos das últimas 24 horas.', { exact: true })).toBeVisible()
  await expect(card).toContainText('Impressão · Pendente')
  await page.screenshot({ path: info.outputPath('pedidos-24h.png') })
})

test('card mostra todo o pedido e preserva as personalizações registradas', async ({ page, browser, baseURL }, info) => {
  await signIn(page)
  const extras = ['Leite Ninho', 'Granola', 'Mel', 'Paçoca', 'Coco']
  const description = 'Açaí servido com uma camada de fruta.'
  const groups = [
    { id: 'flavor', label: 'Sabores', min: 1, max: 1, options: [{ name: 'Chocolate', cents: 0 }] },
    { id: 'extras', label: 'Adicionais', min: 0, max: 5, options: extras.map(name => ({ name, cents: 0 })) },
  ]
  const created = await page.request.post('/api/admin/products', { data: {
    name: 'Açaí de produção', category: 'copos', description, variants: [{ label: '500 ml', cents: 2200 }], groups,
  } })
  expect(created.ok()).toBe(true)
  const { product } = await created.json()
  const { table } = await (await page.request.post('/api/admin/tables', { data: { number: 830 } })).json()
  const { products, categories } = await (await page.request.get('/api/catalog')).json()
  const available = products.filter((p: { id: string; available: boolean; groups: { min: number }[] }) =>
    p.id !== product.id && p.available && p.groups.every(g => !g.min))
  const different = available.find((p: { category: string }) => p.category !== 'copos')
  expect(different).toBeDefined()
  const base = [different, ...available.filter((p: { id: string }) => p.id !== different.id).slice(0, 3)]
  const categoryName = (id: string) => categories.find((c: { id: string }) => c.id === id).name
  expect(base).toHaveLength(4)
  const baseLines = base.map((p: { id: string; variants: { label: string; cents: number }[] }) => ({
    productId: p.id, variant: p.variants[0].label, expectedUnitCents: p.variants[0].cents, quantity: 1,
  }))

  const shopper = await browser.newContext({ baseURL })
  try {
    expect((await shopper.request.post('/api/guest-session')).ok()).toBe(true)
    const submit = (lines: unknown[], note = '') => shopper.request.post('/api/orders', { data: {
      idempotencyKey: randomUUID(), tableToken: table.token, lines, note,
    } })
    // Keep a short card on either side of the detailed order for responsive row comparisons.
    const single = await submit([baseLines[0]])
    expect(single.ok()).toBe(true)
    const { order: singleOrder } = await single.json()
    const response = await submit([{
      productId: product.id, quantity: 2, variant: '500 ml', expectedUnitCents: 2200,
      choices: { flavor: ['Chocolate'], extras }, note: 'Sem banana. Enviar dois copos.',
    }, ...baseLines], 'Identificar as porções.')
    expect(response.ok()).toBe(true)
    const { order } = await response.json()
    expect((await submit([baseLines[1]])).ok()).toBe(true)
    expect((await submit([baseLines[2]])).ok()).toBe(true)
    const modified = await page.request.patch('/api/admin/products/' + product.id, { data: {
      name: 'Cadastro atualizado', category: different.category, description: 'Descrição depois da compra',
      groups: [groups[0], { ...groups[1], label: 'Complementos novos', max: 1, options: [{ name: 'Canela', cents: 0 }] }],
    } })
    expect(modified.ok()).toBe(true)

    await page.goto('/admin/pedidos')
    const card = page.locator('.adm-order').filter({ hasText: 'Açaí de produção' })
    await expect(card.locator('.adm-between').first()).toContainText('#' + String(order.number).padStart(2, '0'))
    const items = card.locator('.adm-order-item')
    await expect(items).toHaveCount(5)
    const categoryLabel = '.adm-order-item-category'
    await expect(items.first().locator(categoryLabel + ' + .adm-order-item-name')).toHaveCount(1)
    await expect(items.first().locator(categoryLabel)).toHaveText(categoryName('copos'))
    const short = page.locator('.adm-order').filter({ has: page.getByText('#' + String(singleOrder.number).padStart(2, '0'), { exact: true }) })
    await expect(short.locator(categoryLabel)).toHaveText(categoryName(different.category))
    await expect(items.first()).toContainText('2× Açaí de produção')
    await expect(items.first()).toContainText('500 ml · Sabor Chocolate')
    await expect(items.first()).toContainText('Adicionais ' + extras.join(', '))
    await expect(items.first()).toContainText('Sem banana. Enviar dois copos.')
    await expect(items.first()).toContainText(description)
    for (let i = 0; i < base.length; i++) {
      await expect(items.nth(i + 1)).toContainText(base[i].name)
      await expect(items.nth(i + 1).locator(categoryLabel)).toHaveText(categoryName(base[i].category))
    }
    await expect(card).toContainText('Identificar as porções.')
    await expect(card).not.toContainText(/Cadastro atualizado|Complementos novos|Descrição depois da compra/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      const footer = card.locator('.adm-order-footer')
      const lastItem = items.last()
      expect((await footer.boundingBox())!.y).toBeGreaterThanOrEqual((await lastItem.boundingBox())!.y + (await lastItem.boundingBox())!.height)
      const rows = await page.locator('.adm-order').evaluateAll(cards => {
        const rows = new Map<number, { bottom: number; footerBottom: number; items: number }[]>()
        for (const card of cards) {
          const { top, bottom } = card.getBoundingClientRect()
          const row = rows.get(top) ?? []
          row.push({ bottom, footerBottom: card.querySelector('.adm-order-footer')!.getBoundingClientRect().bottom,
            items: card.querySelectorAll('.adm-order-item').length })
          rows.set(top, row)
        }
        return [...rows.values()]
      })
      if (width >= 1024) {
        const mixedRow = rows.find(row => row.some(entry => entry.items === 5))!
        expect(mixedRow.length).toBeGreaterThan(1)
        for (const row of rows) {
          expect(new Set(row.map(entry => entry.bottom)).size).toBe(1)
          expect(new Set(row.map(entry => entry.footerBottom)).size).toBe(1)
        }
      } else if (width <= 390) {
        expect(rows.every(row => row.length === 1)).toBe(true)
        const shortCard = page.locator('.adm-order').filter({ has: page.getByRole('heading', { name: table.name, exact: true }) }).last()
        expect((await shortCard.boundingBox())!.height).toBeLessThan((await card.boundingBox())!.height)
      }
      if ([1440, 768, 390].includes(width))
        await page.screenshot({ fullPage: true, path: info.outputPath('pedidos-' + width + '.png') })
    }
    await card.getByRole('button', { name: 'Ver pedido' }).click()
    await expect(page.getByRole('dialog')).toContainText('Açaí de produção')
  } finally {
    await shopper.close()
  }
})

test('a auditoria deixa de exibir um registro vencido mesmo com a resposta anterior em cache', async ({ page }) => {
  await signIn(page)
  let requests = 0
  await page.route('**/api/admin/audit', async route => {
    requests++
    await route.fulfill({
      json: { logs: requests === 1 ? [{
        id: 1, actor: 'qa', target: 'evento-a-expirar', action: 'product.update',
        createdAt: '2026-12-04T08:00:00.000Z', expiresInMs: 1800,
      }] : [] },
    })
  })
  await page.goto('/admin/configuracoes')
  await page.getByRole('button', { name: 'Segurança', exact: true }).click()
  await expect(page.getByText('qa · evento-a-expirar')).toBeVisible()
  await expect(page.getByText('Nenhuma atividade registrada nas últimas 24 horas.')).toBeVisible()
  await page.getByRole('button', { name: 'Geral', exact: true }).click()
  await page.getByRole('button', { name: 'Segurança', exact: true }).click()
  await expect(page.getByText('qa · evento-a-expirar')).toHaveCount(0)
  expect(requests).toBeGreaterThanOrEqual(2)
})

test('a troca de foto chega ao celular que já tem a foto anterior em cache', async ({ page, browser, baseURL }) => {
  await signIn(page)
  const suffix = randomUUID().slice(0, 6)
  const categoryName = 'Fotos QA ' + suffix
  const created = await page.request.post('/api/admin/categories', { data: { name: categoryName } })
  expect(created.status()).toBe(201)
  const { category } = await created.json()
  const upload = async (shade: number) => {
    const pixel = new PNG({ width: 2, height: 2 })
    pixel.data.fill(shade)
    const result = await page.request.post('/api/admin/uploads', {
      multipart: { file: { name: 'foto.png', mimeType: 'image/png', buffer: PNG.sync.write(pixel) } },
    })
    expect(result.status()).toBe(201)
    return (await result.json()).url as string
  }
  const original = await upload(160)
  const first = await page.request.post('/api/admin/products', {
    data: { name: 'Foto QA ' + suffix, category: category.id, imageUrl: original,
      variants: [{ label: 'Unidade', cents: 1000 }] },
  })
  expect(first.status()).toBe(201)
  const { product } = await first.json()
  const phone = await browser.newPage({ baseURL, viewport: { width: 393, height: 850 }, isMobile: true, hasTouch: true })
  try {
    const openCategory = async () => {
      await phone.getByRole('button', { name: 'Abrir lista de categorias' }).click()
      await phone.getByRole('dialog').getByRole('button', { name: categoryName, exact: true }).click()
      const photo = phone.locator('.cm-product-card img').first()
      await photo.scrollIntoViewIfNeeded()
      await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
      return photo
    }
    await phone.goto('/')
    await expect(await openCategory()).toHaveAttribute('src', original)
    const previous = await page.request.get('/api/catalog')
    const replacement = await upload(215)
    expect(replacement).not.toBe(original)
    expect((await page.request.patch('/api/admin/products/' + product.id, { data: { imageUrl: replacement } })).ok()).toBeTruthy()
    const projection = await page.request.get('/api/catalog', { headers: { 'If-None-Match': previous.headers().etag } })
    expect(projection.status()).toBe(200)
    expect(projection.headers().etag).not.toBe(previous.headers().etag)
    await phone.reload()
    await expect(await openCategory()).toHaveAttribute('src', replacement)
  } finally {
    await phone.close()
  }
})
