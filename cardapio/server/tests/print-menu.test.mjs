import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handle } from '../api.mjs'
import { saveUser } from '../auth.mjs'
import { activeFixture } from './active-fixture.mjs'
import { localEnv } from '../local-db.mjs'

test('cardápio impresso lê uma revisão atual do catálogo e exige proprietário', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-print-menu-'))
  const env = localEnv(dir)
  await activeFixture(env.DB)
  t.after(async () => { env.close(); await rm(dir, { recursive: true, force: true }) })
  const endpoint = 'admin/print-menu'
  let owner = ''
  async function request(path, method = 'GET', data, cookie = owner) {
    return handle(new Request('http://localhost/api/' + path, {
      method, headers: { cookie, origin: 'http://localhost', 'content-type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    }), env)
  }
  async function login(role) {
    const username = 'prova-' + role, password = crypto.randomUUID()
    await saveUser(env.DB, 'Teste', null, { username, password, role })
    const response = await request('admin/login', 'POST', { username, password })
    assert.equal(response.status, 200)
    return response.headers.get('set-cookie').split(';')[0]
  }
  async function write(path, method, data) {
    const response = await request(path, method, data)
    const result = await response.json()
    assert.ok(response.ok, JSON.stringify(result))
    return result
  }
  const snapshot = async () => {
    const response = await request(endpoint)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }
  const changes = async () => (await env.DB.prepare('SELECT total_changes() AS n').first()).n
  assert.equal((await request(endpoint)).status, 401)
  owner = await login('owner')
  const operator = await login('operator')
  assert.equal((await request(endpoint, 'GET', undefined, operator)).status, 403)
  const baseline = await changes()
  const first = await snapshot()
  for (const method of ['PUT', 'POST', 'PATCH', 'DELETE']) {
    assert.equal((await request(endpoint, method, {})).status, 404)
  }
  assert.equal(await changes(), baseline)
  assert.ok(first.products.length && first.categories.length && first.logo && first.brand)
  assert.ok(first.products.every(p => p.status === 'active' && first.categories.some(c => c.id === p.category)))
  assert.equal(first.settings, undefined)
  const {category} = await write('admin/categories', 'POST', { name: 'Sobremesas de teste' })
  const variants = [{ label: 'Taça', cents: 2245 }, { label: 'Grande', cents: 3119 }]
  const {product} = await write('admin/products', 'POST', {
    name: 'Taça de morango', category: category.id, variants,
    groups: [{ id: 'extras', label: 'Extras', min: 0, max: 1, options: [{ name: 'Morango', cents: 325 }] }],
  })
  const next = await snapshot()
  assert.ok(next.revision > first.revision)
  assert.deepEqual(next.products.find(p => p.id === product.id).variants, variants)
  assert.ok(next.categories.some(c => c.id === category.id))
  const revised = [{ label: 'Taça', cents: 2399 }]
  await write('admin/products/' + product.id, 'PATCH', { available: false, variants: revised })
  const edited = await snapshot()
  const current = edited.products.find(p => p.id === product.id)
  assert.ok(edited.revision > next.revision)
  assert.deepEqual(current.variants, revised)
  assert.equal(current.groups[0].options[0].cents, 325)
  assert.equal(current.available, false)
  await write('admin/categories/' + category.id, 'PATCH', { status: 'inactive' })
  const after = await snapshot()
  assert.ok(!after.categories.some(c => c.id === category.id))
  assert.ok(!after.products.some(p => p.id === product.id))
})
