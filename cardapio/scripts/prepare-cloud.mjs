import { DatabaseSync } from 'node:sqlite'
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, relative, isAbsolute, sep } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { localEnv, dataDir } from '../server/local-db.mjs'
import { exportBackup, restoreBackup } from './backup.mjs'

const identifier = (value) => '"' + value.replaceAll('"', '""') + '"'
const literal = (value) =>
  value === null
    ? 'NULL'
    : typeof value === 'number'
      ? String(value)
      : "'" + String(value).replaceAll("'", "''") + "'"

// The output targets an empty staging D1. Every CREATE TABLE is deliberately non-idempotent.
export async function prepareCloud(source, target) {
  await mkdir(target, { mode: 0o700 })
  const backup = join(target, 'backup')
  const staging = join(target, 'staging')
  await exportBackup(source, backup)
  await restoreBackup(backup, staging, { migration: true })
  localEnv(staging).close()
  const db = new DatabaseSync(join(staging, 'store.sqlite'), { readOnly: true })
  const check = new DatabaseSync(':memory:')
  try {
    const schema = db
      .prepare(
        "SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name<>'local_migrations' ORDER BY rowid",
      )
      .all()
    const tables = schema.filter((s) => s.type === 'table')
    const sql = ['PRAGMA defer_foreign_keys=ON;', ...tables.map((s) => s.sql + ';')]
    sql.push(
      'CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);',
    )
    for (const { name, appliedAt } of db.prepare('SELECT * FROM local_migrations ORDER BY name').all())
      sql.push(
        'INSERT INTO d1_migrations(name,applied_at) VALUES(' +
          literal(name) +
          ',' +
          literal(appliedAt) +
          ');',
      )
    for (const { name } of tables) {
      const table = identifier(name)
      for (const row of db.prepare('SELECT * FROM ' + table).iterate()) {
        sql.push(
          'INSERT INTO ' +
            table +
            '(' +
            Object.keys(row).map(identifier).join(',') +
            ') VALUES(' +
            Object.values(row).map(literal).join(',') +
            ');',
        )
      }
    }
    for (const { name, seq } of db.prepare('SELECT name,seq FROM sqlite_sequence').all()) {
      sql.push('UPDATE sqlite_sequence SET seq=' + seq + ' WHERE name=' + literal(name) + ';')
      sql.push(
        'INSERT INTO sqlite_sequence(name,seq) SELECT ' +
          literal(name) +
          ',' +
          seq +
          ' WHERE NOT EXISTS(SELECT 1 FROM sqlite_sequence WHERE name=' +
          literal(name) +
          ');',
      )
    }
    sql.push(...schema.filter((s) => s.type !== 'table').map((s) => s.sql + ';'))
    const dump = sql.join('\n') + '\n'
    check.exec('PRAGMA foreign_keys=ON; BEGIN;\n' + dump + 'COMMIT;')
    for (const { name } of tables) {
      const query = 'SELECT count(*) n FROM ' + identifier(name)
      if (check.prepare(query).get().n !== db.prepare(query).get().n)
        throw Error('Contagem divergente na cópia.')
    }
    if (
      check.prepare('PRAGMA foreign_key_check').all().length ||
      check.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok'
    )
      throw Error('Falha de integridade na cópia de homologação.')
    await writeFile(join(target, 'cloud-import.sql'), dump, { flag: 'wx', mode: 0o600 })
    await chmod(join(target, 'cloud-import.sql'), 0o600)
  } finally {
    db.close()
    check.close()
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const destination = process.argv[2]
  if (!destination) throw Error('Informe um novo diretório privado de staging fora do repositório.')
  const target = resolve(destination)
  const repo = new URL('../../', import.meta.url)
  const subpath = relative(fileURLToPath(repo), target)
  if (!subpath.startsWith('..' + sep) && !isAbsolute(subpath))
    throw Error('Use um diretório fora do repositório.')
  await prepareCloud(dataDir(), target)
  console.log(
    'Cópia privada preparada e conferida. O SQL e os objetos estão prontos para o ambiente de homologação.',
  )
}
