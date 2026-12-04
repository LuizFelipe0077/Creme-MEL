import { z } from 'zod'
import { defaultNotices } from './availability.mjs'
export { z }
export const now = () => new Date().toISOString()
export const uid = () => crypto.randomUUID()
export const secret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, '0')).join('')
export const digest = async (value) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    (x) => x.toString(16).padStart(2, '0'),
  ).join('')
export const stmt = (db, sql, ...params) =>
  params.length ? db.prepare(sql).bind(...params) : db.prepare(sql)
export const all = async (db, sql, ...params) => (await stmt(db, sql, ...params).all()).results
export const one = (db, sql, ...params) => stmt(db, sql, ...params).first()
export const run = (db, sql, ...params) => stmt(db, sql, ...params).run()
export const guard = (db, condition, ...params) =>
  stmt(db, 'INSERT INTO tx_guard(ok) SELECT 0 WHERE NOT (' + condition + ')', ...params)
export const audit = (db, user, action, target) =>
  stmt(
    db,
    'INSERT INTO audit_logs(actor,action,target,createdAt) VALUES(?,?,?,?)',
    user.username || user,
    action,
    target,
    now(),
  )
export const revise = (db) => stmt(db, 'UPDATE revision SET value=value+1 WHERE id=1')
export class HttpError extends Error {
  constructor(status, message, code = 'INVALID') {
    super(message)
    this.status = status
    this.code = code
  }
}
export function fail(status, message, code) {
  throw new HttpError(status, message, code)
}
export const required = (value, message = 'Registro não encontrado.') =>
  value ?? fail(404, message, 'NOT_FOUND')
export function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...headers,
    },
  })
}
export async function bytes(req, max) {
  if (Number(req.headers.get('content-length') || 0) > max)
    fail(413, 'Arquivo ou formulário muito grande.')
  if (!req.body) return new Uint8Array()
  const reader = req.body.getReader(),
    chunks = []
  let length = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > max) {
      await reader.cancel()
      fail(413, 'Arquivo ou formulário muito grande.')
    }
    chunks.push(value)
  }
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}
export async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || ''))
    fail(415, 'Envie os dados em JSON.')
  const buffer = await bytes(req, 200_000)
  try {
    return JSON.parse(new TextDecoder().decode(buffer))
  } catch {
    fail(400, 'Formulário JSON inválido.')
  }
}
export const clean = (n) =>
  z
    .string()
    .trim()
    .max(n)
    .refine(
      (s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s),
      'Texto contém caracteres de controle.',
    )
export const name = (n) => clean(n).refine(Boolean, 'Informe um nome.')
export const statusSchema = z.enum(['active', 'inactive', 'archived'])
export const imageFrameSchema = z.strictObject({
  fit: z.enum(['contain', 'cover']),
  x: z.number().int().min(-50).max(50),
  y: z.number().int().min(-50).max(50),
  zoom: z.number().int().min(50).max(250),
})
export const sortedKeys = (obj) => {
  if (Array.isArray(obj)) return obj.map(sortedKeys)
  if (obj && typeof obj === 'object')
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((k) => [k, sortedKeys(obj[k])]),
    )
  return obj
}
export async function rateLimit(db, key, limit, seconds) {
  const time = Date.now()
  const row = await one(
    db,
    'INSERT INTO limits(key,hits,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING hits',
    key,
    time + seconds * 1000,
    time,
    time,
  )
  if (row.hits > limit) fail(429, 'Muitas tentativas. Aguarde antes de tentar novamente.', 'RATE_LIMIT')
}
export function positiveId(s) {
  return typeof s === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(s)
}
export const publicTable = (t) => ({ id: t.id, name: t.name, number: t.number })
export const safeImage = z
  .string()
  .max(300)
  .refine(
    (s) => s === '' || /^\/(?:images\/[\w-]+\.(?:webp|png|jpe?g)|api\/media\/[a-f0-9-]{36})$/.test(s),
    'Imagem inválida.',
  )
export const settingsSchema = z.object({
  name: name(100),
  about: clean(2000),
  logoUrl: safeImage,
  receiving: z.enum(['open', 'paused', 'closed']),
  message: clean(350),
  hours: clean(250),
  publicUrl: z
    .string()
    .max(250)
    .refine(
      (s) => !s || /^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?\/?$/.test(s),
      'Informe uma origem pública HTTPS.',
    ),
  maxQuantity: z.number().int().min(1).max(99),
  maxLines: z.number().int().min(1).max(40),
  maxNote: z.number().int().min(0).max(500),
  ordersPerMinute: z.number().int().min(1).max(60),
  guestHistoryHours: z.number().int().min(1).max(24),
  defaultFulfillmentMode: z.enum(['COUNTER_PICKUP', 'TABLE_DELIVERY']),
  tracking: z.boolean(),
  alertSound: z.boolean(),
  qrTemplate: z.enum(['classic', 'compact']),
  qrColor: z.string().regex(/^#[A-Fa-f0-9]{6}$/),
  qrMessage: clean(160),
  qrSizeMm: z.number().int().min(50).max(250),
  qrBleedMm: z.number().int().min(0).max(10),
  estimatedMinutes: z.number().int().min(0).max(480).nullable(),
  orderAutoFinalize: z.object({ enabled: z.boolean(), minutes: z.number().int().min(1).max(480) }),
  uploadMaxBytes: z.number().int().min(100000).max(4000000),
})
export const defaults = {
  name: 'Creme & Mel',
  about: '',
  logoUrl: '',
  receiving: 'open',
  message: 'O recebimento de pedidos está pausado.',
  hours: '',
  weeklyHours: null,
  consultationNotices: defaultNotices,
  publicUrl: '',
  maxQuantity: 99,
  maxLines: 25,
  maxNote: 240,
  ordersPerMinute: 6,
  tableOrderingEnabled: true,
  guestHistoryHours: 4,
  defaultFulfillmentMode: 'COUNTER_PICKUP',
  tracking: true,
  alertSound: false,
  qrTemplate: 'classic',
  qrColor: '#65195f',
  qrMessage: 'Escaneie para fazer seu pedido',
  qrSizeMm: 100,
  qrBleedMm: 3,
  estimatedMinutes: null,
  orderAutoFinalize: { enabled: false, minutes: 15 },
  uploadMaxBytes: 3000000,
}
export const settings = async (db) => ({
  ...defaults,
  ...JSON.parse((await one(db, 'SELECT data FROM settings WHERE id=1')).data),
})
