import { test, expect } from '@playwright/test'
import { execFile, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

const exec = promisify(execFile)
const cli = 'operational-server/start.mjs'
test.use({ trace: 'off' })
test('QR, queda real, concorrência, transferência e recuperação da fila Epson', async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(120000)
  const dir = await mkdtemp(join(tmpdir(), 'creme-device-'))
  const children: ReturnType<typeof spawn>[] = []
  const environment = (name: string) => ({
    ...process.env,
    CREME_AUTHORITY_URL: baseURL,
    CREME_IDENTITY_FILE: join(dir, name + '.json'),
    CREME_PAIR_CODE: '',
  })
  function launch(env: ReturnType<typeof environment>) {
    const child = spawn(process.execPath, [cli], {
      env,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    })
    children.push(child)
    let log = ''
    child.stdout.on('data', (part: Buffer) => {
      log += part.toString()
    })
    return { child, reported: (state: string) => log.includes(JSON.stringify(state)) }
  }
  async function kill(child: ReturnType<typeof spawn>) {
    if (child.exitCode !== null || child.signalCode !== null) return
    const stopped = once(child, 'exit')
    child.kill('SIGKILL')
    await stopped
  }
  const authority = async () => (await request.get('/api/admin/server')).json()
  async function authorize(action: string) {
    const { generation } = await authority()
    const response = await request.post('/api/admin/server/' + action, {
      data: { generation, confirm: true },
    })
    expect(response.ok()).toBe(true)
    return (await response.json()).code as string
  }
  const active = async () => (await (await request.get('/api/ordering')).json()).active
  const consulta = page.getByText('Cardápio disponível para consulta')
  const cart = page.locator('#cart-trigger')

  try {
    await page.goto('/')
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
    await expect(consulta).toBeVisible()
    expect((await request.post('/api/orders', { data: {} })).status()).toBe(503)
    const login = await request.post('/api/admin/login', {
      data: { username: process.env.CREME_QA_USERNAME, password: process.env.CREME_QA_PASSWORD },
    })
    expect(login.ok()).toBe(true)

    const local = environment('local')
    await exec(process.execPath, [cli, '--pair'], {
      env: { ...local, CREME_PAIR_CODE: await authorize('pair') },
      windowsHide: true,
    })
    const original = launch(local)
    await expect.poll(() => original.reported('ACTIVE')).toBe(true)
    const before = await authority()
    const duplicate = launch(local)
    await expect.poll(() => duplicate.reported('DEGRADED')).toBe(true)
    expect((await authority()).generation).toBe(before.generation)
    await kill(duplicate.child)

    const { table } = await (await request.post('/api/admin/tables', { data: { number: 12 } })).json()
    const qr = '/mesa/' + table.token
    const qrTable = async () => (await (await request.get('/api/tables/' + table.token)).json()).table
    const expectedTable = await qrTable()
    const catalog = await (await request.get('/api/catalog')).json()
    expect((await request.post('/api/guest-session')).ok()).toBe(true)
    const basket = {
      tableToken: table.token,
      idempotencyKey: randomUUID(),
      lines: [
        { productId: 'kitkat-com-ovomaltine', variant: '300 ml', quantity: 2, expectedUnitCents: 1800 },
      ],
    }
    const accepted = await request.post('/api/orders', { data: basket })
    expect(accepted.status()).toBe(201)
    const { order } = await accepted.json()
    expect(order.total).toBe(3600)
    const printer = await request.post('/api/admin/agents', { data: { name: 'Simulador' } })
    const { secret } = await printer.json()

    await page.goto(qr)
    await expect(cart).toBeVisible()
    await kill(original.child)
    await expect.poll(active, { timeout: 20000 }).toBe(false)
    await expect(consulta).toBeVisible({ timeout: 12000 })
    await expect(cart).toHaveCount(0)
    await expect(page.locator('.cm-product-card').first()).toBeVisible()
    expect(await qrTable()).toEqual(expectedTable)
    expect(await (await request.get('/api/catalog')).json()).toEqual(catalog)
    const rejected = await request.post('/api/orders', {
      data: { ...basket, idempotencyKey: randomUUID() },
    })
    expect(rejected.status()).toBe(503)

    const queue = async () => (await (await request.get('/api/admin/printing')).json()).jobs
    const [job] = await queue()
    expect(job).toMatchObject({ orderId: order.id, status: 'pending' })
    const config = join(dir, 'agent.json')
    await writeFile(config, JSON.stringify({ backend: baseURL, stateDirectory: 'impressao' }))
    const print = () =>
      exec(process.execPath, ['print-agent/agent.ts', '--once', '--config', config], {
        env: { ...process.env, CREME_AGENT_TOKEN: secret },
        windowsHide: true,
      })
    await print()
    const receipt = join(dir, 'impressao', 'simulacoes', job.id + '.txt')
    expect(await readFile(receipt, 'utf8')).toContain('SIMULAÇÃO')
    expect(await queue()).toMatchObject([{ id: job.id, status: 'simulated' }])

    const restarted = launch(local)
    await expect.poll(() => restarted.reported('ACTIVE')).toBe(true)
    expect((await authority()).generation).toBeGreaterThan(before.generation)
    await expect(cart).toBeVisible({ timeout: 15000 })
    const code = await authorize('transfer')
    await page.reload()
    await expect(consulta).toBeVisible()
    await expect(cart).toHaveCount(0)
    await expect.poll(() => restarted.reported('REVOKED'), { timeout: 15000 }).toBe(true)

    // Reproduce a committed pairing whose response never reached the destination process.
    const remote = environment('remoto')
    const identity = {
      origin: baseURL,
      instance: randomUUID(),
      credential: randomBytes(32).toString('hex'),
    }
    await writeFile(remote.CREME_IDENTITY_FILE + '.pairing', JSON.stringify(identity), { mode: 0o600 })
    const paired = await request.post('/api/operational/pair', {
      headers: { authorization: 'Bearer ' + code },
      data: identity,
    })
    expect(paired.status()).toBe(201)
    await exec(process.execPath, [cli, '--pair'], { env: remote, windowsHide: true })
    const replacement = launch(remote)
    await expect.poll(() => replacement.reported('ACTIVE')).toBe(true)
    await expect(cart).toBeVisible({ timeout: 15000 })
    expect(await qrTable()).toEqual(expectedTable)
    const replay = await request.post('/api/orders', { data: basket })
    expect((await replay.json()).order.id).toBe(order.id)
    expect(await queue()).toMatchObject([{ id: job.id, status: 'simulated' }])
    const duplicatePrint = await print()
    expect(duplicatePrint.stdout).not.toContain('Trabalho ' + job.id)

    await page.route('**/api/**', (route) => route.abort())
    await page.reload()
    await expect(consulta).toBeVisible()
    await expect(cart).toHaveCount(0)
    const photo = page.locator('img[src^="/catalog/"]').first()
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    await page.unroute('**/api/**')
    await expect(cart).toBeVisible({ timeout: 15000 })
  } finally {
    for (const child of children) await kill(child)
    await rm(dir, { recursive: true, force: true })
  }
})
