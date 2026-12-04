import { writeFile } from 'node:fs/promises'
import { localEnv } from './local-db.mjs'
import { relative, isAbsolute, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { saveUser, hashPassword, generateAccessKey, usernameSchema } from './auth.mjs'
import { agentSecret } from './printing.mjs'
import { one, uid, now } from './common.mjs'
import { ownerCredentials } from './owner-prompt.mjs'
const hasOwner = (db) => one(db, "SELECT 1 FROM users WHERE active=1 AND role='owner'")

async function firstAccess(db) {
  if (await hasOwner(db)) return
  console.log('Primeiro acesso · cadastre o proprietário da loja neste computador.')
  const credentials = await ownerCredentials()
  try {
    await saveUser(db, 'CLI local', null, { ...credentials, role: 'owner' }, { firstOwner: true })
  } catch (error) {
    if (!(await hasOwner(db))) throw error
    console.log('O proprietário já foi cadastrado em outra janela. Entre com a conta cadastrada.')
    return
  }
  console.log(`Cadastro concluído. Entre no painel com o usuário ${credentials.username} e a senha que você escolheu.`)
}
const [cmd, arg, out, keyFile, newRole = 'owner'] = process.argv.slice(2)
let env
try {
  if (cmd === 'cloud-key') {
    const username = usernameSchema.parse(arg)
    if (!out || !keyFile || !['owner', 'operator'].includes(newRole))
      throw Error('Uso: node server/cli.mjs cloud-key USUARIO SQL_PRIVADO JSON_PRIVADO [owner|operator]')
    const root = fileURLToPath(new URL('../../', import.meta.url))
    for (const path of [out, keyFile]) {
      const subpath = relative(root, resolve(path))
      if (!subpath.startsWith('..' + sep) && !isAbsolute(subpath))
        throw Error('Guarde o SQL e a credencial fora do repositório.')
    }
    if (resolve(out).toLowerCase() === resolve(keyFile).toLowerCase())
      throw Error('Use caminhos distintos para o SQL e para a credencial.')
    const { hash, password } = await generateAccessKey()
    await writeFile(keyFile, JSON.stringify({ username, password }) + '\n', { flag: 'wx', mode: 0o600 })
    await writeFile(out, `INSERT INTO users(id,username,hash,role,active,createdAt)
VALUES('${uid()}','${username}','${hash}','${newRole}',1,'${now()}')
ON CONFLICT(username) DO UPDATE SET hash=excluded.hash;
DELETE FROM sessions WHERE userId=(SELECT id FROM users WHERE username='${username}');\n`, { flag: 'wx', mode: 0o600 })
    console.log('SQL e chave aleatória foram gravados nos arquivos privados informados.')
  } else if (cmd === 'cloud-owner') {
    if (!arg || !out) throw Error('Uso: node server/cli.mjs cloud-owner USUARIO CAMINHO_SQL_PRIVADO')
    const { username, password } = await ownerCredentials(arg)
    const hash = await hashPassword(password)
    // The output contains a password hash and must remain outside the repository.
    await writeFile(
      out,
      `INSERT INTO users(id,username,hash,role,active,createdAt) VALUES('${uid()}','${username}','${hash}','owner',1,'${now()}');\n`,
      { flag: 'wx', mode: 0o600 },
    )
    console.log('SQL de provisionamento criado no arquivo privado informado.')
  } else {
    env = localEnv()
    if (cmd === 'has-owner') {
      process.exitCode = (await hasOwner(env.DB)) ? 0 : 3
    } else if (cmd === 'first-access') {
      await firstAccess(env.DB)
    } else if (cmd === 'owner' && arg) {
      const credentials = await ownerCredentials(arg)
      const old = await one(env.DB, 'SELECT id FROM users WHERE username=?', credentials.username)
      await saveUser(env.DB, 'CLI local', old?.id || null, {
        ...credentials,
        role: 'owner',
        active: true,
      })
      console.log(
        'Acesso de proprietário configurado. Sessões anteriores desse usuário foram encerradas.',
      )
    } else if (cmd === 'agent' && arg) {
      const data = await agentSecret(env.DB, 'CLI local', null, { name: arg })
      console.log(JSON.stringify(data))
    } else if (cmd === 'migrate') {
      console.log('Banco e catálogo prontos.')
    } else
      throw Error(
        'Comandos: first-access | has-owner | migrate | owner USUARIO | agent NOME | cloud-owner USUARIO ARQUIVO | cloud-key USUARIO SQL JSON [owner|operator]',
      )
  }
} catch (e) {
  if (e.name === 'AbortError') {
    console.log('Cadastro cancelado.')
    process.exitCode = 130
  } else {
    console.error('Falha:', e.message)
    process.exitCode = 1
  }
} finally {
  env?.close()
}
