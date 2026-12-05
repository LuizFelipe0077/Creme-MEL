import {
  z,
  clean,
  name,
  all,
  one,
  stmt,
  run,
  guard,
  audit,
  uid,
  secret,
  digest,
  now,
  fail,
  required,
} from './common.mjs'
import { last24HoursStart } from './calendar.mjs'
import { getOrder, publicOrder } from './orders.mjs'
export const printerDefaults = {
  id: 'production',
  name: 'Produção',
  mode: 'simulator',
  paperWidth: 80,
  copies: 1,
  cut: false,
  host: '',
  port: 9100,
  queueName: '',
  pollSeconds: 15,
}
const printerSchema = z.object({
  name: name(90),
  mode: z.enum(['simulator', 'network', 'windows']),
  paperWidth: z.union([z.literal(58), z.literal(80)]),
  copies: z.number().int().min(1).max(3),
  cut: z.boolean(),
  host: clean(180),
  port: z.number().int().min(1).max(65535),
  queueName: clean(120),
  pollSeconds: z.number().int().min(5).max(120),
})
export async function printer(db) {
  const p = {
    ...printerDefaults,
    ...JSON.parse((await one(db, 'SELECT data FROM printers WHERE id=?', 'production')).data),
  }
  return { ...p, queue: p.queueName }
}
export async function savePrinter(db, user, data) {
  if (data.queue !== undefined && data.queueName === undefined) data = { ...data, queueName: data.queue }
  const p = printerSchema.parse({ ...(await printer(db)), ...data })
  if ((p.mode === 'network' && !p.host) || (p.mode === 'windows' && !p.queueName))
    fail(422, 'Informe o endereço ou a fila da impressora.')
  await db.batch([
    stmt(db, 'UPDATE printers SET data=? WHERE id=?', JSON.stringify(p), 'production'),
    audit(db, user, 'printer.update', 'production'),
  ])
  return printer(db)
}
export async function agentSecret(db, user, id, data) {
  const key = id || uid(),
    value = secret()
  const old = id ? required(await one(db, 'SELECT id,name FROM print_agents WHERE id=?', id)) : null
  const label = old?.name || name(90).parse(data.name)
  await db.batch([
    stmt(
      db,
      'INSERT INTO print_agents(id,name,hash,active) VALUES(?,?,?,1) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash,active=1',
      key,
      label,
      await digest(value),
    ),
    audit(db, user, id ? 'agent.rotate' : 'agent.create', key),
  ])
  return { agent: { id: key, name: label, active: true }, secret: value }
}
export async function authenticateAgent(db, req) {
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.get('authorization') || '')?.[1]
  if (!token) fail(401, 'Agente não autenticado.', 'AUTH')
  const hash = await digest(token)
  const a = await one(db, 'SELECT id,name FROM print_agents WHERE hash=? AND active=1', hash)
  if (!a) fail(401, 'Credencial de agente inválida.', 'AUTH')
  return { ...a, hash }
}
const agentGuard = (db, a) => guard(db,
  'EXISTS(SELECT 1 FROM print_agents WHERE id=? AND hash=? AND active=1)', a.id, a.hash)

export async function heartbeat(db, a, data) {
  const { state, details } = z.object({ state: name(80), details: clean(500).default('') }).parse(data)
  await run(
    db,
    'UPDATE print_agents SET lastSeen=?,state=?,details=? WHERE id=?',
    now(),
    state,
    details,
    a.id,
  )
  return { ok: true, printer: await printer(db) }
}
async function expire(db) {
  const time = now(),
    ms = Date.now()
  const expired = `((leaseUntil<=? AND status IN ('reserved','sending')) OR
    (status='reserved' AND authorityGeneration IS NOT (SELECT generation FROM operational_authority)))`
  await db.batch([
    stmt(
      db,
      `UPDATE print_attempts SET status=CASE status WHEN 'reserved' THEN 'expired' ELSE 'uncertain' END,updatedAt=?,message='Concessão expirada' WHERE id IN (SELECT attemptId FROM print_jobs WHERE ${expired})`,
      time,
      ms,
    ),
    stmt(
      db,
      `UPDATE print_jobs SET status=CASE status WHEN 'reserved' THEN CASE reprint WHEN 1 THEN 'reprint_requested' ELSE 'pending' END ELSE 'uncertain' END,updatedAt=?,message=CASE status WHEN 'sending' THEN 'Agente desconectado durante envio. Conferir a via física.' ELSE 'Reserva expirada antes do envio.' END,leaseHash=NULL,leaseUntil=NULL,attemptId=NULL WHERE ${expired}`,
      time,
      ms,
    ),
  ])
}
const activeJob = `(j.status IN ('pending','reprint_requested','reserved','sending','uncertain')
  OR (j.orderId IS NULL AND j.createdAt>?) OR EXISTS(
    SELECT 1 FROM orders WHERE id=j.orderId AND (createdAt>? OR status='em_preparacao')
  ))`

export async function printStatus(db) {
  await expire(db)
  const cutoff = last24HoursStart()
  const [jobs, pending, lastPrinted, attempts] = await db.batch([
    stmt(db, `SELECT j.id,j.orderId,coalesce(o.displayNumber,o.number) AS orderNumber,
      j.kind,j.status,j.reprint,j.createdAt,j.updatedAt,j.message,j.agentId
      FROM print_jobs j LEFT JOIN orders o ON o.id=j.orderId
      WHERE ${activeJob} ORDER BY j.createdAt DESC,j.rowid DESC LIMIT 100`, cutoff, cutoff),
    stmt(db, `SELECT count(*) AS total FROM print_jobs j
      WHERE j.status IN ('pending','reprint_requested') AND ${activeJob}`, cutoff, cutoff),
    stmt(db, `SELECT coalesce(o.displayNumber,o.number) AS orderNumber,j.status
      FROM print_jobs j JOIN orders o ON o.id=j.orderId
      WHERE j.status IN ('confirmed','sent','simulated') AND j.createdAt>? AND o.createdAt>?
      ORDER BY j.createdAt DESC,j.rowid DESC LIMIT 1`, cutoff, cutoff),
    stmt(db, `SELECT a.* FROM print_attempts a JOIN print_jobs j ON j.id=a.jobId
      WHERE ${activeJob} ORDER BY a.createdAt DESC LIMIT 100`, cutoff, cutoff),
  ])
  return {
    printer: await printer(db),
    agents: (
      await all(db, 'SELECT id,name,active,lastSeen,state,details FROM print_agents ORDER BY name')
    ).map((a) => ({ ...a, active: !!a.active })),
    jobs: jobs.results.map((j) => ({ ...j, reprint: !!j.reprint })),
    pendingCount: pending.results[0].total,
    lastPrinted: lastPrinted.results[0] ?? null,
    attempts: attempts.results,
  }
}
export async function queueJob(db, user, orderId, input) {
  const kind = orderId ? 'order' : z.enum(['connection', 'test', 'sample']).parse(input.kind)
  const reason = orderId ? name(300).parse(input.reason) : '',
    time = now(),
    id = uid(),
    status = orderId ? 'reprint_requested' : 'pending'
  const q = []
  if (orderId) {
    const cutoff = last24HoursStart()
    required(await one(db, 'SELECT id FROM orders WHERE id=? AND (createdAt>? OR status=\'em_preparacao\')', orderId, cutoff))
    q.push(guard(db, 'EXISTS(SELECT 1 FROM orders WHERE id=? AND (createdAt>? OR status=\'em_preparacao\'))', orderId, cutoff))
    q.push(
      guard(
        db,
        "NOT EXISTS(SELECT 1 FROM print_jobs WHERE orderId=? AND status IN ('pending','reprint_requested','reserved','sending'))",
        orderId,
      ),
    )
  }
  q.push(
    stmt(
      db,
      "INSERT INTO print_jobs(id,orderId,printerId,kind,createdAt,updatedAt,status,reprint,message) VALUES(?,?,'production',?,?,?,?,?,?)",
      id,
      orderId,
      kind,
      time,
      time,
      status,
      orderId ? 1 : 0,
      reason,
    ),
    audit(db, user, orderId ? 'print.reprint' : 'print.' + kind, id),
  )
  await db.batch(q)
  return { id, kind, status, createdAt: time, reprint: !!orderId }
}
export async function claim(db, a) {
  await expire(db)
  const token = secret(),
    hash = await digest(token),
    time = now(),
    attempt = uid(),
    expires = Date.now() + 90000
  const cutoff = last24HoursStart()
  const [, result] = await db.batch([
    agentGuard(db, a),
    stmt(
      db,
      `UPDATE print_jobs SET status='reserved',agentId=?,leaseHash=?,leaseUntil=?,attemptId=?,updatedAt=?,
        authorityGeneration=(SELECT generation FROM operational_authority)
      WHERE id=(SELECT j.id FROM print_jobs j WHERE j.status IN ('pending','reprint_requested') AND ${activeJob}
        ORDER BY j.createdAt,j.rowid LIMIT 1) RETURNING id,orderId,kind,reprint`,
      a.id,
      hash,
      expires,
      attempt,
      time,
      cutoff,
      cutoff,
    ),
    stmt(
      db,
      "INSERT INTO print_attempts(id,jobId,agentId,status,createdAt,updatedAt) SELECT ?,id,?,'reserved',?,? FROM print_jobs WHERE attemptId=?",
      attempt,
      a.id,
      time,
      time,
      attempt,
    ),
    stmt(db, 'UPDATE print_agents SET lastSeen=? WHERE id=?', time, a.id),
  ])
  const job = result.results[0]
  if (!job) return { job: null }
  const sample = {
    id: job.id,
    number: 0,
    table: { id: 'teste', name: 'Mesa de teste', number: 0 },
    createdAt: time,
    status: 'teste',
    note: 'COMANDA DE EXEMPLO · sem valor comercial',
    total: 0,
    items: [
      {
        name: 'Item de teste',
        variant: 'Teste',
        quantity: 1,
        choices: {},
        note: 'Verificação de acentuação: ç, ã, é.',
        unitCents: 0,
        totalCents: 0,
      },
    ],
  }
  return {
    job: {
      ...job,
      reprint: !!job.reprint,
      attemptId: attempt,
      leaseToken: token,
      order: job.orderId
        ? publicOrder(await getOrder(db, job.orderId, { forPrint: true }))
        : job.kind === 'sample'
          ? sample
          : null,
      printer: await printer(db),
    },
  }
}
export async function progress(db, a, id, action, input) {
  const hash = await digest(
      z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .parse(input.leaseToken),
    ),
    time = now(),
    cutoff = last24HoursStart(),
    visible = action === 'start'
      ? ` AND j.authorityGeneration=(SELECT generation FROM operational_authority) AND ${activeJob}`
      : '',
    windowParams = action === 'start' ? [cutoff, cutoff] : [],
    job = await one(
      db,
      `SELECT j.* FROM print_jobs j WHERE j.id=? AND j.agentId=? AND j.leaseHash=?${visible}`,
      id,
      a.id,
      hash,
      ...windowParams,
    )
  if (!job) fail(409, 'Reserva expirada ou pertencente a outro agente.', 'LEASE_LOST')
  const status =
    action === 'start'
      ? 'sending'
      : z.enum(['simulated', 'sent', 'confirmed', 'failed', 'uncertain']).parse(input.status)
  const message = clean(500).parse(input.message || '')
  // Replaying a final acknowledgement is safe. A sending authorization must still be current.
  if (action === 'result' && job.status === status) return { ok: true, status }
  if (job.leaseUntil <= Date.now()) {
    await expire(db)
    fail(409, 'Reserva expirada.', 'LEASE_LOST')
  }
  if (job.status === status) return { ok: true, status }
  const legal =
    action === 'start'
      ? job.status === 'reserved'
      : job.status === 'sending' || (job.status === 'reserved' && status === 'failed')
  if (!legal) fail(409, 'Transição de impressão inválida.', 'LEASE_LOST')
  await db.batch([
    agentGuard(db, a),
    guard(
      db,
      `EXISTS(SELECT 1 FROM print_jobs j WHERE j.id=? AND j.leaseHash=? AND j.status=? AND j.leaseUntil>?${visible})`,
      id,
      hash,
      job.status,
      Date.now(),
      ...windowParams,
    ),
    stmt(
      db,
      'UPDATE print_jobs SET status=?,message=?,updatedAt=?,leaseUntil=? WHERE id=?',
      status,
      message,
      time,
      Date.now() + 180000,
      id,
    ),
    stmt(
      db,
      'UPDATE print_attempts SET status=?,message=?,updatedAt=? WHERE id=?',
      status,
      message,
      time,
      job.attemptId,
    ),
  ])
  return { ok: true, status }
}
