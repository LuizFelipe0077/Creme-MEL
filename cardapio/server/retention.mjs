import { last24HoursStart } from './calendar.mjs'
import { stmt } from './common.mjs'
import { cleanGuests } from './guests.mjs'

export async function maintainOperationalData(db) {
  const cutoff = last24HoursStart()
  await stmt(db, `UPDATE orders SET labelReserved=0 WHERE labelReserved=1
    AND status IN ('finalizado','cancelado') AND createdAt<=?`, cutoff).run()
  await cleanGuests(db)
}
