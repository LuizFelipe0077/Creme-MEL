import { audit, body, digest, fail, guard, json, one, rateLimit, secret, stmt, z } from './common.mjs'

const clock = "CAST(unixepoch('now','subsec')*1000 AS INTEGER)"
const alive = `holder IS NOT NULL AND expires > ${clock}`
const identity = z.string().uuid()
const key = z.string().regex(/^[a-f0-9]{64}$/)
export const offlineNotice = {
  title: 'Cardápio disponível para consulta',
  message: 'Neste momento, os pedidos são realizados diretamente com nossa equipe.',
}

export async function currentLease(db) {
  return one(db, `SELECT generation, expires FROM operational_authority WHERE ${alive}`)
}
function unavailable() {
  fail(503, offlineNotice.message, 'SERVER_OFFLINE')
}
export async function requireLease(db) {
  return (await currentLease(db))?.generation ?? unavailable()
}

// The guard and all writes share one D1 batch. Expiry is checked by SQLite at commit time.
export const leaseGuard = (db, generation) =>
  guard(db, `EXISTS(SELECT 1 FROM operational_authority WHERE generation=? AND ${alive})`, generation)

export function fencedDatabase(db, generation) {
  const batch = async (statements) =>
    (await db.batch([leaseGuard(db, generation), ...statements])).slice(1)
  function wrap(raw, readOnly) {
    return {
      statement: raw,
      bind: (...args) => wrap(raw.bind(...args), readOnly),
      first: async () => (readOnly ? raw.first() : ((await batch([raw]))[0].results[0] ?? null)),
      all: async () => (readOnly ? raw.all() : (await batch([raw]))[0]),
      run: async () => (await batch([raw]))[0],
    }
  }
  return {
    cacheKey: db.cacheKey || db,
    prepare: (sql) => wrap(db.prepare(sql), /^\s*SELECT\b/i.test(sql)),
    batch: (statements) => batch(statements.map((s) => s.statement)),
  }
}

export async function manageServer(db, user, req, action) {
  if (user.role !== 'owner') fail(403, 'Acesso restrito ao proprietário.')
  if (req.method === 'GET' && !action)
    return json(
      await one(
        db,
        `SELECT installation, instance, generation, CASE WHEN ${alive} THEN 'ACTIVE'
      WHEN state='ACTIVE' OR (state='CONNECTING' AND pairUntil<=${clock}) THEN 'OFFLINE' ELSE state END state FROM operational_authority`,
      ),
    )
  if (req.method !== 'POST' || !['pair', 'transfer', 'revoke'].includes(action))
    fail(404, 'Ação desconhecida.')
  const data = z
    .object({ generation: z.number().int().nonnegative(), confirm: z.boolean().optional() })
    .parse(await body(req))
  if (action !== 'pair' && !data.confirm) fail(422, 'Confirme a alteração de servidor.')
  const code = action === 'revoke' ? null : secret()
  await db.batch([
    guard(
      db,
      'EXISTS(SELECT 1 FROM operational_authority WHERE generation=?' +
        (action === 'pair' ? ' AND instance IS NULL' : '') +
        ')',
      data.generation,
    ),
    stmt(
      db,
      `UPDATE operational_authority SET instance=NULL, credential=NULL, holder=NULL, expires=0,
      generation=generation+1, pairing=?, pairUntil=${clock}+300000, state=?`,
      code && (await digest(code)),
      code ? 'CONNECTING' : 'REVOKED',
    ),
    audit(db, user, 'server.' + action, 'installation'),
  ])
  return json(code ? { code, validForSeconds: 300 } : { ok: true })
}

export async function operate(env, req, action, ip) {
  const db = env.DB
  const duration =
    z.coerce
      .number()
      .int()
      .min(15)
      .max(300)
      .parse(env.LEASE_SECONDS ?? 60) * 1000
  const auth = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization') || '')
  if (!auth) fail(401, 'Credencial necessária.', 'DEVICE_AUTH')
  const hash = await digest(auth[1])
  const input = await body(req)
  if (action === 'pair') {
    await rateLimit(db, 'server-pair:' + (await digest(ip)), 15, 300)
    const { instance, credential } = z.object({ instance: identity, credential: key }).parse(input)
    const result = await db.batch([
      guard(
        db,
        `EXISTS(SELECT 1 FROM operational_authority WHERE instance IS NULL AND pairing=? AND pairUntil>${clock})`,
        hash,
      ),
      stmt(
        db,
        `UPDATE operational_authority SET instance=?, credential=?, pairing=NULL, pairUntil=NULL,
        generation=generation+1, state='DISCONNECTED' RETURNING installation`,
        instance,
        await digest(credential),
      ),
      audit(db, instance, 'server.paired', instance),
    ])
    return json(result[1].results[0], 201)
  }
  const request = z
    .object({ instance: identity, holder: identity, generation: z.number().int().positive().optional() })
    .parse(input)
  const { instance, holder, generation } = request
  if (
    !(await one(
      db,
      'SELECT 1 FROM operational_authority WHERE instance=? AND credential=?',
      instance,
      hash,
    ))
  )
    fail(401, 'Credencial operacional inválida ou revogada.', 'DEVICE_AUTH')
  if (action === 'health')
    return json({
      active: !!(await one(
        db,
        `SELECT 1 FROM operational_authority WHERE instance=? AND credential=? AND ${alive}`,
        instance,
        hash,
      )),
    })
  if (action === 'work' && generation) {
    if (
      !(await one(
        db,
        `SELECT 1 FROM operational_authority WHERE instance=? AND credential=? AND holder=? AND generation=? AND ${alive}`,
        instance,
        hash,
        holder,
        generation,
      ))
    )
      fail(409, 'Reserva expirada.', 'LEASE_LOST')
    const { finalizeDueOrders } = await import('./orders.mjs')
    await finalizeDueOrders(fencedDatabase(db, generation))
    return json({ ok: true })
  }
  let row
  if (action === 'acquire') {
    row = await one(
      db,
      `UPDATE operational_authority SET holder=?, expires=${clock}+?, state='ACTIVE',
      generation=generation+CASE WHEN holder=? AND expires>${clock} THEN 0 ELSE 1 END
      WHERE instance=? AND credential=? AND (holder=? OR holder IS NULL OR expires<=${clock}) RETURNING generation`,
      holder,
      duration,
      holder,
      instance,
      hash,
      holder,
    )
  } else if (['heartbeat', 'release'].includes(action) && generation) {
    const update =
      action === 'release' ? "holder=NULL, expires=0, state='DISCONNECTED'" : `expires=${clock}+?`
    row = await one(
      db,
      `UPDATE operational_authority SET ${update} WHERE instance=? AND credential=?
      AND holder=? AND generation=? AND ${alive} RETURNING generation`,
      ...(action === 'release' ? [] : [duration]),
      instance,
      hash,
      holder,
      generation,
    )
  } else fail(404, 'Operação de servidor desconhecida.')
  if (!row) fail(409, 'Reserva indisponível ou expirada.', 'LEASE_LOST')
  return json({ generation: row.generation, heartbeatMs: Math.floor(duration / 4) })
}
