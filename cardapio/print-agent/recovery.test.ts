import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PrintStation } from './runtime.ts'
import { configSchema } from './contracts.ts'

test('reconexão confirma a tentativa salva sem voltar a emitir a comanda', async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'creme-retry-'))
  const cfg = configSchema.parse({ backend: 'http://localhost:8787', stateDirectory })
  const paths: string[] = []
  let first = true,
    attempts = 0
  const job = {
    id: 'id-teste',
    leaseToken: 'reserva',
    kind: 'test',
    printer: { id: 'p', mode: 'simulator', name: 'Bancada', paperWidth: 58, copies: 1, cut: false },
    order: null,
  }
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    const path = url.pathname
    paths.push(path)
    if (path.endsWith('/claim')) {
      const answer = first ? job : null
      first = false
      return Response.json({ job: answer })
    }
    if (path.endsWith('/result') && ++attempts === 1) throw Error('Sem conexão após emissão')
    return Response.json({})
  })
  const s = new PrintStation(cfg, 'token-de-teste')
  await assert.rejects(s.tick(), /Sem conexão/)
  assert.equal((await new PrintStation(cfg, 'token-de-teste').tick()).status, 'idle')
  assert.equal(paths.filter((p) => p.endsWith('/start')).length, 1)
  assert.equal(attempts, 2)
  assert.deepEqual(await readdir(join(stateDirectory, 'confirmações')), [])
  assert.deepEqual(await readdir(join(stateDirectory, 'simulacoes')), ['id-teste.txt'])
})
test('uma tentativa interrompida é reportada como incerta e uma reserva expirada segue para conferência local', async (t) => {
  const stateDirectory = await mkdtemp(join(tmpdir(), 'creme-uncertain-'))
  const cfg = configSchema.parse({ backend: 'http://127.0.0.1:8787', stateDirectory })
  const journal = join(stateDirectory, 'confirmações')
  await mkdir(journal)
  await writeFile(
    join(journal, 'ab.json'),
    JSON.stringify({
      id: 'ab',
      leaseToken: 'reserva',
      status: 'uncertain',
      message: 'Emissão interrompida.',
    }),
  )
  t.mock.method(globalThis, 'fetch', async (url: URL, options: RequestInit) => {
    if (url.pathname.endsWith('/result')) {
      assert.equal(JSON.parse(String(options.body)).status, 'uncertain')
      return Response.json({}, { status: 409 })
    }
    return Response.json({ job: null })
  })
  const station = new PrintStation(cfg, 'token-de-teste')
  assert.equal((await station.tick()).status, 'idle')
  const log = JSON.parse(await readFile(join(stateDirectory, 'conferencia', 'ab.json'), 'utf8'))
  assert.equal(log.status, 'uncertain')
  assert.equal(log.leaseToken, undefined)
})
