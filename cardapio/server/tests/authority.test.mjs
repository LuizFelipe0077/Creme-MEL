import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { localEnv } from '../local-db.mjs'
import { handle } from '../api.mjs'
import { saveUser } from '../auth.mjs'
import { one, run, secret, uid } from '../common.mjs'
import { fencedDatabase } from '../authority.mjs'

test('reserva exclusiva persistente, expiração e transferência', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'creme-authority-'))
  let env = localEnv(dir)
  t.after(async () => {
    env.close()
    await rm(dir, { recursive: true, force: true })
  })
  let cookie = ''
  async function call(path, data, bearer) {
    const r = await handle(
      new Request('https://shop.example/api/' + path, {
        method: data ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
          cookie,
          ...(bearer && { authorization: 'Bearer ' + bearer }),
        },
        body: data && JSON.stringify(data),
      }),
      env,
    )
    return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie') }
  }
  const password = secret()
  await saveUser(env.DB, 'test', null, { username: 'owner', password, role: 'owner' })
  const machine = () => ({ instance: uid(), holder: uid(), credential: secret() })
  const a = machine(),
    b = machine()
  const op = (m, action, generation, token = m.credential) =>
    call(
      'operational/' + action,
      {
        instance: m.instance,
        holder: m.holder,
        generation,
        ...(action === 'pair' && { credential: m.credential }),
      },
      token,
    )
  const manage = async (action, confirm = true) => {
    const { generation } = (await call('admin/server')).data
    return call('admin/server/' + action, { generation, confirm })
  }
  const status = async () => (await call('ordering')).data
  assert.equal((await call('admin/server/pair', { generation: 0 })).status, 401)
  cookie = (await call('admin/login', { username: 'owner', password })).cookie.split(';')[0]
  let generation
  await t.test('A · pareamento de uso único e primeira aquisição', async () => {
    assert.equal((await status()).active, false)
    const code = (await manage('pair')).data.code
    assert.equal((await op(a, 'pair', undefined, code)).status, 201)
    assert.equal((await op(b, 'pair', undefined, code)).status, 409)
    const result = await op(a, 'acquire')
    assert.equal(result.status, 200)
    generation = result.data.generation
    assert.equal((await op(a, 'acquire')).data.generation, generation)
    assert.equal((await status()).active, true)
  })
  await t.test('B · segunda identidade e segundo processo rejeitados', async () => {
    assert.equal((await op(b, 'acquire')).status, 401)
    assert.equal((await op({ ...a, holder: uid() }, 'acquire')).status, 409)
    assert.equal((await manage('pair')).status, 409)
  })
  await t.test('C · liberação normal preserva o catálogo e bloqueia pedido e comanda', async () => {
    assert.equal((await op(a, 'release', generation)).status, 200)
    assert.equal((await status()).active, false)
    assert.ok((await call('catalog')).data.products.length)
    assert.equal((await call('orders', {})).data.code, 'SERVER_OFFLINE')
    assert.equal((await one(env.DB, 'SELECT count(*) n FROM print_jobs')).n, 0)
  })
  await t.test('D · perda de conexão invalida o heartbeat e o lote em andamento', async () => {
    generation = (await op(a, 'acquire')).data.generation
    const old = fencedDatabase(env.DB, generation)
    const statement = old.prepare('UPDATE revision SET value=value+1')
    const before = await one(env.DB, 'SELECT value FROM revision')
    await run(env.DB, 'UPDATE operational_authority SET expires=0')
    assert.equal((await op(a, 'heartbeat', generation)).status, 409)
    assert.equal((await status()).active, false)
    assert.equal((await call('orders', {})).status, 503)
    assert.ok((await op(a, 'acquire')).data.generation > generation)
    await assert.rejects(old.batch([statement]))
    assert.deepEqual(await one(env.DB, 'SELECT value FROM revision'), before)
  })
  let printer, oldJob
  await t.test('E · transferência exige confirmação e autoriza a nova instância', async () => {
    printer = (await call('admin/agents', { name: 'Simulador' })).data.secret
    assert.equal((await call('admin/printing/test', { kind: 'test' })).status, 201)
    oldJob = (await call('agent/claim', {}, printer)).data.job
    assert.ok(oldJob)
    assert.equal((await manage('transfer', false)).status, 422)
    const code = (await manage('transfer')).data.code
    assert.equal((await status()).active, false)
    assert.equal((await op(b, 'pair', undefined, code)).status, 201)
    generation = (await op(b, 'acquire')).data.generation
    assert.ok(generation)
    const start = (job) =>
      call('agent/jobs/' + job.id + '/start', { leaseToken: job.leaseToken }, printer)
    assert.equal((await start(oldJob)).status, 409)
    const reclaimed = (await call('agent/claim', {}, printer)).data.job
    assert.equal(reclaimed.id, oldJob.id)
    assert.notEqual(reclaimed.leaseToken, oldJob.leaseToken)
    assert.equal((await start(reclaimed)).status, 200)
  })
  await t.test('F · servidor revogado não consegue retornar', async () => {
    for (const action of ['acquire', 'work', 'heartbeat', 'release'])
      assert.equal((await op(a, action, generation)).status, 401)
  })
  await t.test('G · aquisições simultâneas têm apenas um vencedor', async () => {
    assert.equal((await op(b, 'release', generation)).status, 200)
    const rival = { ...b, holder: uid() }
    const attempts = await Promise.all([op(b, 'acquire'), op(rival, 'acquire')])
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409])
    if (attempts[1].status === 200) b.holder = rival.holder
    generation = attempts.find((r) => r.status === 200).data.generation
  })
  await t.test('H · segredo incorreto é rejeitado', async () => {
    assert.equal((await op(b, 'work', generation, secret())).status, 401)
  })
  await t.test('J · autoridade reaberta conserva instalação, titular e versão', async () => {
    const before = (await call('admin/server')).data
    env.close()
    env = localEnv(dir)
    assert.deepEqual((await call('admin/server')).data, before)
    assert.equal((await op({ ...b, holder: uid() }, 'acquire')).status, 409)
    assert.equal((await op(b, 'heartbeat', generation)).status, 200)
  })
  await t.test('I · revogação e prazo do novo código', async () => {
    assert.equal((await manage('revoke')).status, 200)
    assert.equal((await op(b, 'work', generation)).status, 401)
    const code = (await manage('pair')).data.code
    await run(env.DB, 'UPDATE operational_authority SET pairUntil=0')
    assert.equal((await op(b, 'pair', undefined, code)).status, 409)
    assert.equal((await status()).enabled, false)
  })
})
