import ts from 'typescript'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

let count = 0
async function check(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name)
    if (item.isDirectory()) {
      if (!item.name.startsWith('.')) await check(path)
      continue
    }
    if (!/\.(mjs|ts|tsx)$/.test(path)) continue
    const code = await readFile(path, 'utf8')
    const source = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true)
    function report(message, offset) {
      const line = source.getLineAndCharacterOfPosition(offset).line + 1
      console.error(path + ':' + line + ' ' + message)
      process.exitCode = 1
    }
    for (const d of source.parseDiagnostics)
      report(ts.flattenDiagnosticMessageText(d.messageText, '\n'), d.start)
    function visit(node) {
      if (node.kind === ts.SyntaxKind.DebuggerStatement) report('Remova o debugger.', node.getStart())
      if (
        ts.isImportDeclaration(node) &&
        dir.split(/[\\/]/)[0] === 'src' &&
        !dir.split(/[\\/]/).includes('qa') &&
        /(?:^|\/)(server|operational-server|print-agent)\//.test(node.moduleSpecifier.text)
      )
        report('Importação privada no frontend.', node.getStart())
      ts.forEachChild(node, visit)
    }
    visit(source)
    count++
  }
}
for (const folder of ['src', 'server', 'operational-server', 'print-agent', 'scripts', 'tests'])
  await check(folder)
console.log(count + ' módulos analisados.')
