import { last24HoursStart } from './calendar.mjs'
import { stmt } from './common.mjs'
import { cleanGuests } from './guests.mjs'

export async function maintainOperationalData(db) {
  const cutoff = last24HoursStart()
  await db.batch([
    stmt(db, `UPDATE orders SET labelReserved=0 WHERE number IN (
      SELECT number FROM orders INDEXED BY orders_archive_candidates WHERE labelReserved=1
        AND status IN ('finalizado','cancelado') AND createdAt<=?
        AND NOT EXISTS(SELECT 1 FROM print_jobs WHERE orderId=orders.id
          AND status IN ('pending','reprint_requested','reserved','sending','uncertain'))
      ORDER BY createdAt LIMIT 100)`, cutoff),
    stmt(db, `DELETE FROM sessions WHERE hash IN (
      SELECT hash FROM sessions WHERE expires<=? ORDER BY expires LIMIT 100)`, Date.now()),
  ])
  await cleanGuests(db)
}
