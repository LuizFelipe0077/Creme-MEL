import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'

async function openGenerator(page: Page) {
  const response = await page.request.post('/api/admin/login', { data: {
    username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD,
  } })
  expect(response.ok()).toBeTruthy()
  await page.goto('/admin/configuracoes')
  await page.getByRole('button', { name: 'Cardápio impresso', exact: true }).click()
}

async function download(page: Page, info: TestInfo, press: boolean, name: string) {
  const ack = page.getByRole('checkbox', { name: /Li os avisos/ })
  const button = page.getByRole('button', { name: press ? 'Baixar PDF para gráfica' : 'Baixar PDF de revisão' })
  await expect.poll(async () => await button.isEnabled() || await ack.isVisible()).toBe(true)
  if (await ack.isVisible()) await ack.check()
  await expect(button).toBeEnabled()
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
  const path = info.outputPath(name + '.pdf')
  await file.saveAs(path)
  return PDFDocument.load(await readFile(path))
}

test('mantém categorias abertas alinhadas e empilha a prévia em telas estreitas', async ({ page }, info) => {
  await openGenerator(page)
  await page.getByRole('button', { name: 'Conteúdo', exact: true }).click()
  const categories = page.locator('.pm-category')
  const categoryName = 'Açaí Expresso'
  const selection = page.getByRole('checkbox', { name: 'Selecionar categoria ' + categoryName, exact: true })
  const category = categories.filter({ has: selection })
  const toggle = category.getByRole('button', { name: /^Açaí Expresso/ })
  const down = category.getByRole('button', { name: 'Descer ' + categoryName, exact: true })
  await toggle.focus()
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const products = category.locator('.pm-product-list')
  await expect(products).toBeVisible()
  const product = products.getByRole('checkbox').first()
  await product.uncheck()
  await expect(selection).toHaveJSProperty('indeterminate', true)
  await product.check()
  await down.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')

  for (const width of [1440, 1024, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 960 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const checkboxBox = (await selection.boundingBox())!
    const toggleBox = (await toggle.boundingBox())!
    const downBox = (await down.boundingBox())!
    const productBox = (await product.boundingBox())!
    const productActionBox = (await products.locator('.pm-item-tools').first().boundingBox())!
    expect(toggleBox.x).toBeGreaterThan(checkboxBox.x + checkboxBox.width)
    expect(toggleBox.x + toggleBox.width).toBeLessThan(downBox.x)
    expect(productBox.y).toBeGreaterThan(toggleBox.y + toggleBox.height)
    expect(productBox.x).toBeCloseTo(checkboxBox.x, 0)
    expect(productActionBox.x + productActionBox.width).toBeCloseTo(downBox.x + downBox.width, 0)
    const settings = (await page.locator('.pm-settings').boundingBox())!
    const proof = (await page.locator('.pm-proof').boundingBox())!
    if (width >= 1024) {
      expect(proof.y).toBe(settings.y)
      expect(proof.x).toBeCloseTo(settings.x + settings.width, 0)
    } else {
      expect(proof.x).toBe(settings.x)
      expect(proof.y).toBeCloseTo(settings.y + settings.height, 0)
    }
    if ([1440, 900, 320].includes(width)) {
      await product.scrollIntoViewIfNeeded()
      await page.screenshot({ path: info.outputPath('conteudo-' + width + '.png') })
    }
  }
  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(products).toBeHidden()
})

test('interrompe a exportação se o cadastro mudou e mostra o novo preço', async ({page}, info) => {
  let newRevision = false
  await page.route('**/api/admin/print-menu', async route => {
    const response = await route.fetch()
    const data = await response.json()
    const product = {...data.products.find((p: { available: boolean }) => p.available),
      imageUrl:'', gallery:[], id:'novo-print-qa',slug:'novo-print-qa',name:'Água de açaí',variants:[{label:'Taça',cents:newRevision ? 5399 : 3812}]}
    await route.fulfill({ response, json: {...data, revision:data.revision + Number(newRevision), products:[product]} })
  })
  await openGenerator(page)
  await page.getByRole('button', { name:'Apresentação', exact:true }).click()
  await page.getByLabel('Incluir capa', { exact:true }).uncheck()
  await expect(page.getByRole('img', { name:'Página 1' })).toContainText('38,12')
  await page.getByRole('button',{name:'Exportar',exact:true}).click()
  const confirm = page.getByRole('button',{name:'Baixar PDF de revisão'})
  await expect(confirm).toBeEnabled()
  newRevision = true
  const downloads: string[] = []
  page.on('download', file => downloads.push(file.suggestedFilename()))
  await confirm.click()
  await expect(page.getByRole('status').filter({hasText:'O catálogo mudou'})).toBeVisible()
  await expect(page.getByRole('img', {name:'Página 1'})).toContainText('53,99')
  expect(downloads.length).toBe(0)
  const fresh = await download(page,info,false,'preco-atualizado')
  expect(fresh.getPageCount()).toBe(1)
})

test('exporta o catálogo completo para revisão e gráfica e preserva a loja', async ({ page }, info) => {
  const writes: string[] = []
  page.on('request', request => {
    if (request.url().includes('/api/') && !['GET','HEAD'].includes(request.method())) writes.push(request.method() + ' ' + request.url())
  })
  await openGenerator(page)
  await page.getByRole('button', { name: 'Exportar', exact: true }).click()
  const review = await download(page, info, false, 'editorial-revisao')
  const press = await download(page, info, true, 'editorial-grafica')
  expect(review.getPageCount()).toBeGreaterThan(2)
  expect(press.getPageCount()).toBe(review.getPageCount())
  for (const sheet of review.getPages()) {
    expect(sheet.getWidth() * 25.4 / 72).toBeCloseTo(210, 3)
    expect(sheet.getHeight() * 25.4 / 72).toBeCloseTo(297, 3)
  }
  for (const sheet of press.getPages()) {
    expect(sheet.getTrimBox().width * 25.4 / 72).toBeCloseTo(210, 3)
    expect(sheet.getBleedBox().width * 25.4 / 72).toBeCloseTo(216, 3)
  }
  await page.getByRole('button', { name: 'Próxima página' }).click()
  await page.getByRole('img', { name: 'Página 2', exact: true }).screenshot({
    path: info.outputPath('editorial-pagina-2.png'), style: '.print-menu-proof-surface { max-height: none; }',
  })
  expect(writes).toEqual([])
})

test('pagina nomes e descrições extensos em A5 com marcas de corte', async ({page}, info) => {
  await page.route('**/api/admin/print-menu', async route => {
    const response = await route.fetch()
    const data = await response.json()
    const base = data.products.find((p: {available: boolean}) => p.available)
    const products = Array.from({ length: 4 }, (_, i) => ({
      ...base, id:'prova-impressa-' + i, slug:'prova-impressa-' + i, order:i, imageUrl:'', gallery:[],
      name:'Taça de açaí com creme de cupuaçu, raspas de chocolate e morangos frescos — tamanho especial ' + (i + 1),
      description:'Esta descrição de teste exercita a leitura de parágrafos longos, com acentuação, pontuação e quebras de linha. '.repeat(8),
      variants:[{label:'Taça individual de 300 ml',cents:2237},{label:'Taça grande de 500 ml',cents:3519}],
    }))
    await route.fulfill({response,json:{...data,products}})
  })
  await openGenerator(page)
  await page.getByRole('button',{name:'Apresentação',exact:true}).click()
  await page.getByLabel('Incluir capa',{exact:true}).uncheck()
  await page.getByLabel('Formato do papel').selectOption('A5')
  await page.getByLabel('Descrições').selectOption('full')
  await page.getByLabel('Tipografia').selectOption('14')
  await page.getByText('Preparação para impressão',{exact:true}).click()
  await page.getByLabel('Marcas de corte').check()
  await page.getByRole('button',{name:'Exportar',exact:true}).click()
  const pdf = await download(page,info,true,'descricao-extensa')
  expect(pdf.getPageCount()).toBeGreaterThan(1)
  const sheet = pdf.getPages()[0]
  expect(sheet.getWidth()).toBeGreaterThan(sheet.getBleedBox().width)
})

for (const scenario of [
  { template: 'Clássico Elegante', format: 'A5', orientation: 'landscape', name: 'classico', categories: ['Milk-Shakes'], photos: false },
  { template: 'Fotográfico Premium', format: 'A3', orientation: 'portrait', name: 'fotografico', categories: ['Copos Especiais','Cafés Gelados'], photos: true },
]) {
  test('gera e revisa a seleção no modelo ' + scenario.template, async ({ page }, info) => {
    await openGenerator(page)
    await page.getByText(scenario.template, { exact: true }).first().click()
    await page.getByRole('button', { name: 'Conteúdo', exact: true }).click()
    await page.getByRole('button', { name: 'Desmarcar todas' }).click()
    for (const category of scenario.categories) {
      await page.getByRole('checkbox', { name: 'Selecionar categoria ' + category, exact: true }).check()
    }
    await page.getByRole('button', { name: 'Apresentação', exact: true }).click()
    await page.getByLabel('Formato do papel').selectOption(scenario.format)
    await page.getByLabel('Orientação', { exact: true }).selectOption(scenario.orientation)
    await page.getByLabel('Incluir fotografias dos produtos').setChecked(scenario.photos)
    await page.getByLabel('Descrições', { exact: true }).selectOption('full')
    if (scenario.photos) {
      await page.getByLabel('Fotografia da capa').selectOption({index: 1})
    } else {
      await page.getByLabel('Incluir capa', { exact: true }).uncheck()
    }
    await page.getByRole('button', { name: 'Exportar', exact: true }).click()
    const pdf = await download(page, info, true, scenario.name)
    expect(pdf.getPageCount()).toBeGreaterThan(0)
    const trim = pdf.getPages()[0].getTrimBox()
    expect(trim.width * 25.4 / 72).toBeCloseTo(scenario.format === 'A5' ? 210 : 297, 3)
    expect(trim.height * 25.4 / 72).toBeCloseTo(scenario.format === 'A5' ? 148 : 420, 3)
    await page.getByRole('img', { name: 'Página 1', exact: true }).screenshot({
      path: info.outputPath(scenario.name + '-pagina-1.png'), style: '.print-menu-proof-surface { max-height: none; }',
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
}
