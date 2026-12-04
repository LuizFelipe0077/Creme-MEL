import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, useAction, useResource } from './api'
import { Confirm, Feedback } from './UI'

type Command = 'pair' | 'transfer' | 'revoke'
const labels = {
  pair: 'Gerar código de pareamento',
  transfer: 'Transferir servidor',
  revoke: 'Revogar servidor',
}
export function ServerControl() {
  const status = useResource<{
    instance: string | null
    generation: number
    state: string
    mode?: 'cloud'
  }>('server', {
    poll: 8000,
  })
  const [command, setCommand] = useState<Command | null>(null)
  const [expected, setExpected] = useState(0)
  const client = useQueryClient()
  const key = ['private-pairing-code']
  const issued = useQuery<{ code: string; expires: number }>({ queryKey: key, enabled: false })
  const code = issued.data && issued.data.expires > Date.now() ? issued.data.code : ''
  const action = useAction()
  if (status.data?.mode === 'cloud') return null
  return (
    <section className="adm-panel adm-pad">
      <h2>Servidor operacional</h2>
      <p>Estado da conexão · {status.data?.state || 'Verificando…'}</p>
      {status.data &&
        (status.data.instance ? (['transfer', 'revoke'] as const) : (['pair'] as const)).map((c) => (
          <button
            key={c}
            className="adm-btn"
            onClick={() => {
              action.clear()
              client.setQueryData(key, { code: '', expires: 0 })
              setExpected(status.data.generation)
              setCommand(c)
            }}
          >
            {labels[c]}
          </button>
        ))}
      {code && !status.data?.instance && (
        <p>
          Código de uso único válido por cinco minutos{' '}
          <code style={{ overflowWrap: 'anywhere' }}>{code}</code>
        </p>
      )}
      <Feedback error={status.error?.message} />
      {command && status.data && (
        <Confirm
          title={labels[command]}
          message={
            command === 'pair'
              ? 'Gerar um código para esta instalação?'
              : 'A conexão atual será encerrada e a credencial anterior será invalidada.'
          }
          action={labels[command]}
          busy={action.busy}
          error={action.error}
          onClose={() => setCommand(null)}
          onConfirm={() =>
            action.run(
              () =>
                api<{ code?: string }>('server/' + command, 'POST', {
                  generation: expected,
                  confirm: true,
                }),
              'Autorização atualizada.',
              (result) => {
                client.setQueryData(key, { code: result.code || '', expires: Date.now() + 300000 })
                setCommand(null)
              },
            )
          }
        />
      )}
    </section>
  )
}
