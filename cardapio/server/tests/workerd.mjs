import { unstable_splitSqlQuery } from 'wrangler'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { resolve, join } from 'node:path'
import { readFile, readdir } from 'node:fs/promises'
import { secret } from '../common.mjs'
import assert from 'node:assert/strict'
import { hashPassword } from '../auth.mjs'
const workerPath = resolve(process.argv[2] || 'server/.wrangler/server-build/api.js')
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    modulesRoot: resolve('.'),
    scriptPath: workerPath,
    compatibilityDate: '2026-11-20',
    compatibilityFlags: ['nodejs_compat'],
    d1Databases: ['DB'],
    r2Buckets: ['IMAGES'],
  }),
)
try {
  const db = await mf.getD1Database('DB')
  const dir = resolve('server/migrations')
  for (const filename of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = await readFile(join(dir, filename), 'utf8')
    for (const statement of unstable_splitSqlQuery(sql)) await db.prepare(statement).run()
  }
  const pw = crypto.randomUUID()
  await db
    .prepare(
      "INSERT INTO users(id,username,hash,role,active,createdAt) VALUES('owner','teste',?,'owner',1,?)",
    )
    .bind(await hashPassword(pw), new Date().toISOString())
    .run()
  let cookie = '', tableToken = ''
  const jar = new Map()
  async function ask(method, path, data) {
    const headers = { cookie, 'content-type': 'application/json', 'X-Table-Token': tableToken },
      r = await mf.dispatchFetch('http://localhost/api/' + path, {
        method,
        headers,
        ...(data ? { body: JSON.stringify(data) } : {}),
      })
    const j = await r.json()
    assert.ok(r.ok, method + ' ' + path + ' -> ' + r.status + ' ' + JSON.stringify(j))
    if (r.headers.has('set-cookie')) {
      const c = r.headers.get('set-cookie').split(';')[0]
      jar.set(c.split('=')[0], c)
      cookie = [...jar.values()].join('; ')
    }
    return j
  }
  assert.equal((await ask('GET', 'catalog')).products.length, 44)
  await ask('POST', 'admin/login', { username: 'teste', password: pw })
  const instance = crypto.randomUUID(), holder = crypto.randomUUID(), credential = secret()
  async function agent(action, data, token = credential) {
    const r = await mf.dispatchFetch('http://localhost/api/operational/' + action, { method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ instance, holder, ...data }) })
    assert.ok(r.ok, 'operational/' + action + ' ' + r.status)
    return r.json()
  }
  const { code } = await ask('POST', 'admin/server/pair', { generation: 0 })
  await agent('pair', { credential }, code)
  const { generation } = await agent('acquire', {})
  const { table } = await ask('POST', 'admin/tables', { number: 5 })
  tableToken = table.token
  const basket = {
    tableToken: table.token,
    idempotencyKey: crypto.randomUUID(),
    lines: [
      {
        productId: 'kitkat-com-ovomaltine',
        variant: '300 ml',
        quantity: 2,
        note: '',
        choices: {},
        expectedUnitCents: 1800,
      },
    ],
  }
  await ask('POST', 'guest-session')
  const saved = await ask('POST', 'orders', basket)
  assert.equal(saved.order.total, 3600)
  assert.equal((await ask('POST', 'orders', basket)).order.id, saved.order.id)
  assert.equal((await ask('GET', 'me/orders')).orders[0].id, saved.order.id)
  await ask('PATCH', 'admin/settings/table-ordering', { enabled: false })
  assert.equal((await ask('GET', 'ordering')).enabled, false)
  assert.equal((await ask('GET', 'me/orders/' + saved.order.id)).order.total, 3600)
  assert.equal(saved.order.status, 'em_preparacao')
  assert.equal((await ask('GET', 'admin/orders/latest')).number, saved.order.number)
  await ask('PATCH', 'admin/orders/' + saved.order.id, { status: 'finalizado' })
  const updated = (await ask('GET', 'me/orders')).orders[0]
  assert.equal(updated.status, 'finalizado')
  assert.equal((await ask('GET', 'me/order-updates')).unread, 1)
  await ask('POST', 'me/order-updates', [{ id: updated.id, version: updated.version }])
  assert.equal((await ask('GET', 'me/order-updates')).unread, 0)
  const jobs = await ask('GET', 'admin/printing')
  assert.equal(jobs.jobs.length, 1)
  const overview = await ask('GET', 'admin/dashboard')
  assert.equal(overview.dashboard.summary.total, 3600)
  const f = new FormData()
  const { encode } = await import('fast-png')
  f.set(
    'file',
    new Blob([encode({ width: 2, height: 2, channels: 4, data: new Uint8Array(16).fill(180) })], {
      type: 'image/png',
    }),
    'foto.png',
  )
  const encoded = new Request('http://localhost/', { method: 'POST', body: f })
  const upload = await mf.dispatchFetch('http://localhost/api/admin/uploads', {
    method: 'POST',
    headers: { cookie, 'content-type': encoded.headers.get('content-type') },
    body: new Uint8Array(await encoded.arrayBuffer()),
  })
  assert.equal(upload.status, 201, await upload.clone().text())
  const { url } = await upload.json()
  assert.equal(
    (await mf.dispatchFetch('http://localhost' + url)).headers.get('content-type'),
    'image/png',
  )
  const original = (await ask('GET', 'catalog')).banners
  assert.equal(original.length, 3)
  await ask('PATCH', 'admin/banners', { banners: [{ ...original[1], image: url, mobileImage: '' }] })
  await ask('PATCH', 'admin/featured', { ids: [original[1].productId] })
  const curated = await ask('GET', 'catalog')
  assert.deepEqual(curated.banners.map((banner) => [banner.id, banner.image]), [[original[1].id, url]])
  assert.deepEqual(curated.products.filter((product) => product.featured > 0).map((product) => product.id), [original[1].productId])
  await db.prepare('UPDATE guest_sessions SET expires=0').run()
  const worker = await mf.getWorker()
  await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now() })
  assert.equal((await db.prepare('SELECT count(*) n FROM guest_sessions').first()).n, 0)
  assert.equal((await ask('GET', 'admin/orders/' + saved.order.id)).order.total, 3600)
  await db.prepare("UPDATE orders SET createdAt='2025-01-01T03:00:00.000Z' WHERE id=?").bind(saved.order.id).run()
  await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now() })
  assert.deepEqual((await ask('GET', 'admin/orders')).orders, [])
  assert.equal((await db.prepare('SELECT labelReserved FROM orders WHERE id=?').bind(saved.order.id).first()).labelReserved, 0)
  await db.prepare("UPDATE sqlite_sequence SET seq=99 WHERE name='orders'").run()
  await ask('PATCH', 'admin/settings/table-ordering', { enabled: true })
  await ask('POST', 'guest-session')
  const wrapped = await ask('POST', 'orders', { ...basket, idempotencyKey: crypto.randomUUID() })
  assert.equal(wrapped.order.number, 1)
  assert.notEqual(wrapped.order.id, saved.order.id)
  assert.equal((await ask('GET', 'admin/orders/latest')).number, 100)
  await db.prepare("UPDATE sqlite_sequence SET seq=198 WHERE name='orders'").run()
  const simultaneous = await Promise.all(Array.from({ length: 2 }, () =>
    ask('POST', 'orders', { ...basket, idempotencyKey: crypto.randomUUID() }),
  ))
  assert.deepEqual(simultaneous.map(({ order }) => order.number).sort((a, b) => a - b), [2, 3])
  const [timed, cancelled] = simultaneous.map(({ order }) => order)
  assert.deepEqual((await ask('GET', 'admin/settings')).settings.orderAutoFinalize, { enabled: false, minutes: 15 })
  await ask('PATCH', 'admin/orders/' + cancelled.id, { status: 'cancelado' })
  await db.prepare('UPDATE orders SET createdAt=? WHERE id IN (?,?)')
    .bind(new Date(Date.now() - 120000).toISOString(), timed.id, cancelled.id).run()
  const tick = () => agent('work', { generation })
  await tick()
  assert.equal((await ask('GET', 'admin/orders/' + timed.id)).order.status, 'em_preparacao')
  await ask('PATCH', 'admin/settings', { orderAutoFinalize: { enabled: true, minutes: 1 } })
  await tick()
  await tick()
  const { order: automatic } = await ask('GET', 'admin/orders/' + timed.id)
  assert.equal(automatic.status, 'finalizado')
  assert.equal(automatic.history.filter(event => event.status === 'finalizado').length, 1)
  assert.equal(automatic.history.find(event => event.status === 'finalizado').actor, 'Sistema')
  assert.equal((await ask('GET', 'admin/orders/' + wrapped.order.id)).order.status, 'em_preparacao')
  assert.equal((await ask('GET', 'admin/orders/' + cancelled.id)).order.status, 'cancelado')
  assert.equal((await ask('GET', 'me/order-updates')).notification.status, 'finalizado')
  await ask('PATCH', 'admin/orders/' + wrapped.order.id, { status: 'finalizado' })
  console.log(
    'workerd / D1 / R2 local: catálogo, sessão, QR, contador, fila, visão geral, retenção e upload confirmados.',
  )
} finally {
  await mf.dispose()
}
