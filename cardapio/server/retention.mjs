import { last24HoursStart } from './calendar.mjs'
import { stmt } from './common.mjs'
import { cleanGuests } from './guests.mjs'
import { finalizeDueOrders } from './orders.mjs'

export async function maintainOperationalData(db) {
  const cutoff = last24HoursStart()
  for (const table of ['orders', 'print_jobs']) {
    let removed
    do {
      const result = await stmt(db, `DELETE FROM ${table} WHERE rowid IN (
        SELECT rowid FROM ${table} WHERE createdAt<=? ORDER BY createdAt LIMIT 100
      ) RETURNING 1`, cutoff).all()
      removed = result.results.length
    } while (removed === 100)
  }
  await db.batch([
    stmt(db, "DELETE FROM audit_logs WHERE createdAt<=? AND (action GLOB 'order.*' OR action GLOB 'print.*')", cutoff),
    stmt(db, 'DELETE FROM order_daily_counts'),
    stmt(db, 'DELETE FROM order_counters'),
    stmt(db, 'DELETE FROM retired_order_requests'),
  ])
  await cleanGuests(db)
  await finalizeDueOrders(db)
}
