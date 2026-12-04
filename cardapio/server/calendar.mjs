const zone = 'America/Sao_Paulo'
export const last24HoursStart = (time = Date.now()) => new Date(time - 24 * 60 * 60 * 1000).toISOString()

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
function localParts(date) {
  return Object.fromEntries(
    clock
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value]),
  )
}
export function localDay(d) {
  const p = localParts(d)
  return p.year + '-' + p.month + '-' + p.day
}
function shift(day, n) {
  const t = new Date(day + 'T12:00:00Z')
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
function boundary(day) {
  const target = Date.parse(day + 'T00:00:00Z')
  let ms = target
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(ms)),
      represented = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
    ms += target - represented
  }
  return new Date(ms).toISOString()
}
export function calendar(at = new Date()) {
  const day = localDay(at)
  return {
    day,
    today: boundary(day),
    tomorrow: boundary(shift(day, 1)),
  }
}
