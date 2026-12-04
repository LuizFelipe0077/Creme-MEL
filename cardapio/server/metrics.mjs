// D1 exposes rows_read and rows_written on query metadata. These samples contain no request payload.
export function monitor(db) {
  const usage = { queries: 0, rowsRead: 0, rowsWritten: 0 }
  function count(n) {
    usage.queries += n
    if (usage.queries > 48) throw Error('Limite interno de consultas D1 por requisição excedido.')
  }
  function track(result) {
    usage.rowsRead += result?.meta?.rows_read || 0
    usage.rowsWritten += result?.meta?.rows_written || 0
    return result
  }
  function wrap(statement) {
    return {
      raw: statement,
      bind(...values) {
        if (values.length > 100) throw Error('D1 parameter budget exceeded.')
        return wrap(statement.bind(...values))
      },
      async first() {
        count(1)
        const result = track(await statement.all())
        return result.results[0] || null
      },
      async all() {
        count(1)
        return track(await statement.all())
      },
      async run() {
        count(1)
        return track(await statement.run())
      },
    }
  }
  return {
    usage,
    db: {
      cacheKey: db,
      prepare(sql) {
        return wrap(db.prepare(sql))
      },
      async batch(statements) {
        count(statements.length)
        return (await db.batch(statements.map((s) => s.raw))).map(track)
      },
    },
  }
}
