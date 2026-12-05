import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import worker, { handle } from '../api.mjs'
import { activeFixture } from './active-fixture.mjs'
import { localEnv } from '../local-db.mjs'
import { saveUser } from '../auth.mjs'
import { one, run } from '../common.mjs'

test('janela móvel preserva pedidos abertos e arquiva os resolvidos sem reiniciar a sequência', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-cycle-test-'))
  const env = localEnv(dir)
  await activeFixture(env.DB)
  t.after(async () => { env.close(); await rm(dir, { recursive: true, force: true }) })
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2030-06-04T02:59:00Z') })
  const time = value => t.mock.timers.setTime(Date.parse(value))
  let admin = '', guest = '', tableToken = ''
  async function call(method, path, data, { cookie = admin, qr = tableToken } = {}) {
    const response = await handle(new Request('https://loja.example/api/' + path, {
      method, headers: { cookie, 'X-Table-Token': qr, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    }), env)
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') }
  }
  const password = crypto.randomUUID()
  await saveUser(env.DB, 'qa', null, { username: 'owner', password, role: 'owner' })
  async function signIn() {
    admin = (await call('POST', 'admin/login', { username: 'owner', password })).cookie.split(';')[0]
  }
  await signIn()
  const { table } = (await call('POST', 'admin/tables', { number: 1 })).body
  const { table: other } = (await call('POST', 'admin/tables', { number: 2 })).body
  tableToken = table.token
  const startGuest = async () => {
    guest = (await call('POST', 'guest-session', undefined, { cookie: guest })).cookie?.split(';')[0] || guest
  }
  await startGuest()
  const payload = () => ({
    tableToken,
    idempotencyKey: crypto.randomUUID(),
    lines: [{ productId: 'kitkat-com-ovomaltine', variant: '300 ml', quantity: 1, expectedUnitCents: 1800 }],
  })
  async function putOrder(data = payload()) {
    const result = await call('POST', 'orders', data, { cookie: guest })
    assert.equal(result.status, 201, JSON.stringify(result.body))
    return result.body.order
  }
  const get = async path => (await call('GET', path)).body
  const history = async () => (await call('GET', 'me/orders', undefined, { cookie: guest })).body.orders
  const overview = async () => (await get('admin/dashboard')).dashboard
  const jobs = async () => (await get('admin/printing')).jobs
  assert.equal((await call('GET', 'admin/settings/order-cycle')).status, 404)
  assert.equal((await call('PATCH', 'admin/settings', { guestHistoryHours: 24 })).status, 200)
  assert.equal((await call('POST', 'orders', { ...payload(), tableToken: '0'.repeat(64) }, { cookie: guest })).status, 404)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM print_jobs')).n, 0)

  const firstPayload = { ...payload(), idempotencyKey: `cm24_${Date.now()}_${crypto.randomUUID()}` }
  const orders = await Promise.all([putOrder(firstPayload), putOrder(), putOrder(), putOrder(firstPayload)])
  assert.equal(orders[0].id, orders[3].id)
  assert.deepEqual([...new Set(orders.map(o => o.number))].sort(), [1, 2, 3])
  assert.equal(new Set(orders.map(o => o.id)).size, 3)
  assert.equal((await history()).length, 3)
  assert.equal((await call('GET', 'me/orders', undefined, { cookie: guest, qr: '' })).status, 404)
  assert.deepEqual((await call('GET', 'me/orders', undefined, { cookie: guest, qr: other.token })).body.orders, [])
  const resolved = orders[0]
  const waitingPrint = orders[1]
  const preparing = orders[2]
  for (const order of [resolved, waitingPrint]) {
    assert.equal((await call('PATCH', 'admin/orders/' + order.id, { status: 'finalizado' })).status, 200)
  }
  await run(env.DB, "UPDATE print_jobs SET status='simulated' WHERE orderId=?", resolved.id)
  await run(env.DB, "UPDATE print_jobs SET status='uncertain' WHERE orderId=?", waitingPrint.id)
  const { agent, secret } = (await call('POST', 'admin/agents', { name: 'Estação de teste' })).body
  const oldJob = (await jobs()).find(job => job.orderId === preparing.id)
  await run(env.DB, `INSERT INTO print_attempts(id,jobId,agentId,status,createdAt,updatedAt)
    VALUES('tentativa-teste',?,?,'failed',?,?)`, oldJob.id, agent.id, preparing.createdAt, preparing.createdAt)
  const standalone = await call('POST', 'admin/printing/test', { kind: 'test' })
  assert.equal(standalone.status, 201)
  // A number printed by the old cycle may differ from its global sequence.
  await run(env.DB, "UPDATE orders SET displayNumber=99,periodStart='2030-06-03T03:00:00.000Z' WHERE id=?", waitingPrint.id)
  assert.equal((await overview()).summary.total, 5400)

  time('2030-06-04T03:00:00Z')
  assert.equal((await get('admin/orders')).orders.length, 3)
  assert.equal((await overview()).summary.orders, 0)
  assert.equal((await overview()).last24Hours, 3)
  assert.equal((await history()).length, 3)
  const fresh = await putOrder()
  assert.equal(fresh.number, 4)
  assert.ok(!orders.some(order => order.id === fresh.id))
  assert.equal((await overview()).summary.units, 1)
  assert.equal((await overview()).last24Hours, 4)
  assert.equal((await jobs()).find(job => job.orderId === fresh.id).orderNumber, 4)
  assert.equal((await jobs()).find(job => job.orderId === waitingPrint.id).orderNumber, 99)
  const reprint = await call('POST', 'admin/orders/' + waitingPrint.id + '/reprint', { reason: 'Conferência de teste' })
  assert.equal(reprint.status, 201)

  time('2030-06-05T02:58:59.999Z')
  await signIn()
  assert.equal((await get('admin/orders')).orders.length, 4)
  assert.equal((await jobs()).length, 6)
  time('2030-06-05T02:59:00Z')
  assert.deepEqual((await get('admin/orders')).orders.map(o => o.id), [fresh.id, preparing.id])
  assert.deepEqual((await get('admin/orders?status=em_preparacao')).orders.map(o => o.id), [fresh.id, preparing.id])
  assert.deepEqual((await get('admin/orders?status=finalizado')).orders, [])
  assert.deepEqual((await get('admin/orders?status=cancelado')).orders, [])
  assert.equal((await call('GET', 'admin/orders/' + waitingPrint.id)).status, 404)
  assert.equal((await call('GET', 'admin/orders/' + preparing.id)).status, 200)
  assert.equal((await call('POST', 'admin/orders/' + waitingPrint.id + '/reprint', { reason: 'Pedido expirado' })).status, 404)
  assert.deepEqual((await history()).map(o => o.id), [fresh.id])
  assert.equal((await call('POST', 'orders', firstPayload, { cookie: guest })).body.code, 'IDEMPOTENCY_CONFLICT')
  const printing = await get('admin/printing')
  assert.deepEqual(printing.jobs.map(job => job.orderId ?? '').sort(), ['', fresh.id, preparing.id, waitingPrint.id, waitingPrint.id].sort())
  assert.equal(printing.pendingCount, 4)
  assert.equal(printing.lastPrinted, null)
  assert.equal(printing.attempts[0].jobId, oldJob.id)
  const claimed = await handle(new Request('https://loja.example/api/agent/claim', {
    method: 'POST', headers: { Authorization: 'Bearer ' + secret },
  }), env)
  assert.equal((await claimed.json()).job.orderId, preparing.id)

  const expiredSessions = () => one(env.DB, 'SELECT count(*) AS n FROM sessions WHERE expires<=?', Date.now())
  assert.ok((await expiredSessions()).n > 0)
  await worker.scheduled({}, env)
  await worker.scheduled({}, env)
  assert.equal((await expiredSessions()).n, 0)
  assert.equal((await call('GET', 'admin/me')).status, 200)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM orders')).n, 4)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM orders WHERE labelReserved=0')).n, 1)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM print_jobs')).n, 6)
  assert.equal((await call('PATCH', 'admin/orders/' + preparing.id, { status: 'cancelado' })).status, 200)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM dining_tables')).n, 2)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM print_agents')).n, 1)
  assert.equal((await call('POST', 'orders', firstPayload, { cookie: guest })).body.code, 'IDEMPOTENCY_CONFLICT')

  time('2030-06-10T03:00:00Z')
  await signIn()
  await startGuest()
  await worker.scheduled({}, env)
  assert.equal((await overview()).last24Hours, 0)
  assert.equal((await overview()).summary.orders, 0)
  assert.equal((await putOrder()).number, 5)
  assert.equal((await overview()).last24Hours, 1)
})
test('auditoria aplica o mesmo limite UTC a ações de todas as categorias', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-audit-test-'))
  const env = localEnv(dir)
  t.after(async () => { env.close(); await rm(dir, { recursive: true, force: true }) })
  const now = Date.parse('2030-06-05T11:00:00Z')
  t.mock.timers.enable({ apis: ['Date'], now })
  const password = crypto.randomUUID()
  await saveUser(env.DB, 'qa', null, { username: 'owner', password, role: 'owner' })
  const login = await handle(new Request('https://loja.example/api/admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'owner', password }),
  }), env)
  assert.equal(login.status, 200)
  const cookie = login.headers.get('set-cookie').split(';')[0]
  await run(env.DB, "INSERT INTO dining_tables VALUES ('audit-table',1,'Mesa','','active','test-token',?)", new Date(now).toISOString())
  for (const minutes of [2, 300, 1380, 1440, 1500, 10080, -120]) {
    const time = new Date(now - minutes * 60000).toISOString()
    const order = 'audit-order-' + minutes, job = 'audit-job-' + minutes
    await run(env.DB, `INSERT INTO orders(id,tableId,tableNumber,tableName,createdAt,status,total,note,requestKey,requestHash,trackingToken)
      VALUES(?,'audit-table',1,'Mesa',?,'finalizado',0,'',?,'hash',?)`, order, time, order, order)
    await run(env.DB, `INSERT INTO print_jobs(id,orderId,printerId,kind,createdAt,updatedAt,status)
      VALUES(?,?,'production','test',?,?,'simulated')`, job, order, time, time)
    for (const [action, target] of [['login', 'login-' + minutes], ['settings.update', 'settings-' + minutes],
      ['product.update', 'product-' + minutes], ['order.update', order], ['print.test', job]]) {
      await run(env.DB, 'INSERT INTO audit_logs(actor,action,target,createdAt) VALUES(?,?,?,?)', 'seed', action, target, time)
    }
  }
  await run(env.DB, "INSERT INTO audit_logs(actor,action,target,createdAt) VALUES('seed','order.update','audit-order-1500',?)", new Date(now).toISOString())
  const get = async () => handle(new Request('https://loja.example/api/admin/audit', { headers: { cookie } }), env)
  const response = await get()
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const { logs } = await response.json()
  const seeded = logs.filter((log) => log.actor === 'seed')
  assert.equal(seeded.length, 15)
  for (const log of seeded) {
    const minutes = Number(log.target.split('-').at(-1))
    assert.ok([2, 300, 1380].includes(minutes))
    assert.equal(log.expiresInMs, (1440 - minutes) * 60000)
  }
  t.mock.timers.setTime(now + 3600000)
  const next = await (await get()).json()
  assert.equal(next.logs.filter((log) => log.actor === 'seed').length, 10)
  assert.equal((await one(env.DB, "SELECT count(*) AS n FROM audit_logs WHERE actor='seed'")).n, 36)
})
