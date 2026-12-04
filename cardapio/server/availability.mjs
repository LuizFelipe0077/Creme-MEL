import defaultNotices from '../src/domain/notice-defaults.json' with { type: 'json' }
export { defaultNotices }
const localTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const minutes = (clock) => {
  const [hour, minute] = clock.split(':').map(Number)
  return hour * 60 + minute
}
export function availability(config, time = Date.now()) {
  const notices = config.consultationNotices ?? defaultNotices
  if (!config.tableOrderingEnabled) return { enabled: false, reason: 'manual', notice: notices.manual }
  let closesAt = null,
    refreshAt = null
  if (config.weeklyHours) {
    const parts = Object.fromEntries(localTime.formatToParts(time).map((p) => [p.type, p.value]))
    const shift = config.weeklyHours[weekdays.indexOf(parts.weekday)]
    const current = Number(parts.hour) * 60 + Number(parts.minute)
    const at = (minute) => Math.floor(time / 60000) * 60000 + (minute - current) * 60000
    if (!shift || current < minutes(shift.open) || current >= minutes(shift.close)) {
      refreshAt = at(shift && current < minutes(shift.open) ? minutes(shift.open) : 1440)
      return { enabled: false, reason: 'scheduled', notice: notices.scheduled, refreshAt }
    }
    closesAt = at(minutes(shift.close))
    refreshAt = closesAt
  }
  if (config.receiving !== 'open')
    return {
      enabled: false,
      reason: 'paused',
      notice: {
        title:
          config.message || (config.receiving === 'closed' ? 'Loja indisponível' : 'Pedidos pausados'),
        message: '',
      },
      refreshAt,
    }
  return { enabled: true, notice: null, closesAt, refreshAt }
}
export function orderingStatus(config) {
  const time = Date.now()
  const { enabled, notice, refreshAt } = availability(config, time)
  return { enabled, notice, refreshInMs: refreshAt == null ? null : refreshAt - time }
}
