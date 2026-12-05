import { unstable_readConfig, unstable_splitSqlQuery } from 'wrangler'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { resolve, join } from 'node:path'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { secret } from '../common.mjs'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { generateAccessKey, hashPassword } from '../auth.mjs'
const config = unstable_readConfig({ config: 'server/wrangler.jsonc' })
const cloud = process.argv.includes('--cloud')
const persistence = await mkdtemp(join(tmpdir(), 'creme-worker-'))
const url = 'https://worker.example'
const publicOrigin = 'https://cardapio.example'
const options = convertV4MiniflareOptions({
  modules: true,
  modulesRoot: resolve('.'),
  scriptPath: resolve(
    process.argv.slice(2).find((arg) => !arg.startsWith('--')) || 'server/.wrangler/server-build/api.js',
  ),
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  d1Databases: ['DB'],
  r2Buckets: ['IMAGES'],
  resourcePersistencePath: persistence,
  bindings: { PUBLIC_WEB_ORIGIN: publicOrigin, MEDIA_CLEANUP: '1', ...(cloud && { OPERATION_MODE: 'cloud' }) },
  assets: {
    directory: resolve('server', config.assets.directory),
    binding: config.assets.binding,
    routerConfig: { has_user_worker: true },
    assetConfig: { not_found_handling: config.assets.not_found_handling },
    run_worker_first: config.assets.run_worker_first,
  },
})
let mf = new Miniflare(options)
try {
  const db = await mf.getD1Database('DB')
  const dir = resolve('server/migrations')
  for (const filename of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = await readFile(join(dir, filename), 'utf8')
    for (const statement of unstable_splitSqlQuery(sql)) await db.prepare(statement).run()
  }
  const password = crypto.randomUUID()
  const auth = cloud ? await generateAccessKey() : { password, hash: await hashPassword(password) }
  const pw = auth.password
  await db
    .prepare(
      "INSERT INTO users(id,username,hash,role,active,createdAt) VALUES('owner','teste',?,'owner',1,?)",
    )
    .bind(auth.hash, new Date().toISOString())
    .run()
  let cookie = '',
    tableToken = ''
  const jar = new Map()
  async function ask(method, path, data) {
    const headers = {
        cookie,
        origin: publicOrigin,
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        'X-Table-Token': tableToken,
      },
      r = await mf.dispatchFetch(url + '/api/' + path, {
        method,
        headers,
        ...(data ? { body: JSON.stringify(data) } : {}),
      })
    const j = await r.json()
    assert.ok(r.ok, method + ' ' + path + ' -> ' + r.status + ' ' + JSON.stringify(j))
    if (r.headers.has('set-cookie')) {
      assert.match(r.headers.get('set-cookie'), /; Secure(?:;|$)/)
      assert.match(r.headers.get('set-cookie'), /; HttpOnly(?:;|$)/)
      assert.doesNotMatch(r.headers.get('set-cookie'), /; Domain=/i)
      const c = r.headers.get('set-cookie').split(';')[0]
      jar.set(c.split('=')[0], c)
      cookie = [...jar.values()].join('; ')
    }
    return j
  }
  for (const path of ['/', '/admin/configuracoes', '/mesa/teste']) {
    const response = await mf.dispatchFetch(url + path, { headers: { 'sec-fetch-mode': 'navigate' } })
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<div id="root">/)
  }
  for (const path of ['/api', '/api/rota-inexistente']) {
    const response = await mf.dispatchFetch(url + path, { headers: { 'sec-fetch-mode': 'navigate' } })
    assert.equal(response.status, 404)
    assert.match(response.headers.get('content-type'), /application\/json/)
  }
  const denied = await mf.dispatchFetch(url + '/api/admin/login', {
    method: 'POST',
    headers: { origin: 'https://outra.example', 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'teste', password: pw }),
  })
  assert.equal(denied.status, 403)
  assert.equal((await denied.json()).code, 'ORIGIN')
  assert.equal((await ask('GET', 'catalog')).products.length, 44)
  await ask('POST', 'admin/login', { username: 'teste', password: pw })
  const instance = crypto.randomUUID(),
    holder = crypto.randomUUID(),
    credential = secret()
  async function agent(action, data, token = credential) {
    const r = await mf.dispatchFetch(url + '/api/operational/' + action, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ instance, holder, ...data }),
    })
    assert.ok(r.ok, 'operational/' + action + ' ' + r.status)
    return r.json()
  }
  let generation
  if (cloud) {
    assert.deepEqual(await ask('GET', 'admin/server'), { mode: 'cloud' })
    assert.equal((await ask('GET', 'ordering')).enabled, true)
    const operational = await mf.dispatchFetch(url + '/api/operational/acquire', { method: 'POST' })
    assert.equal(operational.status, 404)
  } else {
    const { code } = await ask('POST', 'admin/server/pair', { generation: 0 })
    await agent('pair', { credential }, code)
    generation = (await agent('acquire', {})).generation
  }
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
  if (cloud) {
    await db.prepare(`CREATE TRIGGER qa_fail_print BEFORE INSERT ON print_jobs
      BEGIN SELECT RAISE(ABORT,'simulated storage failure'); END`).run()
    try {
      const idempotencyKey = crypto.randomUUID()
      const rejected = await mf.dispatchFetch(url + '/api/orders', {
        method: 'POST', headers: { cookie, origin: publicOrigin, 'content-type': 'application/json' },
        body: JSON.stringify({ ...basket, idempotencyKey }),
      })
      assert.equal(rejected.status, 500)
      assert.equal((await rejected.json()).order, undefined)
      assert.equal(await db.prepare('SELECT id FROM orders WHERE requestKey=?').bind(idempotencyKey).first(), null)
    } finally {
      await db.prepare('DROP TRIGGER qa_fail_print').run()
    }
  }
  assert.equal((await ask('GET', 'me/orders')).orders[0].id, saved.order.id)
  await ask('PATCH', 'admin/settings/table-ordering', { enabled: false })
  assert.equal((await ask('GET', 'ordering')).enabled, false)
  if (cloud) {
    const paused = await mf.dispatchFetch(url + '/api/orders', {
      method: 'POST',
      headers: { cookie, origin: publicOrigin, 'content-type': 'application/json' },
      body: JSON.stringify({ ...basket, idempotencyKey: crypto.randomUUID() }),
    })
    assert.equal(paused.status, 409)
    assert.equal((await paused.json()).code, 'ORDERING_DISABLED')
  }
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
  assert.equal(jobs.jobs[0].status, 'pending')
  {
    if (cloud) {
      await db.prepare("UPDATE orders SET createdAt='2025-01-01T03:00:00.000Z' WHERE id=?").bind(saved.order.id).run()
      assert.deepEqual((await ask('GET', 'admin/orders')).orders, [])
      assert.equal((await ask('GET', 'admin/printing')).jobs[0].status, 'pending')
    }
    const { secret: token } = await ask('POST', 'admin/agents', { name: 'Epson de homologação' })
    const { PrintStation } = await import('../../print-agent/runtime.ts')
    const station = new PrintStation(
      { backend: String(await mf.ready), stateDirectory: persistence, pollSeconds: 15 },
      token,
    )
    assert.deepEqual(await station.tick(), { id: jobs.jobs[0].id, status: 'simulated' })
    assert.deepEqual(await station.tick(), { status: 'idle' })
    if (cloud) await db.prepare('UPDATE orders SET createdAt=? WHERE id=?').bind(saved.order.createdAt, saved.order.id).run()
    assert.equal((await ask('GET', 'admin/printing')).jobs[0].status, 'simulated')
  }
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
  const photoBody = new Uint8Array(await encoded.arrayBuffer())
  const sendPhoto = () => mf.dispatchFetch('http://localhost/api/admin/uploads', {
    method: 'POST',
    headers: { cookie, 'content-type': encoded.headers.get('content-type') },
    body: photoBody,
  })
  const upload = await sendPhoto()
  assert.equal(upload.status, 201, await upload.clone().text())
  const { url: mediaPath } = await upload.json()
  assert.equal((await mf.dispatchFetch(url + mediaPath)).headers.get('content-type'), 'image/png')
  const original = (await ask('GET', 'catalog')).banners
  assert.equal(original.length, 3)
  await ask('PATCH', 'admin/banners', {
    banners: [{ ...original[1], image: mediaPath, mobileImage: '' }],
  })
  await ask('PATCH', 'admin/featured', { ids: [original[1].productId] })
  const canceled = await sendPhoto()
  assert.equal(canceled.status, 201, await canceled.clone().text())
  const { url: canceledPath } = await canceled.json()
  const canceledId = canceledPath.slice(11)
  const bucket = await mf.getR2Bucket('IMAGES')
  assert.ok((await bucket.head(canceledId)).customMetadata.owner)
  await db.prepare('UPDATE asset_lifecycle SET unreferencedSince=0 WHERE id=?').bind(canceledId).run()
  const scheduled = await mf.getWorker()
  const sweep = { cron: '* * * * *', scheduledTime: Math.floor(Date.now() / 900_000) * 900_000 }
  await scheduled.scheduled(sweep)
  await scheduled.scheduled(sweep)
  assert.equal(await bucket.head(canceledId), null)
  assert.equal((await mf.dispatchFetch(url + canceledPath)).status, 404)
  assert.equal((await mf.dispatchFetch(url + mediaPath)).status, 200)
  const curated = await ask('GET', 'catalog')
  assert.deepEqual(
    curated.banners.map((banner) => [banner.id, banner.image]),
    [[original[1].id, mediaPath]],
  )
  assert.deepEqual(
    curated.products.filter((product) => product.featured > 0).map((product) => product.id),
    [original[1].productId],
  )
  await db.prepare('UPDATE guest_sessions SET expires=0').run()
  const worker = await mf.getWorker()
  await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now() })
  assert.equal((await db.prepare('SELECT count(*) n FROM guest_sessions').first()).n, 0)
  assert.equal((await ask('GET', 'admin/orders/' + saved.order.id)).order.total, 3600)
  await db
    .prepare("UPDATE orders SET createdAt='2025-01-01T03:00:00.000Z' WHERE id=?")
    .bind(saved.order.id)
    .run()
  await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now() })
  assert.deepEqual((await ask('GET', 'admin/orders')).orders, [])
  assert.equal(
    (await db.prepare('SELECT labelReserved FROM orders WHERE id=?').bind(saved.order.id).first())
      .labelReserved,
    0,
  )
  await db.prepare("UPDATE sqlite_sequence SET seq=99 WHERE name='orders'").run()
  await ask('PATCH', 'admin/settings/table-ordering', { enabled: true })
  await ask('POST', 'guest-session')
  const wrapped = await ask('POST', 'orders', { ...basket, idempotencyKey: crypto.randomUUID() })
  assert.equal(wrapped.order.number, 1)
  assert.notEqual(wrapped.order.id, saved.order.id)
  assert.equal((await ask('GET', 'admin/orders/latest')).number, 100)
  await db.prepare("UPDATE sqlite_sequence SET seq=198 WHERE name='orders'").run()
  const simultaneous = await Promise.all(
    Array.from({ length: 2 }, () =>
      ask('POST', 'orders', { ...basket, idempotencyKey: crypto.randomUUID() }),
    ),
  )
  assert.deepEqual(
    simultaneous.map(({ order }) => order.number).sort((a, b) => a - b),
    [2, 3],
  )
  const [timed, cancelled] = simultaneous.map(({ order }) => order)
  assert.deepEqual((await ask('GET', 'admin/settings')).settings.orderAutoFinalize, {
    enabled: false,
    minutes: 15,
  })
  await ask('PATCH', 'admin/orders/' + cancelled.id, { status: 'cancelado' })
  await db
    .prepare('UPDATE orders SET createdAt=? WHERE id IN (?,?)')
    .bind(new Date(Date.now() - 120000).toISOString(), timed.id, cancelled.id)
    .run()
  const tick = () =>
    cloud
      ? worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now() })
      : agent('work', { generation })
  await tick()
  assert.equal((await ask('GET', 'admin/orders/' + timed.id)).order.status, 'em_preparacao')
  await ask('PATCH', 'admin/settings', { orderAutoFinalize: { enabled: true, minutes: 1 } })
  await tick()
  await tick()
  const { order: automatic } = await ask('GET', 'admin/orders/' + timed.id)
  assert.equal(automatic.status, 'finalizado')
  assert.equal(automatic.history.filter((event) => event.status === 'finalizado').length, 1)
  assert.equal(automatic.history.find((event) => event.status === 'finalizado').actor, 'Sistema')
  assert.equal((await ask('GET', 'admin/orders/' + wrapped.order.id)).order.status, 'em_preparacao')
  assert.equal((await ask('GET', 'admin/orders/' + cancelled.id)).order.status, 'cancelado')
  assert.equal((await ask('GET', 'me/order-updates')).notification.status, 'finalizado')
  await ask('PATCH', 'admin/orders/' + wrapped.order.id, { status: 'finalizado' })
  if (cloud) {
    assert.deepEqual(await db.prepare('SELECT instance,holder FROM operational_authority').first(), {
      instance: null,
      holder: null,
    })
    await mf.dispose()
    const withoutR2 = structuredClone(options)
    delete withoutR2.workers[0].config.env.IMAGES
    mf = new Miniflare(withoutR2)
    assert.equal((await ask('GET', 'ordering')).enabled, true)
    assert.equal((await ask('GET', 'admin/orders/' + wrapped.order.id)).order.total, 3600)
    assert.equal((await mf.dispatchFetch(url + '/images/logo-horizontal.webp')).status, 200)
    for (const response of [
      await mf.dispatchFetch(url + mediaPath),
      await mf.dispatchFetch(url + '/api/admin/uploads', {
        method: 'POST',
        headers: { cookie, origin: publicOrigin },
      }),
    ]) {
      assert.equal(response.status, 503)
      assert.equal((await response.json()).code, 'MEDIA_UNAVAILABLE')
    }
    console.log(
      'workerd cloud: pedidos sem lease, fila Epson, pausa, cron, D1 persistente e R2 opcional verificados.',
    )
  } else {
    await agent('release', { generation })
    const candidates = [holder, crypto.randomUUID()]
    const responses = await Promise.all(
      candidates.map((candidate) =>
        mf.dispatchFetch(url + '/api/operational/acquire', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
          body: JSON.stringify({ instance, holder: candidate }),
        }),
      ),
    )
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409])
    const winner = candidates[responses.findIndex((r) => r.ok)]
    const lifetime = (await responses.find((r) => r.ok).json()).generation
    const before = await ask('GET', 'admin/server')
    const settingsBefore = await ask('GET', 'admin/settings')
    await mf.dispose()
    mf = new Miniflare(options)
    assert.deepEqual(await ask('GET', 'admin/server'), before)
    assert.deepEqual(await ask('GET', 'admin/settings'), settingsBefore)
    assert.equal(
      (await agent('heartbeat', { holder: winner, generation: lifetime })).generation,
      lifetime,
    )
    assert.deepEqual((await ask('GET', 'tables/' + tableToken)).table, {
      id: table.id,
      number: table.number,
      name: table.name,
    })
    assert.equal((await ask('GET', 'admin/orders/' + wrapped.order.id)).order.total, 3600)
    assert.deepEqual((await ask('GET', 'catalog')).banners, curated.banners)
    assert.equal((await mf.dispatchFetch(url + mediaPath)).headers.get('content-type'), 'image/png')
    console.log(
      'workerd: rotas estáticas, proxy HTTPS, D1/R2, concorrência e reinicialização verificados.',
    )
  }
} finally {
  await mf.dispose()
  await rm(persistence, { recursive: true, force: true })
}
