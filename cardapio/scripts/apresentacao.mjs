import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'

// Package the same React application in one file for presenting without a server.
const mediaDir = 'public/images'
const media = {}
for (const name of await readdir(mediaDir)) {
  if (!/\.(webp|png)$/i.test(name)) continue
  const contents = await readFile(join(mediaDir, name))
  const mime = name.endsWith('.png') ? 'image/png' : 'image/webp'
  media[name] = 'data:' + mime + ';base64,' + contents.toString('base64')
}
const result = await build({
  mode: 'portable',
  logLevel: 'error',
  define: { __MENU_MEDIA__: JSON.stringify(media) },
  build: {
    write: false,
    copyPublicDir: false,
    modulePreload: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const js = result.output.find((file) => file.type === 'chunk' && file.isEntry)
const css = result.output.find((file) => file.fileName.endsWith('.css'))
const html = result.output.find((file) => file.fileName === 'index.html')
if (!js || !css || !html) throw Error('A compilação de apresentação está incompleta.')
const presentation = html.source
  .replace(
    /<script\b[^>]*\bsrc="[^"]*"[^>]*><\/script>/,
    () => '<script type="module">' + js.code.replace(/<\/script/gi, '<\\/script') + '</script>',
  )
  .replace(/<link\b[^>]*rel="stylesheet"[^>]*>/, () => '<style>' + css.source + '</style>')
  .replace('href="/images/favicon.png"', () => 'href="' + media['favicon.png'] + '"')
  .replace('content="/images/hero.webp"', () => 'content="' + media['hero.webp'] + '"')
await writeFile('dist/Creme-e-Mel.html', presentation)
console.log('Apresentação offline disponível em dist/Creme-e-Mel.html.')
