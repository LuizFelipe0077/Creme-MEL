import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { usernameSchema, passwordSchema } from './auth.mjs'

const usernameHint = 'Use de 3 a 64 letras sem acento, números ou os sinais . _ @ - no usuário.'
const passwordHint = 'A senha precisa ter de 12 a 128 caracteres.'

export async function ownerCredentials(givenUsername, input = process.stdin, screen = process.stderr) {
  if (givenUsername && !usernameSchema.safeParse(givenUsername).success) throw Error(usernameHint)
  if (givenUsername && process.env.CREME_PASSWORD !== undefined) {
    const password = process.env.CREME_PASSWORD
    if (!passwordSchema.safeParse(password).success) throw Error(passwordHint)
    return { username: givenUsername.trim(), password }
  }
  if (!input.isTTY) throw Error('Abra o iniciador em um terminal interativo para cadastrar sua senha.')

  let maskedLabel = ''
  let prompt
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (maskedLabel) {
        const count = Math.min(prompt.line.length, 32)
        screen.write('\r' + maskedLabel + '*'.repeat(count) + '\x1b[K')
      } else {
        screen.write(chunk)
      }
      done()
    },
  })
  prompt = createInterface({ input, output, terminal: true, historySize: 0 })
  const cancel = new AbortController()
  prompt.once('close', () => cancel.abort())
  prompt.once('SIGINT', () => prompt.close())
  const question = (label) => prompt.question(label, { signal: cancel.signal })
  async function secret(label) {
    maskedLabel = label
    try {
      return await question(label)
    } finally {
      screen.write('\n')
      maskedLabel = ''
    }
  }

  try {
    let username = givenUsername?.trim()
    while (!username) {
      const candidate = (await question('Nome de usuário: ')).trim()
      if (usernameSchema.safeParse(candidate).success) username = candidate
      else screen.write(usernameHint + '\n')
    }
    screen.write('Escolha uma senha de 12 a 128 caracteres. Você verá asteriscos ao digitar.\n')
    for (;;) {
      const password = await secret('Senha: ')
      if (!passwordSchema.safeParse(password).success) {
        screen.write(passwordHint + ' Digite novamente.\n')
        continue
      }
      if (password !== (await secret('Repita a senha: '))) {
        screen.write('As duas senhas precisam ser iguais. Digite a senha novamente.\n')
        continue
      }
      return { username, password }
    }
  } finally {
    prompt.close()
  }
}
