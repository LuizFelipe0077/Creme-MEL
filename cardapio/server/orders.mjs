import {
  z,
  clean,
  all,
  one,
  stmt,
  guard,
  audit,
  uid,
  secret,
  now,
  fail,
  required,
  digest,
  sortedKeys,
  rateLimit,
  settings,
} from './common.mjs'
import { readCatalog } from './catalog.mjs'
import { activeTable } from './tables.mjs'
import { last24HoursStart } from './calendar.mjs'
import { leaseGuard, requireLease } from './authority.mjs'
import { availability } from './availability.mjs'

export const ordersWithReads = 'SELECT o.*, r.version, r.readVersion FROM orders o JOIN order_reads r ON r.orderId=o.id'
const lineSchema = z.object({
  productId: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(99),
  variant: z.string().max(80),
  choices: z.record(z.string().max(40), z.array(z.string().max(100)).max(70)).default({}),
  note: clean(500).default(''),
  expectedUnitCents: z.number().int().min(0).max(999999999),
})
const orderSchema = z.object({
  tableToken: z.string().regex(/^[a-f0-9]{64}$/),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{12,128}$/),
  lines: z.array(lineSchema).min(1).max(40),
  note: clean(500).default(''),
})
export function priceLine(catalog, line) {
  const p = catalog.products.find((p) => p.id === line.productId),
    cat = catalog.categories.find((c) => c.id === p?.category)
  if (!p || !cat || p.status !== 'active' || cat.status !== 'active' || !p.available)
    fail(409, 'Um produto ficou indisponível. Revise o carrinho.', 'UNAVAILABLE')
  const v = p.variants.find((v) => v.label === line.variant)
  if (!v) fail(409, 'O tamanho selecionado mudou. Revise o pedido.', 'VARIANT_CHANGED')
  if (
    line.quantity < p.minQuantity ||
    line.quantity > Math.min(p.maxQuantity, catalog.settings.maxQuantity)
  )
    fail(422, 'Quantidade inválida para ' + p.name + '.')
  if (line.note.length > catalog.settings.maxNote) fail(422, 'Observação muito longa.')
  if (Object.keys(line.choices).some((k) => !p.groups.some((g) => g.id === k)))
    fail(422, 'Há um grupo de opções inválido.')
  const options = [],
    choices = {}
  let unitCents = v.cents
  for (const group of p.groups) {
    const selected = line.choices[group.id] || []
    if (
      selected.length < group.min ||
      selected.length > group.max ||
      new Set(selected).size !== selected.length
    )
      fail(422, 'Revise as escolhas em ' + group.label + '.')
    for (const n of selected) {
      const o = group.options.find((o) => o.name === n)
      if (!o) fail(422, 'Opção indisponível em ' + group.label + '.')
      options.push({ groupId: group.id, groupLabel: group.label, name: o.name, cents: o.cents })
      unitCents += o.cents
    }
    if (selected.length) choices[group.id] = selected
  }
  if (line.expectedUnitCents !== unitCents)
    fail(409, 'O preço mudou. Atualize o cardápio e confira o novo total.', 'PRICE_CHANGED')
  return {
    id: uid(),
    productId: p.id,
    name: p.name,
    description: p.description,
    category: p.category,
    categoryName: cat.name,
    variant: v.label,
    quantity: line.quantity,
    unitCents,
    totalCents: unitCents * line.quantity,
    note: line.note,
    choices,
    options,
  }
}
export async function hydrate(db, rows, { categoryFallback = false } = {}) {
  if (!rows.length) return []
  const ids = JSON.stringify(rows.map((o) => o.id))
  const results = await db.batch([
    stmt(
      db,
      categoryFallback
        ? `SELECT i.*, c.name AS fallbackCategoryName FROM order_items i
           JOIN orders o ON o.id=i.orderId
           LEFT JOIN products p ON p.id=i.productId AND trim(i.category)='' AND p.updatedAt<=o.createdAt
           LEFT JOIN categories c ON trim(i.categoryName)='' AND c.id=coalesce(nullif(trim(i.category),''),p.category)
           WHERE i.orderId IN (SELECT value FROM json_each(?)) ORDER BY i.position`
        : 'SELECT * FROM order_items WHERE orderId IN (SELECT value FROM json_each(?)) ORDER BY position',
      ids,
    ),
    stmt(
      db,
      'SELECT o.* FROM order_options o JOIN order_items i ON i.id=o.itemId WHERE i.orderId IN (SELECT value FROM json_each(?)) ORDER BY o.rowid',
      ids,
    ),
    stmt(
      db,
      'SELECT * FROM order_history WHERE orderId IN (SELECT value FROM json_each(?)) ORDER BY id',
      ids,
    ),
    stmt(
      db,
      'SELECT orderId,status FROM print_jobs WHERE orderId IN (SELECT value FROM json_each(?)) ORDER BY createdAt,rowid',
      ids,
    ),
  ])
  const orders = rows.map((o) => ({
      id: o.id,
      number: o.displayNumber ?? o.number,
      sequence: o.number,
      table: { id: o.tableId, name: o.tableName, number: o.tableNumber },
      createdAt: o.createdAt,
      note: o.note,
      total: o.total,
      status: o.status,
      fulfillmentMode: o.fulfillmentMode,
      cancellationReasonPublic: o.cancellationReasonPublic,
      cancelledAt: o.cancelledAt,
      finalizedAt: o.finalizedAt,
      version: o.version,
      unread: o.readVersion < o.version,
      items: [],
      history: [],
      printStatus: null,
    })),
    byOrder = new Map(orders.map((o) => [o.id, o])),
    byItem = new Map()
  for (const row of results[0].results) {
    const { fallbackCategoryName, ...item } = row
    if (fallbackCategoryName) item.categoryName = fallbackCategoryName
    const i = { ...item, choices: Object.create(null), choiceLabels: Object.create(null) }
    byOrder.get(row.orderId).items.push(i)
    byItem.set(i.id, i)
  }
  for (const o of results[1].results) {
    const i = byItem.get(o.itemId)
    ;(i.choices[o.groupId] ??= []).push(o.name)
    if (o.groupLabel) i.choiceLabels[o.groupId] = o.groupLabel
  }
  for (const h of results[2].results)
    byOrder
      .get(h.orderId)
      .history.push({ status: h.status, reason: h.reason, actor: h.actor, createdAt: h.createdAt })
  for (const j of results[3].results) byOrder.get(j.orderId).printStatus = j.status
  return orders
}
export async function getOrder(db, id, { forPrint = false } = {}) {
  const window = forPrint ? '' : " AND (o.createdAt>? OR o.status='em_preparacao')"
  const o = required(await one(db, ordersWithReads + ' WHERE o.id=?' + window, id,
    ...(forPrint ? [] : [last24HoursStart()])))
  return (await hydrate(db, [o]))[0]
}
export const publicOrder = (o) => {
  const { history, printStatus, sequence, ...order } = o
  return { ...order, items: order.items.map(({ id, orderId, position, ...i }) => i) }
}
async function replay(db, row, hash, guest) {
  if (row.createdAt <= last24HoursStart())
    fail(409, 'Esta tentativa de envio expirou.', 'IDEMPOTENCY_CONFLICT')
  if (!guest || row.guestId !== guest.id)
    fail(409, 'Esta tentativa já foi utilizada.', 'IDEMPOTENCY_CONFLICT')
  if (row.requestHash !== hash)
    fail(409, 'Esta chave já foi usada para outro pedido.', 'IDEMPOTENCY_CONFLICT')
  return { order: publicOrder((await hydrate(db, [row]))[0]), trackingToken: row.trackingToken }
}
function assertOrdering(config, time) {
  const state = availability(config, time)
  if (state.reason === 'paused') fail(409, state.notice.title, 'PAUSED')
  if (!state.enabled)
    fail(
      409,
      state.reason === 'scheduled'
        ? 'Estamos fora do horário de atendimento. Você pode continuar consultando o cardápio.'
        : 'Neste momento, estamos recebendo pedidos diretamente com nossa equipe. Chame um atendente na mesa.',
      'ORDERING_DISABLED',
    )
  return state
}
export async function createOrder(db, input, ip, guest, { cloud = false } = {}) {
  const generation = cloud ? null : await requireLease(db)
  const data = orderSchema.parse(input),
    table = await activeTable(db, data.tableToken)
  const hash = await digest(JSON.stringify(sortedKeys(data))),
    find = () =>
      one(db, ordersWithReads + ' WHERE o.tableId=? AND o.requestKey=?', table.id, data.idempotencyKey)
  async function checkRetired() {
    if (await one(db, 'SELECT 1 FROM retired_order_requests WHERE tableId=? AND requestKey=?', table.id, data.idempotencyKey))
      fail(409, 'Esse envio já foi utilizado em um pedido anterior.', 'IDEMPOTENCY_CONFLICT')
  }
  const previous = await find()
  if (previous) return replay(db, previous, hash, guest)
  const requestTime = /^cm24_(\d{13})_/.exec(data.idempotencyKey)?.[1]
  if (requestTime && Number(requestTime) <= Date.parse(last24HoursStart()))
    fail(409, 'Esta tentativa de envio expirou.', 'IDEMPOTENCY_CONFLICT')
  await checkRetired()
  const catalog = await readCatalog(db),
    config = catalog.settings
  assertOrdering(config)
  if (!guest)
    fail(409, 'Sua sessão terminou. Revise o pedido e confirme novamente.', 'GUEST_SESSION_REQUIRED')
  if (data.lines.length > config.maxLines || data.note.length > config.maxNote)
    fail(422, 'O pedido excede os limites configurados.')
  await rateLimit(db, 'order-ip:' + (await digest(ip)), Math.max(150, config.ordersPerMinute * 12), 60)
  await rateLimit(db, 'order-table:' + table.id, config.ordersPerMinute, 60)
  const items = data.lines.map((l) => priceLine(catalog, l)),
    combined = new Map()
  for (const i of items) {
    const key = JSON.stringify([
      i.productId,
      i.variant,
      sortedKeys(Object.fromEntries(Object.entries(i.choices).map(([k, v]) => [k, [...v].sort()]))),
      i.note,
    ])
    const n = (combined.get(key) || 0) + i.quantity
    combined.set(key, n)
    if (n > Math.min(config.maxQuantity, catalog.products.find((p) => p.id === i.productId).maxQuantity))
      fail(422, 'Quantidade excessiva para a mesma configuração.')
  }
  const time = now(),
    id = uid(),
    trackingToken = secret(),
    total = items.reduce((s, i) => s + i.totalCents, 0),
    jobId = uid()
  const options = items.flatMap((i) => i.options.map((o) => ({ ...o, itemId: i.id })))
  const expires = Date.parse(time) + config.guestHistoryHours * 3600000
  const { closesAt } = assertOrdering(config, Date.parse(time))
  const q = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM guest_sessions WHERE id=? AND expires > (julianday('now')-2440587.5)*86400000) AND (? IS NULL OR unixepoch('now','subsec')*1000 < ?)",
      guest.id,
      closesAt,
      closesAt,
    ),
    stmt(
      db,
      'UPDATE guest_sessions SET expires=?,lastOrderAt=? WHERE id=? AND coalesce(lastOrderAt,0)<=?',
      expires,
      Date.parse(time),
      guest.id,
      Date.parse(time),
    ),
    guard(
      db,
      "(SELECT value FROM revision WHERE id=1)=? AND EXISTS(SELECT 1 FROM dining_tables WHERE id=? AND token=? AND status='active' AND number=? AND name=?) AND NOT EXISTS(SELECT 1 FROM retired_order_requests WHERE tableId=? AND requestKey=?)",
      catalog.revision,
      table.id,
      data.tableToken,
      table.number,
      table.name,
      table.id,
      data.idempotencyKey,
    ),
    stmt(
      db,
      "INSERT INTO orders(id,tableId,tableNumber,tableName,createdAt,status,total,note,requestKey,requestHash,trackingToken,guestId,fulfillmentMode) VALUES(?,?,?,?,?,'em_preparacao',?,?,?,?,?,?,?)",
      id,
      table.id,
      table.number,
      table.name,
      time,
      total,
      data.note,
      data.idempotencyKey,
      hash,
      trackingToken,
      guest.id,
      config.defaultFulfillmentMode,
    ),
    // Reserve the visible number in the same transaction as the order and print job.
    stmt(db, `UPDATE orders SET displayNumber = coalesce(
      (WITH RECURSIVE candidates(step, label) AS (
         SELECT 0, (orders.number - 1) % 99 + 1
         UNION ALL
         SELECT step + 1, label % 99 + 1 FROM candidates
         WHERE step < 99 AND EXISTS (
           SELECT 1 FROM orders occupied WHERE occupied.labelReserved=1 AND occupied.displayNumber = candidates.label
         )
       )
       SELECT CASE WHEN step < 99 THEN label END FROM candidates ORDER BY step DESC LIMIT 1),
      max(100, number, (SELECT coalesce(max(displayNumber) + 1, 100) FROM orders WHERE labelReserved=1))
    ) WHERE id=?`, id),
    stmt(db, 'INSERT INTO order_reads(orderId,adminUnread,readVersion) VALUES(?,0,1)', id),
    stmt(
      db,
      "INSERT INTO order_items(id,orderId,productId,name,category,categoryName,variant,quantity,unitCents,totalCents,note,position,description) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.productId'),json_extract(value,'$.name'),json_extract(value,'$.category'),json_extract(value,'$.categoryName'),json_extract(value,'$.variant'),json_extract(value,'$.quantity'),json_extract(value,'$.unitCents'),json_extract(value,'$.totalCents'),json_extract(value,'$.note'),CAST(key AS INTEGER),json_extract(value,'$.description') FROM json_each(?)",
      id,
      JSON.stringify(items.map(({ options, choices, ...i }) => i)),
    ),
    stmt(
      db,
      "INSERT INTO order_options(itemId,groupId,name,cents,groupLabel) SELECT json_extract(value,'$.itemId'),json_extract(value,'$.groupId'),json_extract(value,'$.name'),json_extract(value,'$.cents'),json_extract(value,'$.groupLabel') FROM json_each(?)",
      JSON.stringify(options),
    ),
    stmt(
      db,
      "INSERT INTO order_history(orderId,status,actor,reason,createdAt) VALUES(?,'em_preparacao','Mesa','',?)",
      id,
      time,
    ),
    stmt(
      db,
      "INSERT INTO print_jobs(id,orderId,printerId,kind,createdAt,updatedAt,status) VALUES(?,?,'production','order',?,?,'pending')",
      jobId,
      id,
      time,
      time,
    ),
  ]
  try {
    await db.batch(cloud ? q : [leaseGuard(db, generation), ...q])
  } catch (e) {
    const dupe = await find()
    if (dupe) return replay(db, dupe, hash, guest)
    if (!cloud && await requireLease(db) !== generation) fail(409, 'A autorização do servidor mudou.', 'LEASE_LOST')
    await checkRetired()
    assertOrdering(await settings(db))
    throw e
  }
  return { order: publicOrder(await getOrder(db, id)), trackingToken }
}
export async function transition(db, user, id, input) {
  const { status, reason, cancellationReasonPublic } = z
    .object({
      status: z.enum(['finalizado', 'cancelado']),
      reason: clean(350).default(''),
      cancellationReasonPublic: z.string().trim().max(180, 'Use até 180 caracteres no motivo do cancelamento.')
        .refine((text) => !/[<>]/.test(text), 'Informe o motivo em texto simples, sem marcação HTML.')
        .pipe(clean(180)).default(''),
    })
    .parse(input)
  const old = required(await one(db, 'SELECT status FROM orders WHERE id=? AND (createdAt>? OR status=\'em_preparacao\')', id, last24HoursStart()))
  if (old.status === status) return getOrder(db, id)
  if (old.status !== 'em_preparacao')
    fail(409, 'O pedido já foi finalizado ou cancelado.')
  if (status !== 'cancelado' && cancellationReasonPublic)
    fail(422, 'O motivo público só pode ser informado ao cancelar um pedido.')
  const time = now()
  const q = [
    guard(db, 'EXISTS(SELECT 1 FROM orders WHERE id=? AND status=? AND (createdAt>? OR status=\'em_preparacao\'))', id, old.status, last24HoursStart()),
    status === 'cancelado'
      ? stmt(db, 'UPDATE orders SET status=?,cancelledAt=?,cancellationReasonPublic=? WHERE id=?',
          status, time, cancellationReasonPublic || null, id)
      : stmt(db, 'UPDATE orders SET status=?,finalizedAt=? WHERE id=?', status, time, id),
    stmt(db, 'UPDATE order_reads SET version=version+1 WHERE orderId=?', id),
    stmt(
      db,
      'INSERT INTO order_history(orderId,status,actor,reason,createdAt) VALUES(?,?,?,?,?)',
      id,
      status,
      user.username,
      reason,
      time,
    ),
    audit(db, user, 'order.' + status, id),
  ]
  if (status === 'cancelado')
    q.push(
      stmt(
        db,
        "UPDATE print_jobs SET status='cancelled',updatedAt=?,message='Pedido cancelado antes do envio' WHERE orderId=? AND status IN ('pending','reprint_requested','reserved')",
        time,
        id,
      ),
    )
  try {
    await db.batch(q)
  } catch (error) {
    const latest = await getOrder(db, id)
    if (latest.status === status) return latest
    if (latest.status !== old.status) fail(409, 'O pedido já foi finalizado ou cancelado.')
    throw error
  }
  return (await hydrate(db, [required(await one(db, ordersWithReads + ' WHERE o.id=?', id))]))[0]
}

export async function finalizeDueOrders(db, at = Date.now()) {
  const time = new Date(at).toISOString()
  const due = `SELECT id FROM orders WHERE status='em_preparacao' AND createdAt<=(
    SELECT strftime('%Y-%m-%dT%H:%M:%fZ', ?, printf('-%d minutes', json_extract(data,'$.orderAutoFinalize.minutes')))
    FROM settings WHERE id=1 AND json_type(data,'$.orderAutoFinalize.enabled')='true'
    AND json_type(data,'$.orderAutoFinalize.minutes')='integer'
    AND json_extract(data,'$.orderAutoFinalize.minutes') BETWEEN 1 AND 480
  )`
  // The batch keeps the history, notification version and status in sync.
  // Update the status last so each statement sees the same eligible orders.
  await db.batch([
    stmt(db, `INSERT INTO order_history(orderId,status,actor,reason,createdAt)
      SELECT id,'finalizado','Sistema','Temporizador de preparo',? FROM (${due})`, time, time),
    stmt(db, `INSERT INTO audit_logs(actor,action,target,createdAt)
      SELECT 'Sistema','order.finalizado',id,? FROM (${due})`, time, time),
    stmt(db, `UPDATE order_reads SET version=version+1 WHERE orderId IN (${due})`, time),
    stmt(db, `UPDATE orders SET status='finalizado',finalizedAt=? WHERE id IN (${due})`, time, time),
  ])
}
export async function tableOrderSummary(db, tableId) {
  const cutoff = last24HoursStart()
  return one(db, `SELECT coalesce(sum(total),0) AS total,count(*) AS orders,
    count(CASE WHEN status='em_preparacao' THEN 1 END) AS open
    FROM orders o WHERE o.tableId=? AND o.status<>'cancelado' AND (o.createdAt>? OR o.status='em_preparacao')`, tableId, cutoff)
}

export async function listOrders(db, params) {
  const cutoff = last24HoursStart()
  const status = params.get('status')
  const where = ["(o.createdAt>? OR o.status='em_preparacao')"]
  const values = [cutoff]
  if (status) {
    where.push('o.status=?')
    values.push(status)
  }
  if (params.get('tableId')) {
    where.push('o.tableId=?')
    values.push(params.get('tableId'))
  }
  // An already-open admin panel can still send the old preparation cursor.
  const cursor = params.get('before') ?? (status === 'em_preparacao' ? params.get('after') : null)
  if (cursor) {
    where.push('o.number<?')
    values.push(Number(cursor) || 0)
  }
  const rows = await all(db,
    ordersWithReads + ' WHERE ' + where.join(' AND ') + ' ORDER BY o.number DESC LIMIT 100',
    ...values,
  )
  return { orders: await hydrate(db, rows, { categoryFallback: true }) }
}
