import { stmt } from './common.mjs'
import { calendar, last24HoursStart } from './calendar.mjs'

export async function dashboard(db, at = new Date()) {
  const { day, today, tomorrow } = calendar(at)
  const [counts, units, products, recent] = await db.batch([
    stmt(db, `SELECT count(*) AS orders,
      count(CASE WHEN status='em_preparacao' THEN 1 END) AS preparing,
      count(CASE WHEN status='finalizado' THEN 1 END) AS completed,
      count(CASE WHEN status='cancelado' THEN 1 END) AS cancelled,
      coalesce(sum(CASE WHEN status<>'cancelado' THEN total END),0) AS total,
      coalesce(sum(CASE WHEN status='finalizado' THEN total END),0) AS completedTotal,
      coalesce(sum(CASE WHEN status='cancelado' THEN total END),0) AS cancelledTotal
      FROM orders WHERE createdAt>=? AND createdAt<?`, today, tomorrow),
    stmt(db, `SELECT coalesce(sum(i.quantity),0) AS units FROM orders o JOIN order_items i ON i.orderId=o.id
      WHERE o.createdAt>=? AND o.createdAt<? AND o.status<>'cancelado'`, today, tomorrow),
    stmt(db, `SELECT i.productId AS id,max(i.name) AS name,sum(i.quantity) AS units,sum(i.totalCents) AS total
      FROM orders o JOIN order_items i ON i.orderId=o.id
      WHERE o.createdAt>=? AND o.createdAt<? AND o.status<>'cancelado'
      GROUP BY i.productId ORDER BY units DESC,name,id LIMIT 6`, today, tomorrow),
    stmt(db, 'SELECT count(*) AS total FROM orders WHERE createdAt>?', last24HoursStart(at.getTime())),
  ])
  return {
    day,
    last24Hours: recent.results[0].total,
    summary: { ...counts.results[0], ...units.results[0] },
    products: products.results,
    refreshInMs: Math.max(0, Date.parse(tomorrow) - Date.now()),
  }
}
