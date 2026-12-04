import {
  z,
  all,
  one,
  run,
  stmt,
  digest,
  fail,
  json,
  rateLimit,
  required,
  secret,
  settings,
  uid,
} from './common.mjs'
import { activeTable } from './tables.mjs'
import { last24HoursStart } from './calendar.mjs'
import { hydrate, publicOrder, ordersWithReads } from './orders.mjs'

function cookieName(req) {
  const url = new URL(req.url)
  if (url.protocol === 'https:') return '__Host-cm_guest'
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return 'cm_guest'
  fail(403, 'Use uma conexão HTTPS para os pedidos da mesa.')
}

export function guestCookie(req, token, expires) {
  const name = cookieName(req)
  return (
    name +
    '=' +
    token +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    Math.max(0, Math.ceil((expires - Date.now()) / 1000)) +
    (name.startsWith('__Host-') ? '; Secure' : '')
  )
}

export async function readGuest(db, req) {
  const prefix = cookieName(req) + '='
  const field = (req.headers.get('cookie') || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith(prefix))
  const token = field?.slice(prefix.length)
  const session =
    token && /^[a-f0-9]{64}$/.test(token)
      ? await one(
          db,
          'SELECT id, expires, lastOrderAt FROM guest_sessions WHERE tokenHash=? AND expires>?',
          await digest(token),
          Date.now(),
        )
      : null
  return { token, session }
}

export async function startGuest(db, req, ip) {
  const { session } = await readGuest(db, req)
  if (session) return json({ ok: true, serverTime: Date.now() })
  await rateLimit(db, 'guest-start:' + (await digest(ip)), 240, 60)
  const token = secret(),
    time = Date.now(),
    expires = time + (await settings(db)).guestHistoryHours * 3600000
  await run(
    db,
    'INSERT INTO guest_sessions(id,tokenHash,createdAt,expires) VALUES(?,?,?,?)',
    uid(),
    await digest(token),
    time,
    expires,
  )
  return json({ ok: true, serverTime: time }, 201, { 'Set-Cookie': guestCookie(req, token, expires) })
}

export async function guestOrderTable(db, req) {
  const token = req.headers.get('x-table-token')
  if (!token || !/^[a-f0-9]{64}$/.test(token))
    fail(404, 'Esta mesa não está disponível para pedidos no momento.', 'TABLE_UNAVAILABLE')
  return activeTable(db, token)
}

export async function history(db, req, id, ip) {
  const table = await guestOrderTable(db, req)
  const { session, token } = await readGuest(db, req)
  await rateLimit(db, 'guest-history:' + (session?.id || (await digest(ip))), session ? 120 : 600, 60)
  if (!session) {
    const headers = token ? { 'Set-Cookie': guestCookie(req, '', 0) } : {}
    if (id) return json({ error: 'Pedido não encontrado.', code: 'NOT_FOUND' }, 404, headers)
    return json({ state: token ? 'expired' : 'empty', orders: [], next: null }, 200, headers)
  }
  const before = new URL(req.url).searchParams.get('before')
  if (before !== null && !/^[1-9]\d{0,14}$/.test(before)) fail(400, 'Página inválida.')
  const rows = await all(
    db,
    ordersWithReads + ' JOIN guest_sessions g ON g.id=o.guestId WHERE g.id=? AND g.expires>? AND o.tableId=? AND o.createdAt>? ' +
      (id ? 'AND o.id=?' : 'AND o.number<? ORDER BY o.number DESC LIMIT 21'),
    session.id,
    Date.now(),
    table.id,
    last24HoursStart(),
    id || Number(before || Number.MAX_SAFE_INTEGER),
  )
  if (id) required(rows[0])
  const orders = (await hydrate(db, rows.slice(0, 20))).map(publicOrder)
  return json(
    id
      ? { order: orders[0] }
      : {
          state: 'active',
          orders,
          expires: session.expires,
          next: rows.length > 20 ? rows[19].number : null,
        },
  )
}

// Acknowledge exactly the versions delivered to the open history, including across tabs.
export async function readUpdates(db, req, entries) {
  const table = await guestOrderTable(db, req)
  const seen = z.array(z.object({ id: z.string().uuid(), version: z.number().int().positive() })).min(1).max(100).parse(entries)
  const { session } = await readGuest(db, req)
  if (session) await run(db, `
    UPDATE order_reads AS r SET readVersion=version
    WHERE (orderId,version) IN (
      SELECT o.id,json_extract(e.value,'$.version') FROM orders o JOIN guest_sessions g ON g.id=o.guestId
      JOIN json_each(?) e ON o.id=json_extract(e.value,'$.id')
      WHERE g.id=? AND g.expires>? AND o.tableId=? AND o.createdAt>?
    ) AND readVersion<version`, JSON.stringify(seen), session.id, Date.now(), table.id, last24HoursStart())
  return json({ ok: true })
}
export async function orderUpdates(db, req) {
  const table = await guestOrderTable(db, req)
  const { session } = await readGuest(db, req)
  if (!session) return json({ unread: 0, watching: false, expires: null })
  const preparingId = new URL(req.url).searchParams.get('preparing') || ''
  const time = Date.now()
  const cutoff = last24HoursStart()
  const [summary, latest] = await db.batch([
    stmt(db, `
      SELECT count(CASE WHEN r.readVersion<r.version THEN 1 END) AS unread,
             count(CASE WHEN o.status='em_preparacao' THEN 1 END) AS preparing,
             max(CASE WHEN o.id=? AND o.status='em_preparacao' THEN 1 ELSE 0 END) AS preparingActive
      FROM orders o JOIN order_reads r ON r.orderId=o.id JOIN guest_sessions g ON g.id=o.guestId
      WHERE g.id=? AND g.expires>? AND o.tableId=? AND o.createdAt>?`, preparingId, session.id, time, table.id, cutoff),
    stmt(db, `
      SELECT o.id,coalesce(o.displayNumber,o.number) AS number,o.status,o.tableName,o.fulfillmentMode,r.version,
             r.readVersion<r.version AS unread, o.cancellationReasonPublic IS NOT NULL AS hasReason
      FROM orders o JOIN order_reads r ON r.orderId=o.id JOIN guest_sessions g ON g.id=o.guestId
      WHERE g.id=? AND g.expires>? AND o.tableId=? AND o.createdAt>? AND o.status IN ('finalizado','cancelado')
      ORDER BY coalesce(o.finalizedAt,o.cancelledAt,o.createdAt) DESC,o.number DESC LIMIT 1`, session.id, time, table.id, cutoff),
  ])
  const row = summary.results[0]
  return json({
    unread: row.unread,
    watching: !!(row.preparing || row.unread),
    expires: session.expires,
    preparingActive: !!row.preparingActive,
    notification: latest.results[0]?.unread ? latest.results[0] : null,
  })
}

export function cleanGuests(db) {
  const time = Date.now()
  return db.batch([
    stmt(
      db,
      'DELETE FROM guest_sessions WHERE id IN (SELECT id FROM guest_sessions WHERE expires<=? ORDER BY expires LIMIT 1000)',
      time,
    ),
    stmt(
      db,
      'DELETE FROM limits WHERE key IN (SELECT key FROM limits WHERE expires<=? ORDER BY expires LIMIT 2000)',
      time,
    ),
  ])
}
