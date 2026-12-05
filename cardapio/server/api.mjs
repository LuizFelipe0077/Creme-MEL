import {
  z,
  all,
  one,
  run,
  stmt,
  audit,
  guard,
  revise,
  now,
  json,
  body,
  fail,
  required,
  settings,
  settingsSchema,
  HttpError,
  rateLimit,
  digest,
} from './common.mjs'
import { readCatalog, publicCatalog, saveProduct, moveProduct, saveCategory, categoryDeletion, deleteEntry } from './catalog.mjs'
import { saveUser, listUsers, session, login, logout } from './auth.mjs'
import { activeTable, saveTable, batchTables, rotateTable } from './tables.mjs'
import { createOrder, getOrder, hydrate, listOrders, transition, publicOrder, ordersWithReads, tableOrderSummary, finalizeDueOrders } from './orders.mjs'
import {
  printer,
  savePrinter,
  printStatus,
  queueJob,
  claim,
  progress,
  heartbeat,
  agentSecret,
  authenticateAgent,
} from './printing.mjs'
import { dashboard } from './dashboard.mjs'
import { upload, media, collectUnusedImages } from './images.mjs'
import { readGuest, startGuest, guestCookie, history, orderUpdates, readUpdates, guestOrderTable } from './guests.mjs'
import { maintainOperationalData } from './retention.mjs'
import { last24HoursStart } from './calendar.mjs'
import { orderingStatus } from './availability.mjs'
import { monitor } from './metrics.mjs'
import { currentLease, fencedDatabase, manageServer, offlineNotice, operate, requireLease } from './authority.mjs'
import { homeEditor } from './home.mjs'
import { validationResponse } from './validation.mjs'

async function admin(env, req, parts, ip) {
  let db = env.DB
  const [resource, id, action] = parts,
    method = req.method,
    params = new URL(req.url).searchParams
  if (resource === 'login' && method === 'POST' && !id) {
    const result = await login(db, req, await body(req), ip)
    return json({ user: result.user }, 200, { 'Set-Cookie': result.cookie })
  }
  const user = await session(db, req)
  if (resource === 'me' && method === 'GET') return json({ user })
  if (resource === 'logout' && method === 'POST')
    return json({ ok: true }, 200, { 'Set-Cookie': await logout(db, req) })
  if (user.role !== 'owner' && !(resource === 'orders' || (resource === 'printing' && method === 'GET')))
    fail(403, 'Seu perfil não tem permissão para esta operação.', 'FORBIDDEN')
  const cloud = env.OPERATION_MODE === 'cloud'
  if (resource === 'server') {
    if (!cloud) return manageServer(db, user, req, id)
    if (method === 'GET' && !id) return json({ mode: 'cloud' })
    fail(404, 'O Worker opera diretamente nesta instalação.', 'NOT_FOUND')
  }
  if (method !== 'GET' && !cloud) {
    db = fencedDatabase(db, await requireLease(db))
    env = { ...env, DB: db }
  }
  if (resource === 'print-menu' && !id && method === 'GET') {
    const { categories, products, revision, settings } = await publicCatalog(db)
    return json({ revision, categories, products, brand: settings.name, logo: settings.logoUrl || '/images/logo-horizontal.webp' })
  }
  if (['banners','featured'].includes(resource) && !id && ['GET','PATCH'].includes(method))
    return homeEditor(env,req,user,resource)
  if (resource === 'orders') {
    if (method === 'GET' && id === 'latest' && !action)
      return json({ number: (await one(db, "SELECT seq FROM sqlite_sequence WHERE name='orders'"))?.seq ?? 0 })
    if (method === 'GET' && !id) return json(await listOrders(db, params))
    if (id) {
      if (method === 'GET' && !action) return json({ order: await getOrder(db, id) })
      if (method === 'PATCH' && !action) return json({ order: await transition(db, user, id, await body(req)) })
      if (method === 'POST' && action === 'reprint')
        return json({ job: await queueJob(db, user, id, await body(req)) }, 201)
    }
  }
  if (resource === 'printing') {
    if (method === 'GET' && !id) return json(await printStatus(db))
    if (method === 'POST' && id === 'test')
      return json({ job: await queueJob(db, user, null, await body(req)) }, 201)
  }
  if (resource === 'printer' && method === 'PATCH' && !id)
    return json({ printer: await savePrinter(db, user, await body(req)) })
  if (resource === 'agents') {
    if (method === 'POST' && (!id || action === 'rotate'))
      return json(await agentSecret(db, user, id || null, await body(req)), 201)
    if (method === 'DELETE' && id) {
      required(await one(db, 'SELECT id FROM print_agents WHERE id=?', id))
      await db.batch([
        stmt(db, 'UPDATE print_agents SET active=0 WHERE id=?', id),
        audit(db, user, 'agent.revoke', id),
      ])
      return json({ ok: true })
    }
  }
  if (resource === 'settings' && id === 'table-ordering' && method === 'PATCH') {
    const { enabled, reason } = z
      .object({ enabled: z.boolean(), reason: z.string().trim().max(250).optional() })
      .parse(await body(req))
    const value = enabled ? 'true' : 'false'
    await db.batch([
      stmt(
        db,
        "INSERT INTO audit_logs(actor,action,target,createdAt) SELECT ?, 'settings.table_ordering', json_object('anterior',1-?,'novo',?,'motivo',?), ? FROM settings WHERE id=1 AND coalesce(json_extract(data,'$.tableOrderingEnabled'),1)<>?",
        user.username,
        Number(enabled),
        Number(enabled),
        reason || '',
        now(),
        Number(enabled),
      ),
      stmt(
        db,
        "UPDATE settings SET data=json_set(data,'$.tableOrderingEnabled',json(?)) WHERE id=1",
        value,
      ),
      revise(db),
    ])
    return json({ enabled })
  }
  if (
    resource === 'settings' &&
    ['weeklyHours', 'consultationNotices'].includes(id) &&
    !action &&
    method === 'PATCH'
  ) {
    const clock = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/)
    const day = z
      .object({ open: clock, close: clock })
      .refine((d) => d.open < d.close, 'O fechamento deve ocorrer após a abertura no mesmo dia.')
    const notice = z.object({ title: z.string().trim().max(100), message: z.string().trim().max(500) })
    const schema =
      id === 'weeklyHours'
        ? z.array(day.nullable()).length(7)
        : z.object({ manual: notice, scheduled: notice })
    const value = schema.parse(await body(req))
    await db.batch([
      stmt(
        db,
        'UPDATE settings SET data=json_set(data,?,json(?)) WHERE id=1',
        '$.' + id,
        JSON.stringify(value),
      ),
      revise(db),
      audit(db, user, 'settings.update', id),
    ])
    return json({ settings: await settings(db) })
  }
  if (resource === 'settings' && !id) {
    if (method === 'GET') return json({ settings: await settings(db) })
    if (method === 'PATCH') {
      const old = await settings(db),
        changes = await body(req),
        validated = settingsSchema.parse({ ...old, ...changes }),
        data = Object.fromEntries(
          Object.entries(validated).filter(([key]) => Object.hasOwn(changes, key)),
        )
      await db.batch([
        stmt(db, 'UPDATE settings SET data=json_patch(data,?) WHERE id=1', JSON.stringify(data)),
        revise(db),
        audit(db, user, 'settings.update', data.defaultFulfillmentMode ? 'delivery.' + data.defaultFulfillmentMode : 'store'),
      ])
      return json({ settings: await settings(db) })
    }
  }
  if (resource === 'users') {
    if (method === 'GET' && !id) return json({ users: await listUsers(db) })
    if ((method === 'POST' && !id) || (method === 'PATCH' && id))
      return json({ user: await saveUser(db, user, id || null, await body(req)) }, id ? 200 : 201)
    if (method === 'DELETE' && id) {
      await saveUser(db, user, id, { active: false })
      return json({ ok: true })
    }
  }
  if (resource === 'products' || resource === 'categories') {
    if (resource === 'categories' && method === 'GET' && id && action === 'deletion')
      return json(await categoryDeletion(db, id))
    if (resource === 'products' && method === 'PATCH' && id && action === 'move')
      return json(await moveProduct(db, user, id, await body(req)))
    if (method === 'GET') {
      const rows = (await readCatalog(db))[resource]
      return json(
        id
          ? {
              [resource === 'products' ? 'product' : 'category']: required(
                rows.find((r) => r.id === id),
              ),
            }
          : { [resource]: rows, ...(resource === 'categories' ? { categoryImageFrames: true } : {}) },
      )
    }
    if ((method === 'POST' && !id) || (method === 'PATCH' && id)) {
      const p = await (resource === 'products' ? saveProduct : saveCategory)(
        db,
        user,
        id || null,
        await body(req),
      )
      return json({ [resource === 'products' ? 'product' : 'category']: p }, id ? 200 : 201)
    }
    if (method === 'DELETE' && id) return json(await deleteEntry(db, user, resource, id))
  }
  if (resource === 'uploads' && method === 'POST' && !id) return json(await upload(env, req, user), 201)
  if (resource === 'tables') {
    if (method === 'GET' && !id)
      return json({ tables: await all(db, 'SELECT * FROM dining_tables ORDER BY number') })
    if (method === 'GET' && id) {
      const table = required(await one(db, 'SELECT * FROM dining_tables WHERE id=?', id))
      const summary = await tableOrderSummary(db, id)
      return json({ table, summary })
    }
    if (method === 'POST' && id === 'batch')
      return json({ tables: await batchTables(db, user, await body(req)) }, 201)
    if (method === 'POST' && action === 'rotate') return json({ table: await rotateTable(db, user, id) })
    if ((method === 'POST' && !id) || (method === 'PATCH' && id))
      return json({ table: await saveTable(db, user, id || null, await body(req)) }, id ? 200 : 201)
    if (method === 'DELETE' && id) {
      await saveTable(db, user, id, { status: 'archived' })
      return json({ ok: true, archived: true })
    }
  }
  if (resource === 'dashboard' && method === 'GET' && !id)
    return json({ dashboard: await dashboard(db) })
  if (resource === 'audit' && method === 'GET') {
    const time = Date.now()
    const cutoff = last24HoursStart(time)
    const rows = await all(db, `SELECT a.*,
      min(a.createdAt, coalesce(o.createdAt,a.createdAt), coalesce(j.createdAt,a.createdAt)) AS visibleSince
      FROM audit_logs a
      LEFT JOIN print_jobs j ON a.action GLOB 'print.*' AND j.id=a.target
      LEFT JOIN orders o ON o.id=CASE WHEN a.action GLOB 'order.*' THEN a.target ELSE j.orderId END
      WHERE a.createdAt>? AND a.createdAt<=? AND CASE
        WHEN a.action GLOB 'order.*' THEN o.createdAt>?
        WHEN a.action GLOB 'print.*' THEN j.createdAt>? AND (j.orderId IS NULL OR o.createdAt>?)
        ELSE 1 END
      ORDER BY a.id DESC LIMIT 250`, cutoff, new Date(time).toISOString(), cutoff, cutoff, cutoff)
    return json({ logs: rows.map(({ visibleSince, ...row }) => ({
      ...row,
      expiresInMs: Date.parse(visibleSince) - Date.parse(cutoff),
    })) })
  }
  if (resource === 'export' && method === 'GET' && ['tables', 'products'].includes(id)) {
    const rows =
      id === 'tables'
        ? await all(db, 'SELECT * FROM dining_tables ORDER BY number')
        : (await readCatalog(db)).products
    return json({ [id]: rows }, 200, { 'Content-Disposition': 'attachment; filename="' + id + '.json"' })
  }
  fail(404, 'Operação administrativa não encontrada.')
}
async function dispatch(req, env) {
  const url = new URL(req.url),
    parts = url.pathname
      .replace(/^\/api\/(?:v1\/)?/, '')
      .split('/')
      .filter(Boolean),
    [resource, id, action, extra] = parts,
    method = req.method,
    db = env.DB
  try {
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req)
    const origin = req.headers.get('origin')
    if (
      !['GET', 'HEAD'].includes(method) &&
      ((origin && origin !== url.origin && origin !== env.PUBLIC_WEB_ORIGIN) || req.headers.get('sec-fetch-site') === 'cross-site')
    )
      fail(403, 'Origem da solicitação inválida.', 'ORIGIN')
    const ip = env.CLIENT_IP || req.headers.get('CF-Connecting-IP') || 'unknown'
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.protocol !== 'https:') fail(403, 'HTTPS obrigatório.')
    const cloud = env.OPERATION_MODE === 'cloud'
    if (resource === 'operational' && !cloud && method === 'POST' && !action)
      return await operate(env, req, id, ip)
    if (method === 'GET' && resource === 'health')
      return json({ ok: true, service: 'creme-mel', version: 2 })
    if (method === 'GET' && resource === 'catalog') {
      const tag = req.headers.get('if-none-match')
      const cacheHeaders = (revision) => ({
        'Cache-Control': 'public, max-age=0, must-revalidate',
        ETag: '"catalog-photos-' + revision + '"',
      })
      if (tag) {
        const current = await one(db, 'SELECT value FROM revision WHERE id=1')
        const headers = cacheHeaders(current.value)
        if (tag === headers.ETag) return new Response(null, { status: 304, headers })
      }
      const catalog = await publicCatalog(db)
      return json(catalog, 200, cacheHeaders(catalog.revision))
    }
    if (method === 'GET' && resource === 'media' && id) return await media(env, id)
    if (method === 'GET' && resource === 'tables' && id)
      return json({ table: await activeTable(db, id) })
    if (method === 'GET' && resource === 'ordering' && !id) {
      if (cloud) return json({ mode: 'cloud', active: true, ...orderingStatus(await settings(db)) })
      const lease = await currentLease(db)
      if (!lease) return json({ active: false, enabled: false, notice: offlineNotice, refreshInMs: null })
      return json({ active: true, ...orderingStatus(await settings(db)), leaseRemainingMs: Math.max(0, lease.expires - Date.now()) })
    }
    if (!cloud && ['guest-session', 'me', 'track'].includes(resource)) await requireLease(db)
    if (method === 'POST' && resource === 'guest-session' && !id) return await startGuest(db, req, ip)
    if (resource === 'me' && id === 'order-updates' && !action) {
      if (method === 'GET') return await orderUpdates(db, req)
      if (method === 'POST') return await readUpdates(db, req, await body(req))
    }
    if (method === 'GET' && resource === 'me' && id === 'orders' && !extra)
      return await history(db, req, action, ip)
    if (method === 'GET' && resource === 'track' && id) {
      const { session: guest } = await readGuest(db, req)
      const table = await guestOrderTable(db, req)
      if (!guest) fail(404, 'Acompanhamento não encontrado.')

      if (!(await settings(db)).tracking) fail(403, 'Acompanhamento desativado pela loja.')
      const row = required(
        await one(db, ordersWithReads + ' WHERE trackingToken=? AND guestId=? AND o.tableId=? AND o.createdAt>?', id, guest.id, table.id, last24HoursStart()),
        'Acompanhamento não encontrado.',
      )
      return json({ order: publicOrder((await hydrate(db, [row]))[0]) })
    }
    if (method === 'POST' && resource === 'orders' && !id) {
      const { token, session: guest } = await readGuest(db, req)
      const result = await createOrder(db, await body(req), ip, guest, { cloud })
      const refreshed = required(
        await one(
          db,
          'SELECT expires FROM guest_sessions WHERE id=? AND expires>?',
          guest.id,
          Date.now(),
        ),
      )
      return json(result, 201, { 'Set-Cookie': guestCookie(req, token, refreshed.expires) })
    }
    if (resource === 'admin') return await admin(env, req, parts.slice(1), ip)
    if (resource === 'agent' && method === 'POST') {
      const a = await authenticateAgent(db, req)
      if (id === 'heartbeat') return json(await heartbeat(db, a, await body(req)))
      if (id === 'claim') return json(await claim(db, a))
      if (id === 'jobs' && action && ['start', 'result'].includes(extra))
        return json(await progress(db, a, action, extra, await body(req)))
    }
    fail(404, 'Recurso não encontrado.', 'NOT_FOUND')
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status)
    if (e instanceof z.ZodError) return json(validationResponse(e.issues), 422)
    const err = String(e.message) + ' ' + String(e.cause?.message || '')
    if (/UNIQUE constraint/i.test(err))
      return json(
        {
          error: 'Já existe um registro com esses dados. Confira a numeração ou o nome.',
          code: 'DUPLICATE',
        },
        409,
      )
    if (/image_reference_unavailable/i.test(err))
      return json({ error: 'A imagem já não está disponível. Selecione ou envie outra imagem.', code: 'IMAGE_NOT_FOUND' }, 409)
    if (/CHECK constraint|FOREIGN KEY|tx_guard/i.test(err))
      return json(
        {
          error: 'Os dados mudaram ou estão em uso. Atualize e confira antes de confirmar.',
          code: 'CONFLICT',
        },
        409,
      )
    console.error(
      'Falha interna na API:',
      method,
      resource,
      id === 'login' ? 'login' : 'operação',
      e.name,
    )
    return json(
      { error: 'Não foi possível concluir a operação. Tente novamente.', code: 'INTERNAL' },
      500,
    )
  }
}
export async function handle(req, env) {
  const metrics = monitor(env.DB),
    response = await dispatch(req, { ...env, DB: metrics.db })
  if (typeof env.onUsage === 'function') env.onUsage(metrics.usage)
  if (Math.random() < Number(env.METRICS_SAMPLE_RATE || 0))
    console.log(
      JSON.stringify({
        event: 'db_usage',
        method: req.method,
        status: response.status,
        ...metrics.usage,
      }),
    )
  return response
}
export default {
  fetch: handle,
  async scheduled(event, env) {
    await maintainOperationalData(env.DB)
    if (env.OPERATION_MODE === 'cloud') await finalizeDueOrders(env.DB)
    if (Math.floor((event.scheduledTime ?? Date.now()) / 60_000) % 15 === 0)
      await collectUnusedImages(env)
  },
}
