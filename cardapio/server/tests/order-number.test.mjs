import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { activeFixture } from './active-fixture.mjs'
import { localEnv } from '../local-db.mjs'
import { all, one, run, uid } from '../common.mjs'
import { createOrder, getOrder, listOrders, transition } from '../orders.mjs'
import { saveTable } from '../tables.mjs'

test('100 clientes simultâneos recebem números únicos, com reenvio e fila por ID', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-order-number-'))
  let env = localEnv(dir)
  await activeFixture(env.DB)
  t.after(async () => {
    env.close()
    await rm(dir, { recursive: true, force: true })
  })
  const user = { username: 'qa' }
  const tables = []
  for (let number = 1; number <= 21; number++) tables.push(await saveTable(env.DB, user, null, { number }))
  const payload = table => ({
    tableToken: table.token,
    idempotencyKey: uid(),
    lines: [{ productId: 'kitkat-com-ovomaltine', variant: '300 ml', quantity: 1, expectedUnitCents: 1800 }],
  })
  const clients = []
  for (let index = 0; index < 100; index++) {
    const guest = { id: uid() }
    await run(env.DB, 'INSERT INTO guest_sessions(id,tokenHash,createdAt,expires) VALUES(?,?,?,?)',
      guest.id, uid(), Date.now(), Date.now() + 3600000)
    clients.push({ guest, input: payload(tables[index % 20]) })
  }
  const submit = ({ guest, input }) => createOrder(env.DB, input, 'loopback', guest)
  const responses = await Promise.all([...clients, clients[0]].map(submit))
  assert.equal(responses[0].order.id, responses[100].order.id)
  assert.equal(responses[0].trackingToken, responses[100].trackingToken)
  const orders = responses.slice(0, 100).map(({ order }) => order)
  assert.equal(new Set(orders.map(order => order.id)).size, 100)
  assert.deepEqual(orders.map(order => order.number).sort((a, b) => a - b),
    Array.from({ length: 100 }, (_, index) => index + 1))
  const first = orders.find(order => order.number === 1)
  const overflow = orders.find(order => order.number === 100)
  await assert.rejects(run(env.DB, 'UPDATE orders SET displayNumber=1 WHERE id=?', overflow.id), /UNIQUE/)

  env.close()
  env = localEnv(dir)
  assert.equal((await submit(clients[0])).order.id, responses[0].order.id)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM orders')).n, 100)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM print_jobs')).n, 100)
  const extra = (await submit({ guest: clients[0].guest, input: payload(tables[20]) })).order
  const preparation = new URLSearchParams({ status: 'em_preparacao' })
  const { orders: latest } = await listOrders(env.DB, preparation)
  assert.equal(latest.length, 100)
  assert.equal(latest[0].id, extra.id)
  preparation.set('before', String(latest.at(-1).sequence))
  assert.deepEqual((await listOrders(env.DB, preparation)).orders.map(order => order.id), [first.id])
  await run(env.DB, 'DELETE FROM orders WHERE id=?', extra.id)
  const jobs = await all(env.DB, 'SELECT id,orderId,status FROM print_jobs WHERE orderId IN (?,?)',
    first.id, overflow.id)
  assert.equal(jobs.length, 2)
  assert.notEqual(jobs[0].id, jobs[1].id)
  await transition(env.DB, user, first.id, { status: 'finalizado' })
  assert.equal((await getOrder(env.DB, first.id)).status, 'finalizado')
  assert.equal((await getOrder(env.DB, overflow.id)).status, 'em_preparacao')
  await transition(env.DB, user, overflow.id, { status: 'cancelado' })
  const statuses = await all(env.DB, 'SELECT orderId,status FROM print_jobs WHERE orderId IN (?,?)',
    first.id, overflow.id)
  assert.equal(statuses.find(job => job.orderId === first.id).status, 'pending')
  assert.equal(statuses.find(job => job.orderId === overflow.id).status, 'cancelled')

  await run(env.DB, 'DELETE FROM orders WHERE id=?', first.id)
  const replacement = await submit({ guest: clients[0].guest, input: payload(tables[20]) })
  assert.equal(replacement.order.number, 1)
  assert.notEqual(replacement.order.id, first.id)
  preparation.delete('before')
  assert.equal((await listOrders(env.DB, preparation)).orders[0].id, replacement.order.id)

  // Reopen a database with the legacy pair of labels #01 and #01.
  await run(env.DB, 'DROP INDEX orders_display_number_unique')
  await run(env.DB, 'UPDATE orders SET displayNumber=1 WHERE id=?', overflow.id)
  await run(env.DB, "DELETE FROM local_migrations WHERE name='0014_unique_order_display_number.sql'")
  env.close()
  env = localEnv(dir)
  assert.equal((await getOrder(env.DB, overflow.id)).number, 1)
  assert.equal((await getOrder(env.DB, replacement.order.id)).number, 100)
  assert.equal((await one(env.DB, 'SELECT count(DISTINCT displayNumber) AS n FROM orders')).n, 100)
  assert.equal((await one(env.DB, 'SELECT count(*) AS n FROM print_jobs')).n, 100)
})
