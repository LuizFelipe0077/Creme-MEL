import { activeFixture } from '../server/tests/active-fixture.mjs'
import { localEnv } from '../server/local-db.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (!process.env.CREME_QA_PASSWORD || !process.env.CREME_QA_USERNAME)
  throw Error('Inicie pelo Playwright.')
const directory = await mkdtemp(join(tmpdir(), 'creme-mel-suite-'))
const env = {
  ...process.env,
  CREME_DATA_DIR: directory,
  CREME_PORT: process.env.CREME_QA_PORT || '4174',
}
const owner = spawnSync(process.execPath, ['server/cli.mjs', 'owner', process.env.CREME_QA_USERNAME], {
  env: { ...env, CREME_PASSWORD: process.env.CREME_QA_PASSWORD },
  encoding: 'utf8',
  windowsHide: true,
})
if (owner.status !== 0)
  throw Error('Não foi possível preparar o banco isolado de testes: ' + owner.stderr)
const fixture = localEnv(directory)
if (!process.env.CREME_QA_OFFLINE) await activeFixture(fixture.DB)
fixture.close()
const api = spawn(process.execPath, ['server/local.mjs'], { env, stdio: 'inherit', windowsHide: true })
api.once('exit', (code) => {
  process.exitCode = code ?? 0
})
process.once('SIGTERM', () => api.kill())
process.once('SIGINT', () => api.kill())
