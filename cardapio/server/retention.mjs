import { last24HoursStart } from './calendar.mjs'
import { stmt } from './common.mjs'
import { cleanGuests } from './guests.mjs'

export async function maintainOperationalData(db) {
  const cutoff = last24HoursStart()
  await stmt(db, `UPDATE orders SET labelReserved=0 WHERE labelReserved=1
    AND status IN ('finalizado','cancelado') AND createdAt<=?
    AND NOT EXISTS(SELECT 1 FROM print_jobs WHERE orderId=orders.id
      AND status IN ('pending','reprint_requested','reserved','sending'))`, cutoff).run()
  await cleanGuests(db)
}
