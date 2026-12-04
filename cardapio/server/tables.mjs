import {
  z,
  clean,
  name,
  statusSchema,
  stmt,
  all,
  one,
  guard,
  audit,
  uid,
  secret,
  now,
  fail,
  required,
  publicTable,
} from './common.mjs'
const tableInput = z.object({
  number: z.number().int().min(1).max(9999),
  name: name(100).optional(),
  note: clean(300).default(''),
  status: statusSchema.default('active'),
})
export async function saveTable(db, user, id, data) {
  const old = id ? required(await one(db, 'SELECT * FROM dining_tables WHERE id=?', id)) : null
  const t = tableInput.parse({ ...old, ...data }),
    key = id || uid(),
    label = t.name || 'Mesa ' + String(t.number).padStart(2, '0')
  await db.batch([
    stmt(
      db,
      'INSERT INTO dining_tables VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET number=excluded.number,name=excluded.name,note=excluded.note,status=excluded.status',
      key,
      t.number,
      label,
      t.note,
      t.status,
      old?.token || secret(),
      old?.createdAt || now(),
    ),
    audit(db, user, old ? 'table.update' : 'table.create', key),
  ])
  return one(db, 'SELECT * FROM dining_tables WHERE id=?', key)
}
export async function batchTables(db, user, data) {
  const { start, count } = z
    .object({ start: z.number().int().min(1).max(9999), count: z.number().int().min(1).max(100) })
    .parse(data)
  if (start + count > 10000) fail(422, 'A numeração precisa ser menor que 10000.')
  const createdAt = now(),
    rows = Array.from({ length: count }, (_, i) => ({
      id: uid(),
      number: start + i,
      name: 'Mesa ' + String(start + i).padStart(2, '0'),
      note: '',
      status: 'active',
      token: secret(),
      createdAt,
    }))
  await db.batch([
    stmt(
      db,
      "INSERT INTO dining_tables SELECT json_extract(value,'$.id'),json_extract(value,'$.number'),json_extract(value,'$.name'),'','active',json_extract(value,'$.token'),? FROM json_each(?)",
      createdAt,
      JSON.stringify(rows),
    ),
    audit(db, user, 'table.batch', start + '-' + (start + count - 1)),
  ])
  return rows
}
export async function rotateTable(db, user, id) {
  required(await one(db, 'SELECT id FROM dining_tables WHERE id=?', id))
  await db.batch([
    stmt(db, 'UPDATE dining_tables SET token=? WHERE id=?', secret(), id),
    audit(db, user, 'table.rotate', id),
  ])
  return one(db, 'SELECT * FROM dining_tables WHERE id=?', id)
}
export async function activeTable(db, token) {
  const table = await one(
    db,
    "SELECT id,number,name FROM dining_tables WHERE token=? AND status='active'",
    token,
  )
  if (!table) fail(404, 'Esta mesa não está disponível para pedidos no momento.', 'TABLE_UNAVAILABLE')
  return table
}
