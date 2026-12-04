import { expect, test } from '@playwright/test'

test('Todo o cardápio mostra cada produto na seção da sua categoria', async ({ page }) => {
  const response = await page.request.get('/api/catalog')
  expect(response.ok()).toBeTruthy()
  const { categories, products } = (await response.json()) as {
    categories: { id: string; name: string }[]
    products: { category: string; name: string }[]
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Abrir lista de categorias' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Todo o cardápio', exact: true }).click()
  const groups = categories
    .map((category) => ({
      ...category,
      items: products.filter((product) => product.category === category.id),
    }))
    .filter((category) => category.items.length > 0)
  await expect(page.getByRole('heading', { name: 'Cardápio completo', exact: true })).toBeVisible()
  await expect(page.locator('.cm-menu-category > h3')).toHaveText(
    groups.map((category) => category.name),
  )
  await expect(page.locator('.cm-product-card')).toHaveCount(products.length)
  for (const { name, items } of groups) {
    const section = page.getByRole('region', { name, exact: true })
    expect(await section.locator('.cm-card-photo').evaluateAll(buttons =>
      buttons.map(button => button.getAttribute('aria-label')))).toEqual(items.map(item => 'Ver ' + item.name))
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Destaques e categorias usam o mesmo estado e preservam a posição vertical', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const { categories } = await (await page.request.get('/api/catalog')).json() as { categories: { name: string }[] }
  const categoryNames = ['Destaques', ...categories.map(category => category.name)]
  const row = page.getByRole('group', { name: 'Selecionar categoria' })
  await expect(row.getByRole('button').first()).toHaveAccessibleName('Destaques')
  await expect(row.locator('button[aria-pressed=true]')).toHaveAccessibleName('Destaques')
  await expect(row.getByRole('button')).toHaveText(categoryNames)
  await expect(page.getByRole('heading', { name: 'Destaques da Creme & Mel' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ver todos', exact: true })).toHaveCount(0)
  await expect(page.locator('.cm-shortcuts').getByRole('button', { name: 'Ver todas' })).toHaveCount(0)
  await expect(page.locator('.cm-shortcut-image img').first()).toBeVisible()
  await page.locator('.cm-shortcuts').screenshot({ path: info.outputPath('categorias-mobile.png') })
  await page.evaluate(() => window.scrollTo({ top: 120, behavior: 'instant' }))
  const y = await page.evaluate(() => window.scrollY)
  const picker = page.getByRole('button', { name: 'Abrir lista de categorias' })
  await expect(
    page.locator('.cm-shortcut-heading').getByRole('button', { name: 'Abrir lista de categorias' }),
  ).toBeVisible()
  expect(await picker.textContent()).toBe('')
  await picker.focus()
  await page.keyboard.press('Enter')
  const list = page.getByRole('dialog', { name: 'Categorias' })
  await expect(list.locator('.cm-category-list button')).toHaveText([...categoryNames, 'Todo o cardápio'])
  await expect(list.locator('.cm-category-list button > svg[aria-hidden=true]')).toHaveCount(categoryNames.length + 1)
  await expect(list.getByRole('button', { name: 'Destaques' })).toHaveAttribute('aria-pressed', 'true')
  const bounds = (await list.boundingBox())!
  const viewportHeight = page.viewportSize()!.height
  expect(bounds.y).toBeGreaterThan(0)
  expect(Math.abs(bounds.y - (viewportHeight - bounds.y - bounds.height))).toBeLessThan(1)
  await list.getByRole('button', { name: 'Todo o cardápio', exact: true }).scrollIntoViewIfNeeded()
  await expect(list.getByRole('button', { name: 'Todo o cardápio', exact: true })).toBeInViewport()
  await list.getByRole('button', { name: 'Açaí na Tigela', exact: true }).click()
  await expect(list).toHaveCount(0)
  await expect(picker).toBeFocused()
  await expect(row.locator('button[aria-pressed=true]')).toHaveAccessibleName('Açaí na Tigela')
  expect(await page.evaluate(() => window.scrollY)).toBe(y)
  for (const name of ['Sorvetes e Sobremesas', 'Açaí na Tigela', 'Destaques']) {
    await row.getByRole('button', { name, exact: true }).click()
    await expect(row.locator('button[aria-pressed=true]')).toHaveCount(1)
    await expect(row.locator('button[aria-pressed=true]')).toHaveAccessibleName(name)
    expect(await page.evaluate(() => window.scrollY)).toBe(y)
    if (name === 'Açaí na Tigela') {
      await expect(page.getByRole('heading', { name: 'Açaí Tropical' })).toBeVisible()
      await expect(
        page.locator('.cm-product-grid').getByRole('heading', { name: 'KitKat com Ovomaltine' }),
      ).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('categorias-acai.png') })
    }
    if (name === 'Sorvetes e Sobremesas')
      await expect(page.getByRole('heading', { name: 'Casquinha tradicional' })).toBeVisible()
  }
  await row.getByRole('button', { name: 'Sorvetes e Sobremesas', exact: true }).click()
  await page.reload()
  await expect(row.locator('button[aria-pressed=true]')).toHaveAccessibleName('Destaques')
  await page.setViewportSize({ width: 1440, height: 900 })
  const rail = page.getByRole('navigation', { name: 'Categorias de produtos' })
  await expect(rail.getByRole('button')).toHaveText([...categoryNames, 'Todo o cardápio'])
  const railIcons = await rail.locator('button > svg:first-child').evaluateAll(icons =>
    icons.map(icon => icon.getAttribute('class')))
  await picker.click()
  await expect(list.locator('.cm-category-list button > svg')).toHaveCount(railIcons.length)
  expect(await list.locator('.cm-category-list button > svg').evaluateAll(icons =>
    icons.map(icon => icon.getAttribute('class')))).toEqual(railIcons)
  await list.screenshot({ path: info.outputPath('categorias-popup-desktop.png') })
})

test('a faixa independente suporta trackpad, mouse e teclado e alcança a última categoria', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto('/')
  const row = page.getByRole('group', { name: 'Selecionar categoria' })
  await expect(row.getByRole('button').first()).toBeVisible()
  await expect(row).toHaveCSS('scrollbar-width', 'none')
  const finalLabel = await row.getByRole('button').last().getAttribute('aria-label')
  const right = page.getByRole('button', { name: 'Rolar categorias para a direita' })
  const left = page.getByRole('button', { name: 'Rolar categorias para a esquerda' })
  await right.click()
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await left.click()
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBe(0)
  await row.hover()
  await page.mouse.wheel(360, 0)
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await row.getByRole('button').first().focus()
  await page.keyboard.press('End')
  await expect(row.getByRole('button').last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(row.locator('[aria-pressed=true]')).toHaveAccessibleName(finalLabel!)
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  await expect(row.locator('[aria-pressed=true]')).toHaveAccessibleName('Destaques')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy()
  await page.locator('.cm-shortcuts').screenshot({ path: info.outputPath('categorias-desktop.png') })
})

test('uma edição do catálogo admite nomes longos, novas categorias e uma curadoria vazia', async ({
  page,
}) => {
  const longName = 'Sobremesas especiais da sorveteria'
  await page.route('**/api/catalog', async (route) => {
    const response = await route.fetch()
    const result = await response.json()
    result.products = result.products.map((product: { featured?: number }) => ({
      ...product,
      featured: 0,
    }))
    result.categories.push({ id: 'outra', name: longName })
    await route.fulfill({ response, json: result })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Nenhum destaque por enquanto' })).toBeVisible()
  const tile = page
    .getByRole('group', { name: 'Selecionar categoria' })
    .getByRole('button', { name: longName })
  await expect(tile).toHaveAttribute('title', longName)
  expect(
    await tile.locator('.cm-shortcut-label').evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(true)
  await tile.click()
  await expect(page.getByRole('heading', { name: longName })).toBeVisible()
  await expect(page.locator('.cm-product-card')).toHaveCount(0)
})

test('o gesto de toque move apenas a faixa de categorias', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  })
  try {
    const page = await context.newPage()
    await page.goto('/')
    const row = page.getByRole('group', { name: 'Selecionar categoria' })
    await expect(row).toBeVisible()
    const rect = (await row.boundingBox())!
    const y = Math.round(rect.y + rect.height / 2)
    const client = await context.newCDPSession(page)
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 335, y }],
    })
    for (const x of [310, 270, 210, 150, 85])
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    expect(await page.evaluate(() => window.scrollX)).toBe(0)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  } finally {
    await context.close()
  }
})
