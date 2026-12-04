import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { mkdir, readFile, writeFile, unlink, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
export const root = fileURLToPath(new URL('../', import.meta.url))
export const dataDir = () => resolve(process.env.CREME_DATA_DIR || join(root, '.creme-data'))
export function localEnv(directory = dataDir()) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const sqlite = new DatabaseSync(join(directory, 'store.sqlite'))
  sqlite.exec(
    'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS local_migrations(name TEXT PRIMARY KEY,appliedAt TEXT NOT NULL);',
  )
  const folder = fileURLToPath(new URL('./migrations/', import.meta.url))
  for (const filename of readdirSync(folder)
    .filter((n) => /^\d+_[a-z_]+\.sql$/.test(n))
    .sort()) {
    sqlite.exec('BEGIN IMMEDIATE')
    try {
      if (!sqlite.prepare('SELECT 1 FROM local_migrations WHERE name=?').get(filename)) {
        sqlite.exec(readFileSync(join(folder, filename), 'utf8'))
        sqlite
          .prepare('INSERT INTO local_migrations VALUES(?,?)')
          .run(filename, new Date().toISOString())
      }
      sqlite.exec('COMMIT')
    } catch (e) {
      sqlite.exec('ROLLBACK')
      throw e
    }
  }
  function prepare(query, params = []) {
    const compiled = sqlite.prepare(query)
    return {
      bind: (...p) => prepare(query, p),
      first: async () => compiled.get(...params) || null,
      all: async () => ({ results: compiled.all(...params) }),
      run: async () => ({ meta: compiled.run(...params) }),
      execute: () => ({ results: compiled.all(...params) }),
    }
  }
  const DB = {
    prepare,
    batch: async (statements) => {
      sqlite.exec('BEGIN IMMEDIATE')
      try {
        const r = statements.map((s) => s.execute())
        sqlite.exec('COMMIT')
        return r
      } catch (e) {
        sqlite.exec('ROLLBACK')
        throw e
      }
    },
  }
  const objects = join(directory, 'objects')
  function keyPath(id) {
    if (!/^[\da-f-]{36}$/.test(id)) throw Error('Objeto inválido.')
    return join(objects, id)
  }
  const IMAGES = {
    put: async (id, data) => {
      await mkdir(objects, { recursive: true, mode: 0o700 })
      await writeFile(keyPath(id), data, { flag: 'wx', mode: 0o600 })
    },
    get: async (id) => {
      try {
        return { body: await readFile(keyPath(id)) }
      } catch (e) {
        if (e.code === 'ENOENT') return null
        throw e
      }
    },
    delete: async (id) => unlink(keyPath(id)),
  }
  async function hasBundledImage(path) {
    if(!/^\/images\/[\w-]+\.(?:webp|png|jpe?g)$/.test(path)) return false
    const filename = path.slice(1)
    return (await stat(join(root,'public',filename)).catch(()=>null))?.isFile()===true
  }
  return { DB, IMAGES, hasBundledImage, close: () => sqlite.close() }
}
