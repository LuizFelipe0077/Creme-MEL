import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { exportBackup, restoreBackup } from './backup.mjs'

test('backup consistente recupera catálogo e objetos em pasta nova e exige conferência da fila', async () => {
  const base = await mkdtemp(join(tmpdir(), 'creme-backup-')),
    src = join(base, 'origem'),
    copy = join(base, 'backup'),
    dest = join(base, 'recuperado')
  await mkdir(join(src, 'objects'), { recursive: true })
  const db = new DatabaseSync(join(src, 'store.sqlite'))
  db.exec(await readFile(new URL('../server/migrations/0001_core.sql', import.meta.url), 'utf8'))
  db.exec(await readFile(new URL('../server/migrations/0003_guest_sessions.sql', import.meta.url), 'utf8'))
  db.prepare('INSERT INTO guest_sessions VALUES(?,?,?,?,NULL)').run('cliente', 'hash-teste', Date.now(), Date.now() + 3600000)
  db.exec(
    "INSERT INTO assets VALUES('foto','image/png',5,1,1,'2026-11-22'); INSERT INTO print_jobs(id,printerId,kind,createdAt,updatedAt,status) VALUES('job','production','test','2026-11-22','2026-11-22','pending');",
  )
  db.close()
  await writeFile(join(src, 'objects', 'foto'), 'teste')
  assert.equal(await exportBackup(src, copy), 1)
  await restoreBackup(copy, dest)
  const restored = new DatabaseSync(join(dest, 'store.sqlite'), { readOnly: true })
  assert.equal(restored.prepare('SELECT status FROM print_jobs').get().status, 'uncertain')
  assert.equal(restored.prepare('SELECT count(*) n FROM guest_sessions').get().n, 0)
  restored.close()
  assert.equal(await readFile(join(dest, 'objects', 'foto'), 'utf8'), 'teste')
  const staged = join(base, 'staging')
  await restoreBackup(copy, staged, { migration: true })
  const migrated = new DatabaseSync(join(staged, 'store.sqlite'), { readOnly: true })
  try {
    assert.equal(migrated.prepare('SELECT status FROM print_jobs').get().status, 'pending')
    assert.equal(migrated.prepare('SELECT id FROM guest_sessions').get().id, 'cliente')
  } finally { migrated.close() }
  await assert.rejects(restoreBackup(copy, dest), /EEXIST/)
  await writeFile(join(copy, 'objects', 'foto'), 'corrompido')
  await assert.rejects(restoreBackup(copy, join(base, 'altera')), /Checksum/)
})
