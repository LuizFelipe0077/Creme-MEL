import { expect, test, type Locator } from '@playwright/test'

const campaigns = ['KitKat com Ovomaltine', 'Ouro Branco com Ovomaltine', 'Cappuccino gelado']
const widths = [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440, 1920]

test('a quebra manual da descrição aparece na prévia e continua visível após salvar', async ({ page }) => {
  const login = await page.request.post('/api/admin/login', {
    data: { username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD },
  })
  expect(login.ok()).toBe(true)
  const before = await (await page.request.get('/api/admin/banners')).json()
  const description = 'Cremoso\ne crocante.'
  const desktopDescription = 'Sorvetes\ne sobremesas.'

  async function expectSeparateLines(element: Locator, text: string) {
    await expect(element).toBeVisible()
    await expect(element).toHaveJSProperty('textContent', text)
    await expect.poll(() => element.evaluate((p) => {
      const node = p.firstChild!
      const secondLine = node.textContent!.indexOf('\n') + 1
      const range = p.ownerDocument.createRange()
      range.setStart(node, 0)
      range.setEnd(node, 1)
      const firstTop = range.getBoundingClientRect().top
      range.setStart(node, secondLine)
      range.setEnd(node, secondLine + 1)
      return range.getBoundingClientRect().top > firstTop
    })).toBe(true)
  }

  await page.goto('/admin/banners')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Editar ' + campaigns[0]).click()
  await button('Continuar para edição').click()
  await page.getByLabel('Descrição', { exact: true }).fill(description)
  await page.getByText('Textos específicos para desktop e tablet').click()
  await page.getByLabel('Descrição no desktop', { exact: true }).fill(desktopDescription)
  await button('Prévia').click()
  const preview = page.frameLocator('iframe').locator('.cm-banner-copy p')
  await expectSeparateLines(preview, desktopDescription)
  await button('Tablet').click()
  await expectSeparateLines(preview, desktopDescription)
  await button('Smartphone').click()
  await expectSeparateLines(preview, description)

  await button('Salvar banner').click()
  await button('Confirmar').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const current = await page.request.get('/api/admin/banners')
  try {
    const { banners } = await current.json()
    expect(banners[0]).toMatchObject({ description, desktopDescription })
    await page.goto('/')
    const publicCopy = page.locator('.cm-banner-slide[aria-hidden=false] .cm-banner-copy p')
    await expectSeparateLines(publicCopy, desktopDescription)
    await page.setViewportSize({ width: 390, height: 850 })
    await expectSeparateLines(publicCopy, description)
  } finally {
    const restored = await page.request.patch('/api/admin/banners', {
      data: before,
      headers: { 'If-Match': current.headers().etag },
    })
    expect(restored.ok()).toBe(true)
  }
})

test('uma campanha ativa direciona ao catálogo na raiz', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.clock.install()
  await page.route('**/api/catalog', async (route) => {
    const response = await route.fetch()
    const catalog = await response.json()
    await route.fulfill({ response, json: { ...catalog, banners: [catalog.banners[1]] } })
  })
  await page.route('**/api/ordering', (route) =>
    route.fulfill({ json: { enabled: false, notice: null } }),
  )
  await page.goto('/')
  const frame = page.getByRole('region', { name: 'Campanhas do cardápio' })
  await expect(frame.getByRole('heading', { name: campaigns[1] })).toBeVisible()
  await expect(frame.locator('.cm-banner-controls')).toHaveCount(0)
  await page.clock.runFor(8000)
  await frame.getByRole('button', { name: 'Explorar cardápio' }).click()
  await expect(page.locator('#cardapio')).toBeInViewport()
  await expect(page.getByRole('dialog')).toHaveCount(0)

})
test('três banners com imagens, altura estável e CTA visível em onze larguras', async ({
  page,
}, info) => {
  test.setTimeout(80000)
  await page.goto('/?modo=apresentacao')
  const frame = page.getByRole('region', { name: 'Campanhas do cardápio' })
  const slide = frame.locator('.cm-banner-slide[aria-hidden=false]')
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    const device = width <= 740 ? 'mobile' : width <= 1024 ? 'tablet' : 'desktop'
    await expect(slide.locator('.cm-banner-' + device)).toBeVisible()
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    const size = await frame.boundingBox()
    expect(size).not.toBeNull()
    let anchor: { x: number; y: number } | undefined
    for (const [index, campaign] of campaigns.entries()) {
      await frame.getByRole('button', { name: 'Exibir ' + campaign, exact: true }).click()
      await expect(
        frame.getByRole('button', { name: 'Exibir ' + campaign, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true')
      await expect(slide.locator('img')).toBeVisible()
      await expect
        .poll(() => slide.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBeGreaterThan(0)
      const cta = await slide.getByRole('button').boundingBox()
      expect(cta).not.toBeNull()
      expect(cta!.x).toBeGreaterThanOrEqual(size!.x)
      expect(cta!.x + cta!.width).toBeLessThanOrEqual(size!.x + size!.width + 1)
      expect(cta!.y + cta!.height).toBeLessThan(size!.y + size!.height - 22)
      if (device === 'mobile') {
        const dots = (await frame.locator('.cm-banner-dots').boundingBox())!
        expect(dots.y - (cta!.y + cta!.height)).toBeGreaterThanOrEqual(1)
      }
      anchor ??= cta!
      expect(cta!.x).toBeCloseTo(anchor.x)
      expect(cta!.y).toBeCloseTo(anchor.y)
      const copyFits = await slide.locator('.cm-banner-text').evaluate((copy) => {
        const description = copy.querySelector('p')!.getBoundingClientRect()
        return description.bottom <= copy.getBoundingClientRect().bottom + 1
      })
      expect(copyFits, campaign + ' em ' + width + ' px').toBeTruthy()
      expect((await frame.boundingBox())!.height).toBeCloseTo(size!.height)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
      if ([390, 768, 1440].includes(width))
        await frame.screenshot({ path: info.outputPath('banner-' + (index + 1) + '-' + width + '.png') })
    }
  }
  await page.setViewportSize({ width: 390, height: 850 })
  await frame.getByRole('button', { name: 'Exibir Ouro Branco com Ovomaltine' }).click()
  await slide.getByRole('button', { name: 'Explorar cardápio' }).click()
  await expect(page.locator('#cardapio')).toBeInViewport()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('autoplay em loop, pausa, gesto e movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.clock.install()
  await page.goto('/?modo=apresentacao')
  const frame = page.getByRole('region', { name: 'Campanhas do cardápio' })
  const indicator = (index: number) =>
    frame.getByRole('button', { name: 'Exibir ' + campaigns[index], exact: true })
  await expect(indicator(0)).toHaveAttribute('aria-pressed', 'true')
  for (const index of [1, 2, 0]) {
    await page.clock.runFor(7200)
    await expect(indicator(index)).toHaveAttribute('aria-pressed', 'true')
  }
  await frame.hover()
  await page.clock.runFor(7600)
  await expect(indicator(0)).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.move(1, 1)
  await page.clock.runFor(6500)
  await indicator(1).click()
  await page.mouse.move(1, 1)
  await page.clock.runFor(800)
  await expect(indicator(1)).toHaveAttribute('aria-pressed', 'true')
  await page.clock.runFor(6500)
  await expect(indicator(2)).toHaveAttribute('aria-pressed', 'true')
  await indicator(0).click()
  await expect(frame.getByRole('button', { name: /Pausar rotação|Retomar rotação/ })).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 850 })
  const box = (await frame.boundingBox())!
  const client = await page.context().newCDPSession(page)
  async function swipe(start: number, finish: number) {
    const point = (x: number) => ({ x, y: Math.round(box.y + box.height / 2) })
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(start)] })
    for (let n = 1; n <= 5; n++)
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [point(start + ((finish - start) * n) / 5)],
      })
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await swipe(310, 76)
  await expect(indicator(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swipe(76, 310)
  await expect(indicator(0)).toHaveAttribute('aria-pressed', 'true')
  await page.clock.runFor(7500)
  await expect(indicator(0)).toHaveAttribute('aria-pressed', 'true')
})

test('os painéis adjacentes cobrem o banner durante a transição', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/?modo=apresentacao')
  const frame = page.getByRole('region', { name: 'Campanhas do cardápio' })
  await frame.getByRole('button', { name: 'Próximo banner' }).click()
  const sample = await frame.locator('.cm-banner-window').evaluate((window) => {
    const slides = [...window.querySelectorAll<HTMLElement>('.cm-banner-slide')]
    const animations = slides.flatMap((slide) => slide.getAnimations())
    for (const animation of animations) {
      animation.pause()
      animation.currentTime = 180
    }
    const bounds = window.getBoundingClientRect()
    const [first, second] = slides
      .map((slide) => slide.getBoundingClientRect())
      .sort((a, b) => a.left - b.left)
    return {
      animated: animations.length,
      gap: second ? Math.abs(second.left - first.right) : Infinity,
      covered: second && first.left <= bounds.left && second.right >= bounds.right,
    }
  })
  expect(sample.animated).toBe(2)
  expect(sample.gap).toBeLessThan(1)
  expect(sample.covered).toBeTruthy()
})
