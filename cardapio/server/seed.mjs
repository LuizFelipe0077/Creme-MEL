import { readFile, writeFile } from 'node:fs/promises'
import ts from 'typescript'
import { productStatements } from './catalog.mjs'
const root = new URL('../', import.meta.url)
const js = async (name) =>
  ts.transpileModule(await readFile(new URL(name, root), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText
const asModule = (src) => 'data:text/javascript;base64,' + Buffer.from(src).toString('base64')
const types = asModule(await js('src/domain/types.ts'))
const source = (await js('src/data/catalog.ts')).replace(
  /(['"])\.\.\/domain\/types\1/g,
  JSON.stringify(types),
)
const { categories, catalog } = await import(asModule(source))
if (
  catalog.length !== 44 ||
  categories.length !== 11 ||
  new Set(catalog.map((p) => p.id)).size !== 44 ||
  !catalog.every((p) => p.variants.every((v) => Number.isInteger(v.cents) && v.cents > 0))
)
  throw Error('Catálogo inicial divergente da transcrição.')
const order = [
  'copos',
  'expresso',
  'confeitados',
  'tigelas',
  'barcas',
  'shakes',
  'especiais',
  'cafes',
  'sorvetes',
  'cremes',
  'mix',
]
const quote = (value) =>
  value == null
    ? 'NULL'
    : typeof value === 'number'
      ? String(value)
      : "'" + String(value).replaceAll("'", "''") + "'"
const sql = [],
  stamp = '2026-11-22T00:00:00.000Z'
const db = {
  prepare: (text) => ({
    bind: (...params) => {
      let i = 0
      return text.replace(/\?/g, () => quote(params[i++])) + ';'
    },
  }),
}
for (const c of categories) {
  sql.push(
    db
      .prepare('INSERT INTO categories(id,name,position,status,updatedAt) VALUES(?,?,?,?,?)')
      .bind(c.id, c.name, order.indexOf(c.id), 'active', stamp),
  )
}
for (const p of catalog) {
  const data = { ...p, status: 'active', imageUrl: '', imageAlt: '', gallery: [] }
  sql.push(...productStatements(db, data, p.id, p.slug, stamp))
}
const output =
  '-- Generated from src/data/catalog.ts. Apply only once through the migration ledger.\n' +
  sql.join('\n') +
  '\n'
const filename = new URL('server/migrations/0002_catalog.sql', root)
if (process.argv.includes('--check')) {
  if ((await readFile(filename, 'utf8')).replaceAll('\r\n', '\n') !== output)
    throw Error('Execute node server/seed.mjs para atualizar a migração.')
  console.log('Catálogo confirmado: 44 produtos, 11 categorias e todas as variantes/opções.')
} else {
  await writeFile(filename, output)
  console.log('Migração do catálogo gerada.')
}
