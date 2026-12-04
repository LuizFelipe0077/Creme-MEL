import { test, expect } from '@playwright/test'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

test.use({ trace: 'off' })
test('raiz e QR em consulta, servidor local, transferência e falha da API', async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(90000)
  const dir = await mkdtemp(join(tmpdir(), 'creme-device-'))
  const children: ReturnType<typeof spawn>[] = []
  const cli = 'operational-server/start.mjs'
  async function start(name: string, code: string) {
    const env = {
      ...process.env,
      CREME_AUTHORITY_URL: baseURL,
      CREME_IDENTITY_FILE: join(dir, name + '.json'),
    }
    await promisify(execFile)(process.execPath, [cli, '--pair'], {
      env: { ...env, CREME_PAIR_CODE: code },
      windowsHide: true,
    })
    children.push(spawn(process.execPath, [cli], { env, stdio: 'ignore', windowsHide: true }))
    await expect.poll(async () => (await (await request.get('/api/ordering')).json()).active).toBe(true)
    await promisify(execFile)(process.execPath, [cli, '--health'], { env, windowsHide: true })
  }
  async function authorize(action: string) {
    const { generation } = await (await request.get('/api/admin/server')).json()
    const r = await request.post('/api/admin/server/' + action, { data: { generation, confirm: true } })
    expect(r.ok()).toBe(true)
    return (await r.json()).code
  }
  try {
    await page.goto('/')
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
    await expect(page.getByText('Cardápio disponível para consulta')).toBeVisible()
    expect((await request.post('/api/orders', { data: {} })).status()).toBe(503)
    const login = await request.post('/api/admin/login', {
      data: { username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD },
    })
    expect(login.ok()).toBe(true)
    await start('local', await authorize('pair'))
    const { table } = await (await request.post('/api/admin/tables', { data: { number: 12 } })).json()
    await page.goto('/mesa/' + table.token)
    await expect(page.locator('#cart-trigger')).toBeVisible()
    const code = await authorize('transfer')
    await page.reload()
    await expect(page.getByText('Cardápio disponível para consulta')).toBeVisible()
    await expect(page.locator('#cart-trigger')).toHaveCount(0)
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
    await start('remoto', code)
    await expect(page.locator('#cart-trigger')).toBeVisible({ timeout: 15000 })
    await page.route('**/api/**', (route) => route.abort())
    await page.reload()
    await expect(page.getByText('Cardápio disponível para consulta')).toBeVisible()
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
    await expect(page.locator('#cart-trigger')).toHaveCount(0)
    const photo = page.locator('img[src^="/catalog/"]').first()
    await expect(photo).toBeAttached()
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
  } finally {
    for (const child of children)
      if (child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, 'exit')
        child.kill()
        await stopped
      }
    await rm(dir, { recursive: true, force: true })
  }
})
