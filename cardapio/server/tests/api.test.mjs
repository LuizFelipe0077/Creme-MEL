import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PassThrough } from 'node:stream'
import { setImmediate } from 'node:timers/promises'
import { encode } from 'fast-png'
import { activeFixture } from './active-fixture.mjs'
import { localEnv } from '../local-db.mjs'
import { handle } from '../api.mjs'
import { saveUser } from '../auth.mjs'
import { run, one } from '../common.mjs'
import { ownerCredentials } from '../owner-prompt.mjs'

test('primeiro acesso mantém o usuário e permite corrigir a senha sem exibi-la', async () => {
  const input = new PassThrough()
  input.isTTY = true
  const screen = new PassThrough()
  let log = ''
  screen.setEncoding('utf8').on('data', (text) => { log += text })
  const credentials = ownerCredentials(undefined, input, screen)
  const chosen = crypto.randomUUID()
  for (const entry of ['?', 'luiz', 'curta', chosen, 'confirmacao-diferente', chosen, chosen]) {
    input.write(entry + '\r')
    await setImmediate()
  }
  assert.deepEqual(await credentials, { username: 'luiz', password: chosen })
  assert.match(log, /Use de 3 a 64/)
  assert.match(log, /A senha precisa ter de 12 a 128/)
  assert.match(log, /As duas senhas precisam ser iguais/)
  assert.match(log, /\*{5}/)
  assert.ok(!['curta', chosen, 'confirmacao-diferente'].some((text) => log.includes(text)))
  input.destroy()
  screen.destroy()
})

test('banco real, contratos públicos, permissões, idempotência e impressão', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-api-test-'))
  let env = localEnv(dir)
  await activeFixture(env.DB)
  t.after(async () => {
    env.close()
    await rm(dir, { recursive: true, force: true })
  })
  const pw = crypto.randomUUID()
  await saveUser(env.DB, 'Teste', null, { username: 'dono-teste', password: pw, role: 'owner' })
  let cookie = '',
    operator = '',
    agent = '',
    order,
    table,
    key,
    product,
    track,
    job,
    otherJob
  async function call(method, path, data, options = {}) {
    const headers = { origin: 'http://localhost', ...options.headers }
    if (table && headers['x-table-token'] === undefined) headers['x-table-token'] = table.token
    if (options.auth !== false) headers.cookie = options.auth ?? cookie
    let payload
    if (data instanceof FormData) payload = data
    else if (data !== undefined) {
      payload = JSON.stringify(data)
      headers['content-type'] = 'application/json'
    }
    if (options.agent) headers.authorization = 'Bearer ' + options.agent
    const response = await handle(
      new Request('http://localhost/api/' + path, { method, headers, body: payload }),
      env,
    )
    const mime = response.headers.get('content-type') || ''
    const result = mime.includes('json') ? await response.json() : await response.arrayBuffer()
    return { status: response.status, data: result, headers: response.headers }
  }
  const post = (p, d, o) => call('POST', p, d, o),
    get = (p, o) => call('GET', p, undefined, o),
    patch = (p, d, o) => call('PATCH', p, d, o)
  await t.test('sessão HttpOnly, operador, bloqueio cross-site e papel do proprietário', async () => {
    assert.equal((await get('admin/products')).status, 401)
    const login = await post('admin/login', { username: 'dono-teste', password: pw })
    assert.equal(login.status, 200)
    assert.match(login.headers.get('set-cookie'), /HttpOnly/)
    cookie = login.headers.get('set-cookie').split(';')[0] + '; ' + (await post('guest-session')).headers.get('set-cookie').split(';')[0]
    assert.equal((await get('admin/me')).data.user.role, 'owner')
    assert.equal(
      (await post('admin/users', { username: 'operador', password: pw, role: 'operator' })).status,
      201,
    )
    const result = await post('admin/login', { username: 'operador', password: pw })
    operator = result.headers.get('set-cookie').split(';')[0]
    assert.equal((await get('admin/products', { auth: operator })).status, 403)
    assert.equal((await get('admin/orders', { auth: operator })).status, 200)
    assert.equal(
      (await post('admin/tables', { number: 2 }, { headers: { origin: 'https://outro.example' } }))
        .status,
      403,
    )
    const secure = await handle(
      new Request('https://loja.example/api/admin/login', {
        method: 'POST',
        headers: { origin: 'https://loja.example', 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'dono-teste', password: pw }),
      }),
      env,
    )
    assert.equal(secure.status, 200)
    assert.match(secure.headers.get('set-cookie'), /; Secure/)
  })
  await t.test('seed, upload real, criação, preço e disponibilidade', async () => {
    const menu = await get('catalog')
    assert.equal(menu.data.products.length, 44)
    assert.equal(menu.data.categories.length, 11)
    let usage
    env.onUsage = (v) => {
      usage = v
    }
    const cached = await get('catalog', { headers: { 'if-none-match': menu.headers.get('etag') } })
    assert.equal(cached.status, 304)
    assert.equal(usage.queries, 1)
    const raw = encode({ width: 2, height: 2, channels: 4, data: new Uint8Array(16).fill(220) })
    const form = new FormData()
    form.set('file', new Blob([raw], { type: 'image/png' }), 'foto.png')
    const image = await post('admin/uploads', form)
    assert.equal(image.status, 201, JSON.stringify(image.data))
    assert.equal(image.data.width, 2)
    assert.equal((await get(image.data.url.slice(5))).headers.get('content-type'), 'image/png')
    const bad = new FormData()
    bad.set('file', new Blob(['<html>texto</html>'], { type: 'image/png' }), 'bar.png')
    assert.equal((await post('admin/uploads', bad)).status, 415)
    const created = await post('admin/products', {
      name: 'Produto da homologação',
      category: 'copos',
      variants: [{ label: '200 ml', cents: 1275 }],
      groups: [
        { id: 'extras', label: 'Extras', min: 0, max: 1, options: [{ name: 'Teste', cents: 100 }] },
      ],
      imageUrl: image.data.url,
    })
    assert.equal(created.status, 201)
    product = created.data.product
    assert.ok(
      (await get('catalog')).data.products.some(
        (p) => p.id === product.id && p.imageUrl === image.data.url,
      ),
    )
    assert.equal(
      (await patch('admin/products/' + product.id, { variants: [{ label: '200 ml', cents: -10 }] }))
        .status,
      422,
    )
  })
  await t.test('mesa, lote sem sobreposição, token válido e código revogável', async () => {
    const r = await post('admin/tables/batch', { start: 4, count: 2 })
    assert.equal(r.status, 201)
    table = r.data.tables[1]
    assert.equal((await post('admin/tables/batch', { start: 3, count: 3 })).status, 409)
    assert.equal((await get('admin/tables')).data.tables.length, 2)
    assert.equal((await get('tables/' + table.token)).data.table.name, 'Mesa 05')
    assert.equal((await get('tables/invalida')).status, 404)
    const rotated = await post('admin/tables/' + table.id + '/rotate', {})
    assert.equal((await get('tables/' + table.token)).status, 404)
    table = rotated.data.table
  })
  function basket(expected = 1375) {
    return {
      idempotencyKey: key,
      tableToken: table.token,
      note: 'Teste técnico',
      lines: [
        {
          productId: product.id,
          variant: '200 ml',
          quantity: 2,
          choices: { extras: ['Teste'] },
          expectedUnitCents: expected,
          note: 'porção',
        },
      ],
    }
  }
  await t.test('concorrência, preço calculado, snapshots, indisponibilidade e reenvio', async () => {
    key = crypto.randomUUID()
    assert.equal((await post('orders', basket(1))).data.code, 'PRICE_CHANGED')
    const responses = await Promise.all([post('orders', basket()), post('orders', basket())])
    for (const r of responses) assert.equal(r.status, 201, JSON.stringify(r.data))
    assert.equal(responses[0].data.order.id, responses[1].data.order.id)
    order = responses[0].data.order
    track = responses[0].data.trackingToken
    assert.equal(order.total, 2750)
    const { orders } = (await get('admin/orders')).data
    assert.equal(orders.length, 1)
    const [item] = orders[0].items
    const category = await one(env.DB, 'SELECT name FROM categories WHERE id=?', item.category)
    assert.equal(item.categoryName, category.name)
    try {
      await run(env.DB, "UPDATE order_items SET categoryName='' WHERE id=?", item.id)
      assert.equal((await get('admin/orders')).data.orders[0].items[0].categoryName, category.name)
      assert.equal((await one(env.DB, 'SELECT categoryName FROM order_items WHERE id=?', item.id)).categoryName, '')
      await run(env.DB, "UPDATE order_items SET category='categoria-removida' WHERE id=?", item.id)
      assert.equal((await get('admin/orders')).data.orders[0].items[0].categoryName, '')
    } finally {
      await run(env.DB, 'UPDATE order_items SET category=?,categoryName=? WHERE id=?', item.category, item.categoryName, item.id)
    }
    assert.equal((await get('admin/printing')).data.jobs.length, 1)
    assert.equal(
      (await post('orders', { ...basket(), note: 'diferente' })).data.code,
      'IDEMPOTENCY_CONFLICT',
    )
    assert.equal((await get('track/' + track)).data.order.table.name, 'Mesa 05')
    await patch('admin/products/' + product.id, { variants: [{ label: '200 ml', cents: 2000 }] })
    assert.equal((await get('admin/orders/' + order.id)).data.order.total, 2750)
    await patch('admin/settings', { receiving: 'paused' })
    assert.equal(
      (await post('orders', { ...basket(), idempotencyKey: crypto.randomUUID() })).data.code,
      'PAUSED',
    )
    await patch('admin/settings', { receiving: 'open' })
    await patch('admin/tables/' + table.id, { status: 'inactive' })
    assert.equal((await post('orders', basket())).status, 404)
    await patch('admin/tables/' + table.id, { status: 'active' })
  })
  await t.test('reserva atômica, falha, reimpressão, lease e estados incertos', async () => {
    const token = await post('admin/agents', { name: 'Simulador' })
    agent = token.data.secret
    const opt = { auth: false, agent }
    assert.equal((await post('agent/heartbeat', { state: 'online' }, opt)).status, 200)
    const results = await Promise.all([post('agent/claim', {}, opt), post('agent/claim', {}, opt)])
    const claimed = results.map((r) => r.data.job).filter(Boolean)
    assert.equal(claimed.length, 1)
    job = claimed[0]
    assert.equal(job.order.total, 2750)
    assert.equal(job.printer.mode, 'simulator')
    assert.equal(
      (await post('agent/jobs/' + job.id + '/start', { leaseToken: crypto.randomUUID() }, opt)).status,
      422,
    )
    assert.equal(
      (await post('agent/jobs/' + job.id + '/start', { leaseToken: job.leaseToken }, opt)).status,
      200,
    )
    await run(env.DB, 'UPDATE print_jobs SET leaseUntil=0 WHERE id=?', job.id)
    assert.equal((await post('agent/claim', {}, opt)).data.job, null)
    assert.equal((await get('admin/printing')).data.jobs[0].status, 'uncertain')
    assert.equal(
      (await post('admin/orders/' + order.id + '/reprint', { reason: 'Via conferida pela produção' }))
        .status,
      201,
    )
    otherJob = (await post('agent/claim', {}, opt)).data.job
    assert.equal(otherJob.reprint, true)
    await post('agent/jobs/' + otherJob.id + '/start', { leaseToken: otherJob.leaseToken }, opt)
    assert.equal(
      (
        await post(
          'agent/jobs/' + otherJob.id + '/result',
          { leaseToken: otherJob.leaseToken, status: 'simulated' },
          opt,
        )
      ).status,
      200,
    )
    assert.equal(
      (
        await post(
          'agent/jobs/' + otherJob.id + '/result',
          { leaseToken: otherJob.leaseToken, status: 'simulated' },
          opt,
        )
      ).status,
      200,
    )
    assert.equal((await get('admin/orders/' + order.id)).data.order.printStatus, 'simulated')
  })
  await t.test('visão geral diária e cancelamentos', async () => {
    assert.equal(order.status, 'em_preparacao')
    const pending = (await get('admin/dashboard')).data.dashboard
    assert.equal(pending.summary.total, 2750)
    assert.equal(pending.summary.completedTotal, 0)
    assert.equal(pending.summary.cancelledTotal, 0)
    assert.equal((await patch('admin/orders/' + order.id, { status: 'pronto' })).status, 422)
    const finish = () => patch('admin/orders/' + order.id, { status: 'finalizado' }, { auth: operator })
    const results = await Promise.all([finish(), finish()])
    for (const result of results) {
      assert.equal(result.data.order.status, 'finalizado')
      assert.equal(result.data.order.history.filter(h => h.status === 'finalizado').length, 1)
    }
    assert.equal((await patch('admin/orders/' + order.id, { status: 'cancelado', reason: 'Teste' })).status, 409)
    const data = (await get('admin/dashboard')).data.dashboard
    assert.equal(data.summary.total, 2750)
    assert.equal(data.summary.completedTotal, 2750)
    assert.equal(data.products[0].units, 2)
    const r = await post('orders', { ...basket(2100), idempotencyKey: crypto.randomUUID() })
    assert.equal(r.status, 201)
    await patch('admin/orders/' + r.data.order.id, { status: 'cancelado', reason: 'Teste' })
    const day = (await get('admin/dashboard')).data.dashboard
    assert.equal(day.summary.orders, 2)
    assert.equal(day.summary.cancelled, 1)
    assert.equal(day.summary.total, 2750)
    assert.equal(day.summary.completedTotal, 2750)
    assert.equal(day.summary.cancelledTotal, 4200)
    const perTable = (await get('admin/tables/' + table.id)).data.summary
    assert.deepEqual(perTable, { orders: 1, total: 2750, open: 0 })
    assert.equal((await get('admin/reports/export')).status, 404)
    assert.equal((await call('DELETE', 'admin/products/' + product.id)).data.archived, true)
    assert.ok(!(await get('catalog')).data.products.some((p) => p.id === product.id))
    assert.equal((await get('track/' + track)).data.order.total, 2750)
    assert.equal(
      (await post('orders', { ...basket(2100), idempotencyKey: crypto.randomUUID() })).data.code,
      'UNAVAILABLE',
    )
  })
  await t.test(
    'pedido máximo mantém transação abaixo do teto gratuito e escopo de privacidade',
    async () => {
      const id = 'kitkat-com-ovomaltine',
        lines = Array.from({ length: 25 }, (_, i) => ({
          productId: id,
          variant: '300 ml',
          quantity: 1,
          choices: {},
          note: 'Observação ' + i,
          expectedUnitCents: 1800,
        }))
      let queries
      env.onUsage = (x) => {
        queries = x.queries
      }
      const response = await post('orders', {
        tableToken: table.token,
        idempotencyKey: crypto.randomUUID(),
        lines,
      })
      assert.equal(response.status, 201)
      assert.ok(queries <= 48)
      assert.equal(response.data.order.total, 45000)
      assert.equal(response.data.order.history, undefined)
      assert.equal(response.data.order.printStatus, undefined)
      assert.equal(response.data.order.requestKey, undefined)
      assert.equal(response.data.order.table.token, undefined)
    },
  )
  await t.test('persistência após reabertura e aplicações de migração idempotentes', async () => {
    env.close()
    env = localEnv(dir)
    assert.equal((await get('catalog')).data.products.length, 44)
    assert.equal((await get('admin/orders')).data.orders.length, 3)
    assert.ok((await get('admin/audit')).data.logs.some((l) => l.action === 'product.archive'))

  })
})
