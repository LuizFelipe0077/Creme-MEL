import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sanitizeImage } from '../server/images.mjs'
import { now, uid } from '../server/common.mjs'

const [source, directory] = process.argv.slice(2)
if (!source || !directory) throw Error('Uso: npm run cloud:photo -- FOTO DIRETORIO_NOVO')
const metadata = await stat(source)
if (!metadata.isFile() || metadata.size > 4_000_000) throw Error('Escolha um JPEG ou PNG de até 4 MB.')
const photo = await sanitizeImage(new Uint8Array(await readFile(source)))
const id = uid()
await mkdir(directory, { mode: 0o700 })
await writeFile(join(directory, id), photo.data, { flag: 'wx', mode: 0o600 })
await writeFile(
  join(directory, 'cloud-image.sql'),
  `INSERT INTO assets(id,mime,bytes,width,height,createdAt) VALUES('${id}','${photo.mime}',${photo.data.length},${photo.width},${photo.height},'${now()}');\n`,
  { flag: 'wx', mode: 0o600 },
)
console.log('Chave R2:', id)
console.log('Tipo:', photo.mime)
console.log('Referência para o catálogo:', '/api/media/' + id)
