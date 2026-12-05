import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { encode } from 'fast-png'
import { localEnv } from '../local-db.mjs'
import { one, run } from '../common.mjs'
import { collectUnusedImages, media, upload } from '../images.mjs'

const hour = 3600000
const createRequest = () => {
  const form = new FormData()
  form.set('file', new Blob([encode({
    width: 2, height: 2, channels: 4, data: new Uint8Array(16).fill(180),
  })], { type: 'image/png' }), 'foto.png')
  return new Request('https://loja.example/api/admin/uploads', { method: 'POST', body: form })
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'creme-media-gc-'))
  const env = localEnv(dir)
  t.after(async () => { env.close(); await rm(dir, { recursive: true, force: true }) })
  const objects = new Map()
  env.IMAGES = {
    async put(id, bytes, { customMetadata }) {
      if (objects.has(id)) return null
      objects.set(id, { customMetadata, body: bytes })
      return { id }
    },
    async head(id) { return objects.get(id) ?? null },
    async get(id) { return objects.get(id) ?? null },
    async delete(id) { objects.delete(id) },
  }
  env.MEDIA_CLEANUP = '1'
  return { env, objects }
}

test('a coleta protege todas as referências, recomeça o prazo e preserva o acervo anterior', async t => {
  const { env, objects } = await fixture(t)
  const db = env.DB
  const { url } = await upload(env, createRequest(), 'qa')
  const newer = (await upload(env, createRequest(), 'qa')).url
  const id = url.slice(11)
  const legacyId = crypto.randomUUID()
  await run(db, 'INSERT INTO assets VALUES(?,?,?,?,?,?)', legacyId, 'image/png', 10, 1, 1, '2020-01-01T00:00:00.000Z')
  objects.set(legacyId, { body: new Uint8Array(10) })
  const product = 'kitkat-com-ovomaltine'
  const productImage = (position, path) => run(db,
    "INSERT INTO product_images VALUES(?,?,?,'') ON CONFLICT(productId,position) DO UPDATE SET url=excluded.url",
    product, position, path)
  const setting = (path, value) => run(db, 'UPDATE settings SET data=json_set(data,?,json(?)) WHERE id=1', path, JSON.stringify(value))
  const gallery = frames => run(db, 'UPDATE products SET imageFrames=? WHERE id=?', JSON.stringify({ gallery: frames }), product)
  const category = path => run(db, "UPDATE categories SET imageUrl=? WHERE id='copos'", path)
  const removeOneReference = [
    [() => productImage(0, url), () => productImage(0, newer)],
    [() => productImage(1, url), () => productImage(1, '/images/kitkat.webp')],
    [() => category(url), () => category(newer)],
    [() => setting('$.logoUrl', url), () => setting('$.logoUrl', '/images/logo-horizontal.webp')],
    [() => setting('$.featuredAppearance', { imageUrl: url }), () => setting('$.featuredAppearance', { imageUrl: newer })],
    [() => setting('$.homeBanners', [{ image: url, mobileImage: url }]), () => setting('$.homeBanners', [{ image: newer, mobileImage: url }])],
    [() => gallery({ [url]: { zoom: 50 } }), () => gallery({})],
  ]
  for (const [attach] of removeOneReference) await attach()
  assert.equal((await one(db, 'SELECT unreferencedSince FROM asset_lifecycle WHERE id=?', id)).unreferencedSince, null)
  for (const [, detach] of removeOneReference) await detach()
  const later = Date.now() + 74 * hour
  assert.equal((await collectUnusedImages(env, later)).removed, 0)
  assert.ok(objects.has(id)) // O banner mobile ainda usa a foto.
  await setting('$.homeBanners', [{ image: newer, mobileImage: '/images/kitkat.webp' }])
  assert.equal((await collectUnusedImages(env, later - 4 * hour)).removed, 0)
  await productImage(1, url)
  assert.equal((await one(db, 'SELECT unreferencedSince FROM asset_lifecycle WHERE id=?', id)).unreferencedSince, null)
  await productImage(1, '/images/kitkat.webp')
  assert.equal((await collectUnusedImages({ ...env, MEDIA_CLEANUP: '0' }, later)), undefined)
  assert.equal((await collectUnusedImages(env, later)).removed, 1)
  assert.equal((await collectUnusedImages(env, later)).removed, 0)
  assert.ok(objects.has(legacyId))
  assert.ok(objects.has(newer.slice(11)))
  assert.equal(await one(db, 'SELECT id FROM assets WHERE id=?', id), null)
  await assert.rejects(productImage(0, url), /image_reference_unavailable/)
  assert.equal((await one(db, 'SELECT url FROM product_images WHERE productId=? AND position=0', product)).url, newer)
  const current = await media(env, newer.slice(11))
  assert.match(current.headers.get('Cache-Control'), /immutable/)
})

test('sweep bloqueia vinculação concorrente, repete falhas e protege chaves com dono divergente', async t => {
  const { env, objects } = await fixture(t)
  const { url } = await upload(env, createRequest(), 'qa')
  const id = url.slice(11)
  const foreign = (await upload(env, createRequest(), 'qa')).url.slice(11)
  objects.get(foreign).customMetadata.owner = 'unrelated'
  const later = Date.now() + 74 * hour
  const remove = env.IMAGES.delete
  let signal, release
  const deleting = new Promise(resolve => { signal = resolve })
  const gate = new Promise(resolve => { release = resolve })
  env.IMAGES.delete = async () => { signal(); await gate; throw Error('R2 indisponível') }
  const sweeping = collectUnusedImages(env, later)
  await deleting
  try {
    await assert.rejects(run(env.DB, "UPDATE categories SET imageUrl=? WHERE id='copos'", url), /image_reference_unavailable/)
  } finally {
    release()
  }
  assert.deepEqual(await sweeping, { removed: 0, retry: 1, protected: 1 })
  assert.ok(objects.has(id))
  env.IMAGES.delete = remove
  assert.equal((await collectUnusedImages(env, later + hour)).removed, 1)
  assert.ok(objects.has(foreign))
})

test('falhas entre D1 e R2 deixam o upload rastreável sem trocar a foto vigente', async t => {
  const { env, objects } = await fixture(t)
  const db = env.DB
  const original = env.IMAGES.put
  await assert.rejects(upload({ ...env, DB: {
    ...db, prepare(sql) {
      if (sql.startsWith('INSERT INTO asset_lifecycle')) throw Error('D1 indisponível')
      return db.prepare(sql)
    },
  } }, createRequest(), 'qa'), /D1 indisponível/)
  assert.equal(objects.size, 0)
  env.IMAGES.put = async (...args) => { await original(...args); throw Error('R2 indisponível') }
  await assert.rejects(upload(env, createRequest(), 'qa'), /R2 indisponível/)
  env.IMAGES.put = original
  await assert.rejects(upload({ ...env, DB: {
    ...db, async batch() { throw Error('confirmação D1 falhou') },
  } }, createRequest(), 'qa'), /confirmação D1 falhou/)
  assert.equal(objects.size, 2)
  assert.equal((await one(db, 'SELECT count(*) AS count FROM assets')).count, 0)
  const before = (await one(db, "SELECT imageUrl FROM categories WHERE id='copos'")).imageUrl
  assert.equal((await collectUnusedImages(env, Date.now() + 74 * hour)).removed, 2)
  assert.equal(objects.size, 0)
  assert.equal((await one(db, "SELECT imageUrl FROM categories WHERE id='copos'")).imageUrl, before)
})
