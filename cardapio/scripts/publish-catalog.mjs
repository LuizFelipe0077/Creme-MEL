// Export only the public API projection. Media files are immutable and the manifest is replaced last.
import sharp from 'sharp'
import { DatabaseSync } from 'node:sqlite'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { publicCatalog } from '../server/catalog.mjs'

const source = process.env.CREME_CATALOG_ORIGIN
const directory = resolve(process.env.CREME_DATA_DIR || '.creme-data')
const target = resolve('public/catalog')
const db = source ? null : new DatabaseSync(join(directory, 'store.sqlite'), { readOnly: true })
async function remote(path) {
  const origin = new URL(source)
  if (
    origin.protocol !== 'https:' ||
    origin.username ||
    origin.password ||
    origin.href !== origin.origin + '/'
  )
    throw Error('Informe somente a origem HTTPS pública do catálogo.')
  const response = await fetch(new URL(path, origin), {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('Falha ao ler o catálogo ou sua mídia.')
  return response
}
try {
  if (db) db.exec('BEGIN')
  const catalog = db
    ? await publicCatalog({
        prepare(sql) {
          const query = db.prepare(sql)
          return { first: () => query.get(), all: () => ({ results: query.all() }) }
        },
        batch: (statements) => statements.map((s) => s.all()),
      })
    : await (await remote('/api/catalog')).json()
  if (
    !Array.isArray(catalog.products) ||
    !Array.isArray(catalog.categories) ||
    !Array.isArray(catalog.banners) ||
    !catalog.settings
  )
    throw Error('Resposta de catálogo inválida.')
  let json = JSON.stringify(catalog)
  const ids = [
    ...new Set([...json.matchAll(/"\/api\/media\/([a-f0-9-]{36})"/g)].map((match) => match[1])),
  ]
  await mkdir(target, { recursive: true })
  for (const id of ids) {
    const file = db
      ? await readFile(join(directory, 'objects', id))
      : Buffer.from(await (await remote('/api/media/' + id)).arrayBuffer())
    const ext = file.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      ? 'png'
      : file[0] === 255 && file[1] === 216
        ? 'jpg'
        : null
    if (!ext) throw Error('Formato de mídia inválido.')
    const compressed = ext === 'png' ? await sharp(file).webp({ lossless: true }).toBuffer() : file
    const useWebp = compressed.length < file.length
    const bytes = useWebp ? compressed : file
    const name = createHash('sha256').update(bytes).digest('hex') + '.' + (useWebp ? 'webp' : ext)
    await writeFile(join(target, name), bytes, { flag: 'wx' }).catch((e) => {
      if (e.code !== 'EEXIST') throw e
    })
    json = json.replaceAll('"/api/media/' + id + '"', '"/catalog/' + name + '"')
  }
  const manifest = resolve('src/data/published-catalog.json')
  const temporary = manifest + '.' + randomUUID() + '.tmp'
  await writeFile(temporary, json + '\n', { flag: 'wx' })
  await rename(temporary, manifest)
  console.log(
    'Catálogo publicado localmente: %d produtos, %d categorias, %d mídias.',
    catalog.products.length,
    catalog.categories.length,
    ids.length,
  )
} finally {
  db?.close()
}
