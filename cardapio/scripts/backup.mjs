import { DatabaseSync, backup } from 'node:sqlite'
import { copyFile, mkdir, readFile, writeFile, lstat, access } from 'node:fs/promises'
import { constants, createReadStream } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

async function digestFile(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
function inspect(db) {
  const check = db.prepare('PRAGMA integrity_check').all()
  if (
    check.length !== 1 ||
    Object.values(check[0])[0] !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').all().length
  )
    throw Error('O banco falhou na verificação de integridade.')
  return db
    .prepare('SELECT id FROM assets ORDER BY id')
    .all()
    .map((r) => {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(r.id)) throw Error('Identificador de objeto inválido no banco.')
      return r.id
    })
}
async function newDirectory(path) {
  await mkdir(dirname(path), { recursive: true })
  await mkdir(path, { mode: 0o700 })
}
export async function exportBackup(dataDir, target) {
  await newDirectory(target)
  const source = new DatabaseSync(join(dataDir, 'store.sqlite'), { readOnly: true })
  try {
    await backup(source, join(target, 'store.sqlite'))
  } finally {
    source.close()
  }
  const snapshot = new DatabaseSync(join(target, 'store.sqlite'), { readOnly: true })
  let ids
  try {
    ids = inspect(snapshot)
  } finally {
    snapshot.close()
  }
  await mkdir(join(target, 'objects'), { mode: 0o700 })
  const files = { 'store.sqlite': await digestFile(join(target, 'store.sqlite')) }
  for (const id of ids) {
    const name = 'objects/' + id
    await copyFile(join(dataDir, name), join(target, name), constants.COPYFILE_EXCL)
    files[name] = await digestFile(join(target, name))
  }
  await writeFile(
    join(target, 'manifest.json'),
    JSON.stringify({ version: 1, createdAt: new Date().toISOString(), files }, null, 2),
    { flag: 'wx', mode: 0o600 },
  )
  return ids.length
}
export async function restoreBackup(source, target, { migration = false } = {}) {
  const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'))
  if (manifest.version !== 1 || !manifest.files?.['store.sqlite'])
    throw Error('Manifesto inválido ou backup incompleto.')
  const names = Object.keys(manifest.files)
  for (const name of names) {
    if (name !== 'store.sqlite' && !/^objects\/[a-zA-Z0-9_-]{1,128}$/.test(name))
      throw Error('Entrada inesperada no backup.')
    const file = join(source, name)
    if (!(await lstat(file)).isFile() || (await digestFile(file)) !== manifest.files[name])
      throw Error('Checksum divergente em ' + name)
  }
  const snapshot = new DatabaseSync(join(source, 'store.sqlite'), { readOnly: true })
  try {
    for (const id of inspect(snapshot))
      if (!manifest.files['objects/' + id]) throw Error('Objeto referenciado ausente no manifesto.')
  } finally {
    snapshot.close()
  }
  await newDirectory(target)
  await mkdir(join(target, 'objects'), { mode: 0o700 })
  for (const name of names)
    await copyFile(join(source, name), join(target, name), constants.COPYFILE_EXCL)
  // A restored database may contain old sessions or print jobs already fulfilled at the store.
  const db = new DatabaseSync(join(target, 'store.sqlite'))
  try {
    const clearGuests = !migration && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='guest_sessions'").get()
      ? 'UPDATE orders SET guestId=NULL; DELETE FROM guest_sessions;' : ''
    const revokeServer = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='operational_authority'").get()
      ? "UPDATE operational_authority SET credential=NULL, instance=NULL, holder=NULL, expires=0, pairing=NULL, generation=generation+1, state='REVOKED'; " : ''
    const recoverPrinting = migration
      ? `UPDATE print_jobs SET status=CASE status WHEN 'sending' THEN 'uncertain'
          ELSE CASE reprint WHEN 1 THEN 'reprint_requested' ELSE 'pending' END END,
          leaseHash=NULL,leaseUntil=NULL,attemptId=NULL,message='Migração: conferir os envios de resultado incerto.'
          WHERE status IN ('reserved','sending');
        UPDATE print_attempts SET status=CASE status WHEN 'reserved' THEN 'expired' ELSE 'uncertain' END
          WHERE status IN ('reserved','sending');`
      : `UPDATE print_jobs SET status='uncertain',leaseHash=NULL,leaseUntil=NULL,attemptId=NULL,
          message='Backup restaurado: conferir comandas antes de reimprimir.'
          WHERE status IN ('reserved','sending','pending','reprint_requested');
        UPDATE print_attempts SET status='uncertain' WHERE status IN ('reserved','sending');`
    db.exec(`BEGIN IMMEDIATE; ${revokeServer} ${clearGuests}
      DELETE FROM sessions; UPDATE print_agents SET active=0; ${recoverPrinting} COMMIT;`)
  } finally {
    db.close()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [command, ...args] = process.argv.slice(2)
  try {
    const data = resolve(process.env.CREME_DATA_DIR || '.creme-data')
    if (command === 'export') {
      const target = resolve(args[0] || join('backups', new Date().toISOString().replace(/[:.]/g, '-')))
      await access(join(data, 'store.sqlite'))
      const count = await exportBackup(data, target)
      console.log('Backup verificado em ' + target + ' (' + count + ' imagens enviadas).')
    } else if (command === 'restore' && args.length === 2) {
      await restoreBackup(resolve(args[0]), resolve(args[1]))
      console.log(
        'Restauração verificada. Use CREME_DATA_DIR para abrir a cópia e confira a fila antes de reativar o agente.',
      )
    } else throw Error('Use export [destino novo] ou restore <backup> <destino novo>.')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
