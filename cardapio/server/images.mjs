import jpeg from 'jpeg-js'
import { decode, encode, hasPngSignature, convertIndexedToRgb } from 'fast-png'
import { bytes, uid, now, fail, HttpError, one, stmt, audit, settings, required } from './common.mjs'

// Discard ancillary chunks (EXIF, comments, profiles) before letting the PNG decoder read them.
async function readPng(source) {
  if (source.length < 33) fail(422, 'PNG incompleto.')
  const view = new DataView(source.buffer, source.byteOffset, source.byteLength)
  const width = view.getUint32(16),
    height = view.getUint32(20)
  if (
    !width ||
    !height ||
    width * height > 4000000 ||
    Math.max(width, height) > 8192 ||
    source[28] !== 0
  )
    fail(422, 'Use PNG sem entrelaçamento, com até 4 megapixels.')
  const chunks = [source.subarray(0, 8)],
    compressed = []
  let ended = false
  for (let off = 8; off + 12 <= source.length; ) {
    const length = view.getUint32(off),
      end = off + 12 + length
    if (end > source.length) fail(422, 'PNG inválido.')
    const tag = String.fromCharCode(...source.subarray(off + 4, off + 8))
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(tag)) chunks.push(source.subarray(off, end))
    if (tag === 'IDAT') compressed.push(source.subarray(off + 8, end - 4))
    if (tag === 'IEND') {
      ended = true
      break
    }
    off = end
  }
  if (!ended || !compressed.length) fail(422, 'PNG incompleto.')
  const inflated = new Blob(compressed)
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader()
  let size = 0
  const max = height * (1 + Math.ceil(width * 8))
  while (true) {
    const { done, value } = await inflated.read()
    if (done) break
    size += value.length
    if (size > max) {
      await inflated.cancel()
      fail(422, 'Dados PNG inválidos.')
    }
  }
  const png = decode(new Uint8Array(await new Blob(chunks).arrayBuffer()), { checkCrc: true })
  if (png.palette) {
    const data = convertIndexedToRgb(png)
    return { width, height, data, channels: data.length / (width * height) }
  }
  if (png.depth !== 8) fail(422, 'Use PNG RGB/RGBA de 8 bits.')
  return png
}
export async function sanitizeImage(source) {
  try {
    const png = hasPngSignature(source)
    if (!png && !(source[0] === 255 && source[1] === 216 && source[2] === 255))
      fail(415, 'Apenas imagens JPEG ou PNG são aceitas.')
    const im = png
      ? await readPng(source)
      : jpeg.decode(source, {
          useTArray: true,
          tolerantDecoding: false,
          maxResolutionInMP: 4,
          maxMemoryUsageInMB: 64,
        })
    const ratio = Math.min(1, 1200 / Math.max(im.width, im.height)),
      width = Math.max(1, Math.round(im.width * ratio)),
      height = Math.max(1, Math.round(im.height * ratio)),
      rgba = new Uint8Array(width * height * 4),
      channels = im.channels || 4
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i =
            (Math.min(im.height - 1, Math.floor(y / ratio)) * im.width +
              Math.min(im.width - 1, Math.floor(x / ratio))) *
            channels,
          j = (y * width + x) * 4
        rgba[j] = im.data[i]
        rgba[j + 1] = channels < 3 ? im.data[i] : im.data[i + 1]
        rgba[j + 2] = channels < 3 ? im.data[i] : im.data[i + 2]
        rgba[j + 3] = channels === 2 ? im.data[i + 1] : channels === 4 ? im.data[i + 3] : 255
      }
    const alpha = png && (channels === 2 || channels === 4),
      data = alpha
        ? encode({ width, height, channels: 4, data: rgba })
        : jpeg.encode({ width, height, data: rgba }, 82).data
    return { data, mime: alpha ? 'image/png' : 'image/jpeg', width, height }
  } catch (e) {
    if (e instanceof HttpError) throw e
    fail(422, 'Não foi possível decodificar a imagem. Use um JPEG ou PNG válido.')
  }
}
export async function upload(env, req, user) {
  if (!env.IMAGES) fail(503, 'O armazenamento de fotos ainda não foi configurado.', 'MEDIA_UNAVAILABLE')
  const db = env.DB,
    max = (await settings(db)).uploadMaxBytes
  if (!/^multipart\/form-data;/i.test(req.headers.get('content-type') || ''))
    fail(415, 'Selecione um arquivo de imagem.')
  const buffer = await bytes(req, max + 8192)
  const form = await new Response(buffer, {
    headers: { 'Content-Type': req.headers.get('content-type') },
  })
    .formData()
    .catch(() => fail(422, 'Formulário de imagem inválido.'))
  const file = form.get('file')
  if (!file || typeof file === 'string' || file.size > max)
    fail(422, 'O tamanho do arquivo excede o limite permitido.')
  const source = new Uint8Array(await file.arrayBuffer())
  const extension = /\.(png|jpe?g)$/i.exec(file.name)?.[1].toLowerCase()
  const actual = source.length >= 8 && hasPngSignature(source) ? 'image/png'
    : source[0] === 255 && source[1] === 216 && source[2] === 255 ? 'image/jpeg' : ''
  if (!extension || !actual || (extension === 'png' ? 'image/png' : 'image/jpeg') !== actual ||
      (file.type && file.type !== 'application/octet-stream' && file.type !== actual))
    fail(415, 'O nome, o formato e o tipo do arquivo precisam corresponder a uma imagem PNG ou JPEG.')
  const im = await sanitizeImage(source),
    id = uid()
  await env.IMAGES.put(id, im.data, { httpMetadata: { contentType: im.mime } })
  try {
    await db.batch([
      stmt(
        db,
        'INSERT INTO assets VALUES(?,?,?,?,?,?)',
        id,
        im.mime,
        im.data.length,
        im.width,
        im.height,
        now(),
      ),
      audit(db, user, 'image.upload', id),
    ])
  } catch (e) {
    await env.IMAGES.delete(id)
    throw e
  }
  return { url: '/api/media/' + id, width: im.width, height: im.height, mime: im.mime }
}
export async function media(env, id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) fail(404, 'Imagem ausente.')
  const meta = required(await one(env.DB, 'SELECT mime FROM assets WHERE id=?', id), 'Imagem ausente.')
  if (!env.IMAGES) fail(503, 'O armazenamento de fotos ainda não foi configurado.', 'MEDIA_UNAVAILABLE')
  const obj = required(await env.IMAGES.get(id), 'Imagem ausente.')
  return new Response(obj.body, {
    headers: {
      'Content-Type': meta.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    },
  })
}
