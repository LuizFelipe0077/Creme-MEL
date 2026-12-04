import {
  all,
  one,
  run,
  stmt,
  guard,
  audit,
  now,
  uid,
  secret,
  digest,
  fail,
  required,
  z,
  rateLimit,
} from './common.mjs'
import { scrypt } from 'node:crypto'
const enc = new TextEncoder()
export const usernameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_.@-]{3,64}$/)
export const passwordSchema = z.string().min(12).max(128)
const role = z.enum(['owner', 'operator'])
const hex = (bytes) => Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
async function legacyDerive(value, salt) {
  // Each block stays within the Workers WebCrypto per-call iteration limit.
  let key = enc.encode(value)
  for (let step = 0; step < 6; step++) {
    const cryptoKey = await crypto.subtle.importKey('raw', key, 'PBKDF2', false, ['deriveBits'])
    key = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt + ':' + step), iterations: 100000 },
        cryptoKey,
        256,
      ),
    )
  }
  return hex(key)
}
const derive = (value, salt) =>
  new Promise((resolve, reject) =>
    scrypt(value, salt, 32, { N: 16384, r: 8, p: 5, maxmem: 33554432 }, (err, buffer) =>
      err ? reject(err) : resolve(buffer.toString('hex')),
    ),
  )
// Only this generator can provision a fast credential. User-chosen passwords still use scrypt.
export async function generateAccessKey() {
  const password = 'cmk1_' + secret()
  const salt = secret()
  return { password, hash: 'random-key-v1$' + salt + '$' + await digest(salt + ':' + password) }
}

export async function hashPassword(value) {
  passwordSchema.parse(value)
  const salt = secret()
  return 'scrypt-v1$' + salt + '$' + (await derive(value, salt))
}
function constantEqual(a, b) {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}
const view = (u) => ({
  id: u.id,
  username: u.username,
  role: u.role,
  active: !!u.active,
  createdAt: u.createdAt,
})
export async function saveUser(db, actor, id, data, { firstOwner = false } = {}) {
  const old = id ? required(await one(db, 'SELECT * FROM users WHERE id=?', id)) : null
  const user = z
    .object({
      username: usernameSchema,
      password: passwordSchema.optional(),
      role,
      active: z.boolean().default(true),
    })
    .parse({ ...old, ...(old ? { active: !!old.active } : {}), ...data })
  if (!old && !user.password) fail(422, 'Informe uma senha de pelo menos 12 caracteres.')
  const hash = user.password ? await hashPassword(user.password) : old.hash
  const key = id || uid(),
    time = old?.createdAt || now()
  const q = [
    stmt(
      db,
      'INSERT INTO users(id,username,hash,role,active,createdAt) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET username=excluded.username,hash=excluded.hash,role=excluded.role,active=excluded.active',
      key,
      user.username,
      hash,
      user.role,
      user.active ? 1 : 0,
      time,
    ),
    guard(db, "EXISTS(SELECT 1 FROM users WHERE role='owner' AND active=1)"),
    audit(db, actor, 'user.' + (id ? 'update' : 'create'), key),
  ]
  if (firstOwner)
    q.unshift(guard(db, "NOT EXISTS(SELECT 1 FROM users WHERE role='owner' AND active=1)"))
  if (id) q.push(stmt(db, 'DELETE FROM sessions WHERE userId=?', key))
  await db.batch(q)
  return view({ ...user, id: key, createdAt: time })
}
export async function listUsers(db) {
  return (await all(db, 'SELECT id,username,role,active,createdAt FROM users ORDER BY username')).map(
    view,
  )
}
const cookieHash = async (req) => {
  const m = /(?:^|;\s*)creme_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.get('cookie') || '')
  return m ? digest(m[1]) : ''
}
export async function session(db, req) {
  const hash = await cookieHash(req)
  if (!hash) fail(401, 'Entre para acessar o painel.', 'AUTH')
  const u = await one(
    db,
    'SELECT u.id,u.username,u.role,u.active,u.createdAt FROM sessions s JOIN users u ON u.id=s.userId WHERE s.hash=? AND s.expires>? AND u.active=1',
    hash,
    Date.now(),
  )
  if (!u) fail(401, 'Sua sessão expirou. Entre novamente.', 'AUTH')
  return view(u)
}
function cookie(req, value, age) {
  return (
    'creme_session=' +
    value +
    '; Path=/api; HttpOnly; SameSite=Strict; Max-Age=' +
    age +
    (new URL(req.url).protocol === 'https:' ? '; Secure' : '')
  )
}
export async function login(db, req, data, ip) {
  const u = z.object({ username: usernameSchema, password: z.string().min(1).max(128) }).parse(data)
  await rateLimit(db, 'login-ip:' + (await digest(ip)), 40, 900)
  await rateLimit(db, 'login-user:' + (await digest(u.username.toLowerCase())), 10, 900)
  const account = await one(db, 'SELECT * FROM users WHERE username=?', u.username)
  const looksLikeKey = /^cmk1_[a-f0-9]{64}$/.test(u.password)
  const [format, salt, stored] = (account?.hash ||
    (looksLikeKey ? 'random-key-v1' : 'scrypt-v1') + '$' + '0'.repeat(64) + '$' + '0'.repeat(64)).split('$')
  const derived = await (format === 'random-key-v1' ? digest(salt + ':' + u.password)
    : (format === 'pbkdf2-v1' ? legacyDerive : derive)(u.password, salt))
  if (!constantEqual(derived, stored) || !account?.active)
    fail(401, 'Usuário ou senha incorretos.', 'AUTH')
  const value = secret(),
    hash = await digest(value),
    ttl = 8 * 3600
  await db.batch([
    stmt(db, 'DELETE FROM sessions WHERE expires<=?', Date.now()),
    stmt(
      db,
      'DELETE FROM limits WHERE expires<=? OR key=?',
      Date.now(),
      'login-user:' + (await digest(u.username.toLowerCase())),
    ),
    stmt(db, 'INSERT INTO sessions VALUES(?,?,?)', hash, account.id, Date.now() + ttl * 1000),
    audit(db, account, 'login', account.id),
  ])
  return { user: view(account), cookie: cookie(req, value, ttl) }
}
export async function logout(db, req) {
  await run(db, 'DELETE FROM sessions WHERE hash=?', await cookieHash(req))
  return cookie(req, '', 0)
}
