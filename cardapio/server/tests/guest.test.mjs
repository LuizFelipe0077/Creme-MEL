import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activeFixture } from './active-fixture.mjs'
import { localEnv } from '../local-db.mjs'
import { handle } from '../api.mjs'
import { saveUser } from '../auth.mjs'
import { one, run, digest } from '../common.mjs'
import { cleanGuests } from '../guests.mjs'

test('atualização preserva pedidos anteriores, comanda, pausa da loja e preços', async () => {
  const db = new DatabaseSync(':memory:')
  const migration = (name) => readFile(new URL('../migrations/' + name, import.meta.url), 'utf8')
  try {
    db.exec(await migration('0001_core.sql'))
    db.exec(await migration('0002_catalog.sql'))
    db.exec(
      "INSERT INTO dining_tables VALUES('mesa',1,'Mesa 01','','active','qr','2026-11-01'); INSERT INTO orders(id,tableId,tableNumber,tableName,createdAt,status,total,note,requestKey,requestHash,trackingToken) VALUES('anterior','mesa',1,'Mesa 01','2026-11-01','novo',1800,'','key','hash','track'); INSERT INTO print_jobs(id,orderId,printerId,kind,createdAt,updatedAt,status) VALUES('comanda','anterior','production','order','2026-11-01','2026-11-01','pending'); UPDATE settings SET data=json_set(data,'$.receiving','paused')",
    )
    const prices = db.prepare('SELECT * FROM variants ORDER BY productId,label').all()
    db.exec(await migration('0003_guest_sessions.sql'))
    assert.deepEqual(db.prepare('SELECT * FROM variants ORDER BY productId,label').all(), prices)
    assert.deepEqual(
      { ...db.prepare('SELECT total,guestId FROM orders').get() },
      { total: 1800, guestId: null },
    )
    assert.equal(db.prepare('SELECT status FROM print_jobs').get().status, 'pending')
    assert.equal(JSON.parse(db.prepare('SELECT data FROM settings').get().data).receiving, 'paused')
    const legacy = ['novo', 'confirmado', 'em_preparacao', 'pronto', 'finalizado', 'cancelado']
    for (const status of legacy) {
      db.prepare('INSERT INTO orders(id,tableId,tableNumber,tableName,createdAt,status,total,note,requestKey,requestHash,trackingToken) SELECT ?,tableId,tableNumber,tableName,createdAt,?,total,note,?,requestHash,? FROM orders WHERE id=?')
        .run(status, status, status, status, 'anterior')
      db.prepare("INSERT INTO order_history(orderId,status,actor,reason,createdAt) VALUES(?,?,'Equipe','','2026-11-01')").run(status,status)
    }
    const flow = await migration('0006_order_flow.sql')
    db.exec(flow)
    const snapshots = () => ['orders','order_history','order_reads','print_jobs'].map(t => db.prepare('SELECT * FROM ' + t).all())
    const migrated = snapshots()
    db.exec(flow)
    assert.deepEqual(snapshots(), migrated)
    const mapped = ['em_preparacao','em_preparacao','em_preparacao','finalizado','finalizado','cancelado']
    for (const [i, id] of legacy.entries()) {
      assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(id).status, mapped[i])
      assert.equal(db.prepare('SELECT status FROM order_history WHERE orderId=? ORDER BY id').get(id).status,id)
    }
    assert.equal(migrated[2].every(r => !r.adminUnread && r.version === r.readVersion), true)
    assert.equal(migrated[3].length, 1)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  } finally {
    db.close()
  }
})

test('histórico privado, expiração e controle consistente de pedidos na mesma mesa', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-guest-test-'))
  const env = localEnv(dir)
  await activeFixture(env.DB)
  t.after(async () => {
    env.close()
    await rm(dir, { recursive: true, force: true })
  })
  const origin = 'https://loja.example'
  let table
  async function call(method, path, cookie = '', data, environment = env) {
    const r = await handle(
      new Request(origin + '/api/' + path, {
        method,
        headers: { origin, cookie, 'Content-Type': 'application/json', ...(table ? { 'X-Table-Token': table.token } : {}) },
        body: data ? JSON.stringify(data) : undefined,
      }),
      environment,
    )
    return { status: r.status, body: await r.json(), headers: r.headers }
  }
  const pass = crypto.randomUUID()
  await saveUser(env.DB, 'qa', null, { username: 'owner', password: pass, role: 'owner' })
  const owner = (await call('POST', 'admin/login', '', { username: 'owner', password: pass })).headers
    .get('set-cookie')
    .split(';')[0]
  table = (await call('POST', 'admin/tables', owner, { number: 1 })).body.table
  await call('PATCH', 'admin/settings', owner, { ordersPerMinute: 60 })
  const users = [],
    orders = []
  const basket = () => ({
    tableToken: table.token,
    idempotencyKey: crypto.randomUUID(),
    lines: [
      { productId: 'kitkat-com-ovomaltine', variant: '300 ml', quantity: 1, expectedUnitCents: 1800 },
    ],
  })
  const start = async () => {
    const result = await call('POST', 'guest-session')
    const header = result.headers.get('set-cookie')
    assert.match(
      header,
      /^__Host-cm_guest=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=14400; Secure$/,
    )
    return header.split(';')[0]
  }
  const firstBasket = basket()
  for (let i = 0; i < 10; i++) {
    const cookie = await start()
    const result = await call('POST', 'orders', cookie, i ? basket() : firstBasket)
    assert.equal(result.status, 201, JSON.stringify(result.body))
    users.push(cookie)
    orders.push(result.body)
  }
  assert.equal(new Set(users).size, 10)
  for (const [index, cookie] of users.entries()) {
    const result = await call('GET', 'me/orders?guestSessionId=ignored', cookie)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    assert.equal(result.headers.get('set-cookie'), null)
    assert.deepEqual(
      result.body.orders.map((o) => o.id),
      [orders[index].order.id],
    )
    assert.equal(
      (await call('GET', 'me/orders/' + orders[(index + 1) % 10].order.id, cookie)).status,
      404,
    )
  }
  assert.equal((await call('POST', 'orders', users[1], firstBasket)).status, 409)
  const hash = await digest(users[0].split('=')[1])
  await run(env.DB, 'UPDATE guest_sessions SET expires=? WHERE tokenHash=?', Date.now() + 10000, hash)
  const before = (await call('GET', 'me/orders', users[0])).body.expires
  assert.equal((await call('GET', 'me/orders', users[0])).body.expires, before)
  await call('PATCH', 'admin/settings', owner, { guestHistoryHours: 2 })
  const next = await call('POST', 'orders', users[0], basket())
  assert.equal(next.status, 201)
  assert.match(next.headers.get('set-cookie'), /Max-Age=7200/)
  assert.equal((await call('GET', 'me/orders', users[0])).body.orders.length, 2)
  assert.equal((await call('GET', 'admin/orders', owner)).body.orders.length, 11)
  assert.equal((await call('GET', 'track/' + orders[0].trackingToken, users[1])).status, 404)
  const toggle = (enabled) =>
    call('PATCH', 'admin/settings/table-ordering', owner, { enabled, reason: 'Teste local' })
  // Interrupt the order after pricing and before the transactional batch.
  let switched = false
  let preparingTicket = false
  const intercepted = {
    ...env,
    DB: {
      ...env.DB,
      prepare(sql) {
        if (sql.startsWith('INSERT INTO print_jobs')) preparingTicket = true
        return env.DB.prepare(sql)
      },
      batch: async (q) => {
        if (!switched && preparingTicket) {
          switched = true
          assert.equal((await toggle(false)).status, 200)
        }
        return env.DB.batch(q)
      },
    },
  }
  const racing = await call('POST', 'orders', users[0], basket(), intercepted)
  assert.equal(switched, true)
  assert.equal(racing.body.code, 'ORDERING_DISABLED')
  assert.equal((await call('POST', 'orders', users[0], basket())).body.code, 'ORDERING_DISABLED')
  assert.equal((await call('POST', 'orders', '', basket())).body.code, 'ORDERING_DISABLED')
  assert.equal((await one(env.DB, 'SELECT count(*) n FROM print_jobs')).n, 11)
  assert.equal((await one(env.DB, 'SELECT count(*) n FROM orders')).n, 11)
  const reopened = localEnv(dir)
  try {
    assert.equal(
      JSON.parse((await one(reopened.DB, 'SELECT data FROM settings')).data).tableOrderingEnabled,
      false,
    )
  } finally {
    reopened.close()
  }
  const stale = await call('PATCH', 'admin/settings', owner, {
    name: 'Creme & Mel',
    tableOrderingEnabled: true,
  })
  assert.equal(stale.body.settings.tableOrderingEnabled, false)
  assert.equal((await call('GET', 'ordering')).body.enabled, false)
  assert.equal((await call('GET', 'me/orders/' + orders[0].order.id, users[0])).status, 200)
  assert.equal(
    (await call('PATCH', 'admin/orders/' + orders[0].order.id, owner, { status: 'finalizado' })).status,
    200,
  )
  await toggle(true)
  assert.equal((await call('POST', 'orders', users[1], basket())).status, 201)
  assert.equal(next.body.order.fulfillmentMode, 'COUNTER_PICKUP')
  assert.equal((await call('PATCH', 'admin/settings', owner, { defaultFulfillmentMode: 'TABLE_DELIVERY' })).body.settings.defaultFulfillmentMode, 'TABLE_DELIVERY')
  const third = (await call('POST', 'orders', users[0], basket())).body.order
  const mine = [orders[0].order, next.body.order, third]
  const updates = async (cookie) => (await call('GET', 'me/order-updates', cookie)).body
  const read = (cookie, entries) => call('POST', 'me/order-updates', cookie, entries)
  const keys = mine.map(o => ({ id: o.id, version: 2 }))
  assert.equal(third.fulfillmentMode, 'TABLE_DELIVERY')
  const second = (await call('PATCH', 'admin/orders/' + next.body.order.id, owner, { status: 'finalizado' })).body.order
  assert.equal(second.fulfillmentMode, 'COUNTER_PICKUP')
  assert.ok(second.finalizedAt)
  const pathThird = 'admin/orders/' + third.id
  for (const cancellationReasonPublic of ['x'.repeat(181), '<b>HTML</b>']) {
    const invalid = await call('PATCH', pathThird, owner, { status: 'cancelado', cancellationReasonPublic })
    assert.equal(invalid.status, 422)
    assert.match(invalid.body.error, /Motivo do cancelamento/)
  }
  assert.equal((await call('PATCH', pathThird, users[0], { status: 'cancelado' })).status, 401)
  const cancel = await call('PATCH', pathThird, owner, {
    status: 'cancelado', reason: 'Informação interna', cancellationReasonPublic: '  Sabor indisponível.  ',
  })
  assert.equal(cancel.body.order.status, 'cancelado')
  assert.ok(cancel.body.order.cancelledAt)
  const ticket = (await call('GET', 'me/orders/' + third.id, users[0])).body.order
  assert.equal(ticket.cancellationReasonPublic, 'Sabor indisponível.')
  assert.ok(!JSON.stringify(ticket).includes('Informação interna'))
  assert.equal((await call('GET', 'me/orders/' + third.id, users[1])).status, 404)
  assert.equal((await updates(users[0])).notification.id, third.id)
  assert.equal((await updates(users[1])).notification, null)
  await read(users[0], [keys[2]])
  assert.equal((await updates(users[0])).unread, 2)
  assert.equal((await updates(users[0])).notification, null)
  assert.equal((await updates(users[0])).unread, 2)
  await read(users[1], keys)
  await read(users[0], keys.map(k => ({ ...k, version: 1 })))
  assert.equal((await updates(users[0])).unread, 2)
  const expiresBeforeRead = (await updates(users[0])).expires
  await Promise.all([read(users[0], keys), read(users[0], keys)])
  assert.deepEqual(await updates(users[0]), {
    unread: 0, watching: false, expires: expiresBeforeRead, notification: null, preparingActive: false,
  })
  assert.equal((await updates(users[1])).unread, 0)
  const pending = (await call('GET', 'admin/orders?status=em_preparacao', owner)).body.orders
  assert.ok(pending.every((o, i) => o.status === 'em_preparacao' && (!i || pending[i - 1].sequence > o.sequence)))
  assert.deepEqual((await call('GET', 'admin/orders?status=em_preparacao&before=' + pending[0].sequence, owner)).body.orders, pending.slice(1))
  assert.deepEqual((await call('GET', 'admin/orders?status=em_preparacao&after=' + pending[0].sequence, owner)).body.orders, pending.slice(1))
  assert.equal((await one(env.DB, 'SELECT count(*) n FROM print_jobs')).n, 13)
  await run(env.DB, 'UPDATE guest_sessions SET expires=? WHERE tokenHash=?', Date.now() - 1, hash)
  assert.deepEqual(await updates(users[0]), { unread: 0, watching: false, expires: null })
  const expired = await call('GET', 'me/orders', users[0])
  assert.equal(expired.body.state, 'expired')
  assert.match(expired.headers.get('set-cookie'), /Max-Age=0/)
  assert.equal((await call('GET', 'me/orders/' + orders[0].order.id, users[0])).status, 404)
  assert.equal((await call('POST', 'orders', users[0], firstBasket)).status, 409)
  await cleanGuests(env.DB)
  assert.equal(
    (await one(env.DB, 'SELECT guestId FROM orders WHERE id=?', orders[0].order.id)).guestId,
    null,
  )
  assert.equal((await call('GET', 'admin/orders/' + orders[0].order.id, owner)).body.order.total, 1800)
  const invalidWeek = Array(7).fill({ open: '22:00', close: '08:00' })
  assert.equal((await call('PATCH', 'admin/settings/weeklyHours', owner, invalidWeek)).status, 422)
  assert.equal((await call('PATCH', 'admin/settings/weeklyHours', '', Array(7).fill(null))).status, 401)
  const week = Array(7).fill({ open: '08:00', close: '22:00' })
  assert.equal((await call('PATCH', 'admin/settings/weeklyHours', owner, week)).status, 200)
  // The clock advances after pricing. SQLite's real clock is already beyond this fixture.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2024-11-24T00:59:59.900Z') })
  try {
    let pending = false
    const racingClock = {
      ...env,
      DB: {
        ...env.DB,
        prepare(sql) {
          if (sql.startsWith('INSERT INTO print_jobs')) pending = true
          return env.DB.prepare(sql)
        },
        async batch(statements) {
          if (pending) t.mock.timers.setTime(Date.parse('2024-11-24T01:00:00.000Z'))
          return env.DB.batch(statements)
        },
      },
    }
    const orderCount = (await one(env.DB, 'SELECT count(*) n FROM orders')).n
    const crossing = await call('POST', 'orders', users[1], basket(), racingClock)
    assert.equal(pending, true)
    assert.equal(crossing.body.code, 'ORDERING_DISABLED')
    assert.equal((await one(env.DB, 'SELECT count(*) n FROM orders')).n, orderCount)
    assert.equal((await one(env.DB, 'SELECT count(*) n FROM print_jobs')).n, orderCount)
  } finally {
    t.mock.timers.reset()
  }
  const fresh = (await call('POST', 'guest-session', users[0])).headers.get('set-cookie').split(';')[0]
  assert.deepEqual((await call('GET', 'me/orders', fresh)).body.orders, [])
  const logs = (await call('GET', 'admin/audit', owner)).body.logs.filter(
    (x) => x.action === 'settings.table_ordering',
  )
  assert.deepEqual(logs.map((x) => JSON.parse(x.target).novo).sort(), [0, 1])
})
