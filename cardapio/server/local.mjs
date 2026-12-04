import { createServer } from 'node:http'
import { createServer as createSecureServer } from 'node:https'
import { Readable } from 'node:stream'
import { createReadStream } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { localEnv, root } from './local-db.mjs'
import { maintainOperationalData } from './retention.mjs'
import { handle } from './api.mjs'
const env = localEnv(),
  port = Number(process.env.CREME_PORT || 8787),
  host = process.env.CREME_HOST || '127.0.0.1',
  dist = join(root, 'dist')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
}
const cert = process.env.CREME_TLS_CERT,
  key = process.env.CREME_TLS_KEY
if (Boolean(cert) !== Boolean(key)) throw Error('Informe CREME_TLS_CERT e CREME_TLS_KEY juntos.')
const protocol = cert ? 'https' : 'http'
const listener = async (req, res) => {
  try {
    const url = new URL(req.url, protocol + '://' + (req.headers.host || '127.0.0.1'))
    if (
      ['127.0.0.1', 'localhost', '::1'].includes(host) &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    ) {
      res.writeHead(403)
      res.end()
      return
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const method = req.method || 'GET',
        request = new Request(url, {
          method,
          headers: req.headers,
          ...(['GET', 'HEAD'].includes(method) ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
        })
      const response = await handle(request, {
        ...env,
        LEASE_SECONDS: process.env.LEASE_SECONDS,
        CLIENT_IP: req.socket.remoteAddress || 'loopback',
      })
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (response.body) Readable.fromWeb(response.body).pipe(res)
      else res.end()
      return
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405)
      res.end()
      return
    }
    const pathname = decodeURIComponent(url.pathname)
    let file = resolve(dist, '.' + pathname)
    if (file !== dist && !file.startsWith(dist + sep)) {
      res.writeHead(404)
      res.end()
      return
    }
    let data = await stat(file).catch(() => null)
    if (!data?.isFile() && !extname(pathname)) {
      file = join(dist, 'index.html')
      data = await stat(file).catch(() => null)
    }
    if (!data?.isFile()) {
      res.writeHead(404)
      res.end('Arquivo ausente. Execute npm run build na pasta cardapio.')
      return
    }
    res.writeHead(200, {
      'Content-Type': mime[extname(file)] || 'application/octet-stream',
      'Content-Length': data.size,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': pathname.startsWith('/assets/')
        ? 'public,max-age=31536000,immutable'
        : 'no-cache',
    })
    if (req.method === 'HEAD') res.end()
    else
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res)
  } catch {
    if (!res.headersSent) res.writeHead(500)
    res.end('Falha ao atender a solicitação.')
  }
}
const server = cert
  ? createSecureServer(
      { cert: await readFile(cert), key: await readFile(key), minVersion: 'TLSv1.2' },
      listener,
    )
  : createServer(listener)
const maintain = () => maintainOperationalData(env.DB)
  .catch((error) => console.error('Falha na manutenção de pedidos e registros operacionais.', error))
await maintain()
const sweep = setInterval(maintain, 60_000)
sweep.unref()
server.once('close', () => clearInterval(sweep))
server.requestTimeout = 30000
server.listen(port, host, () => {
  const hostname = host.includes(':') ? '[' + host + ']' : host
  const url = protocol + '://' + hostname + ':' + server.address().port
  console.log('Creme & Mel disponível em ' + url)
  process.send?.({ type: 'listening', url })
})
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () =>
    server.close(() => {
      env.close()
      process.exit()
    }),
  )
