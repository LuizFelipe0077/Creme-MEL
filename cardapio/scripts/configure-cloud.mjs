import { writeFile } from 'node:fs/promises'
import { experimental_readRawConfig } from 'wrangler'

const { rawConfig: base } = experimental_readRawConfig({ config: 'server/wrangler.jsonc' })
const id = process.env.CREME_D1_ID?.trim().toLowerCase() ?? ''
const database = process.env.CREME_D1_NAME?.trim() || base.d1_databases[0].database_name
const name = process.env.CREME_WORKER_NAME?.trim() || base.name
const bucket = process.env.CREME_R2_BUCKET?.trim()
const domain = process.env.CREME_CUSTOM_DOMAIN?.trim().toLowerCase()

if (
  !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) ||
  id === base.d1_databases[0].database_id ||
  /^0{8}-/.test(id)
) {
  throw Error('Informe em CREME_D1_ID o ID do banco D1 criado na conta Cloudflare.')
}
if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(name) || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(database)) {
  throw Error('Revise CREME_WORKER_NAME e CREME_D1_NAME.')
}
if (bucket && !/^[a-z0-9](?:[a-z0-9-]{1,61})[a-z0-9]$/.test(bucket)) {
  throw Error('Informe um bucket R2 Standard existente em CREME_R2_BUCKET ou omita a variável.')
}
if (domain && !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
  throw Error('Use somente o hostname da loja em CREME_CUSTOM_DOMAIN.')
}

const config = {
  ...base,
  name,
  vars: { OPERATION_MODE: 'cloud', METRICS_SAMPLE_RATE: '0.01' },
  d1_databases: [{ ...base.d1_databases[0], database_id: id, database_name: database }],
  r2_buckets: bucket ? [{ binding: 'IMAGES', bucket_name: bucket }] : [],
  observability: { enabled: true, logs: { enabled: true, invocation_logs: false } },
  ...(domain && {
    workers_dev: false,
    preview_urls: false,
    routes: [{ pattern: domain, custom_domain: true }],
  }),
}

await writeFile('server/wrangler.production.json', JSON.stringify(config, null, 2) + '\n')
console.log('Configuração cloud-native gerada em server/wrangler.production.json.')
