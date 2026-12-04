import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availability, defaultNotices } from '../availability.mjs'
const open = { open: '08:00', close: '22:00' },
  monday = { open: '10:30', close: '19:15' }
const base = {
  tableOrderingEnabled: true,
  receiving: 'open',
  hours: 'Expediente informado no cadastro anterior',
}
const week = [open, monday, null, null, null, null, null]
const check = (iso, config = {}) =>
  availability({ ...base, weeklyHours: week, ...config }, Date.parse(iso))
test('expediente em São Paulo, limites exclusivos, dias independentes e prioridade manual', () => {
  assert.equal(check('2026-11-29T10:59:59Z').enabled, false)
  assert.equal(check('2026-11-29T11:00:00Z').enabled, true)
  assert.equal(check('2026-11-30T00:59:59Z').closesAt, Date.parse('2026-11-30T01:00:00Z'))
  assert.equal(check('2026-11-30T01:00:00Z').enabled, false)
  assert.equal(check('2026-11-30T03:00:00Z').enabled, false)
  assert.equal(check('2026-11-30T13:30:00Z').enabled, true)
  assert.equal(check('2026-11-30T22:15:00Z').enabled, false)
  assert.equal(check('2026-12-01T14:30:00Z').enabled, false)
  assert.equal(check('2026-11-29T14:00:00Z', { weeklyHours: week.map(() => null) }).reason, 'scheduled')
  assert.equal(
    check('2026-11-29T14:00:00Z', { tableOrderingEnabled: false }).notice,
    defaultNotices.manual,
  )
  assert.equal(
    check('2026-11-29T05:00:00Z', { tableOrderingEnabled: false }).notice,
    defaultNotices.manual,
  )
  assert.equal(check('2026-11-29T05:00:00Z').notice, defaultNotices.scheduled)
  assert.equal(check('2026-11-29T05:00:00Z', { weeklyHours: null }).enabled, true)
  const blank = { title: '', message: '' }
  assert.equal(
    check('2026-11-29T05:00:00Z', { consultationNotices: { ...defaultNotices, scheduled: blank } })
      .notice,
    blank,
  )
})
