import { formatOrderNumber } from '../domain/order-number'
import { useState } from 'react'
import {
  Cable,
  ClipboardCopy,
  FileText,
  KeyRound,
  Printer as PrinterIcon,
  RefreshCw,
  Settings2,
  Wifi,
} from 'lucide-react'
import { api, useAction, useResource } from './api'
import { Badge, Confirm, Empty, Feedback, Field, Form, Modal, PageTitle, State, useConfirmEdit } from './UI'
import {
  dateTime,
  printLabels,
  type Agent,
  type Printer,
  type Printing as PrintData,
  type Role,
} from './types'
const modeNames = {
  simulator: 'Simulador local',
  network: 'Rede · ESC/POS',
  windows: 'Driver do Windows',
}
function EditPrinter({ initial, onClose }: { initial: Printer; onClose(): void }) {
  const [p, set] = useState(initial),
    a = useAction(),
    [verified, setVerified] = useState(false)
  return (
    <Modal title="Configurar impressora" onClose={onClose}>
      <Form
        busy={a.busy}
        error={a.error}
        onCancel={onClose}
        onSubmit={() =>
          a.run(() => api('printer', 'PATCH', p), 'Configuração de impressão salva.', onClose)
        }
      >
        <Field label="Nome da estação">
          <input
            required
            maxLength={90}
            value={p.name}
            onChange={(e) => set({ ...p, name: e.target.value })}
          />
        </Field>
        <Field label="Modo de impressão">
          <select
            value={p.mode}
            onChange={(e) => set({ ...p, mode: e.target.value as Printer['mode'] })}
          >
            {Object.entries(modeNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        {p.mode === 'network' && (
          <div className="adm-two">
            <Field label="Endereço do equipamento na rede local">
              <input required value={p.host} onChange={(e) => set({ ...p, host: e.target.value })} />
            </Field>
            <Field label="Porta TCP">
              <input
                type="number"
                min="1"
                max="65535"
                required
                value={p.port}
                onChange={(e) => set({ ...p, port: Number(e.target.value) })}
              />
            </Field>
          </div>
        )}
        {p.mode === 'windows' && (
          <Field label="Nome da fila instalada no Windows">
            <input
              required
              value={p.queueName || ''}
              onChange={(e) => set({ ...p, queueName: e.target.value })}
            />
          </Field>
        )}
        <div className="adm-two">
          <Field label="Largura do papel">
            <select
              value={p.paperWidth}
              onChange={(e) => set({ ...p, paperWidth: Number(e.target.value) as 58 | 80 })}
            >
              <option value="58">58 mm</option>
              <option value="80">80 mm</option>
            </select>
          </Field>
          <Field label="Número de vias">
            <input
              type="number"
              min="1"
              max="3"
              required
              value={p.copies}
              onChange={(e) => set({ ...p, copies: Number(e.target.value) })}
            />
          </Field>
        </div>
        <Field label="Intervalo do agente (segundos)">
          <input
            type="number"
            min="5"
            max="120"
            required
            value={p.pollSeconds}
            onChange={(e) => set({ ...p, pollSeconds: Number(e.target.value) })}
          />
        </Field>
        <label className="adm-check">
          <input
            type="checkbox"
            checked={p.cut}
            onChange={(e) => set({ ...p, cut: e.target.checked })}
          />
          Acionar guilhotina compatível
        </label>
        {p.mode !== 'simulator' && (
          <label className="adm-check">
            <input
              required
              type="checkbox"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />
            Conferi o modelo, a conexão e a largura do papel no equipamento.
          </label>
        )}
      </Form>
    </Modal>
  )
}
export function Printing({ role }: { role: Role }) {
  const confirmEdit = useConfirmEdit()
  const q = useResource<PrintData>('printing', { poll: 30000 }),
    a = useAction()
  const [edit, setEdit] = useState(false),
    [newAgent, setNewAgent] = useState(false),
    [agentName, setAgentName] = useState(''),
    [secret, setSecret] = useState('')
  const [credentialOp, setCredentialOp] = useState<{ agent: Agent; action: 'rotate' | 'revoke' } | null>(
    null,
  )
  const [test, setTest] = useState<'connection' | 'test' | 'sample' | null>(null),
    d = q.data
  const lastPrinted = d?.lastPrinted
  const owner = role === 'owner',
    kinds = {
      connection: 'Teste de conexão',
      test: 'Página de teste',
      sample: 'Comanda de exemplo',
      order: 'Pedido',
    }
  return (
    <>
      <PageTitle
        title="Impressão"
        description="Estação de produção, agentes locais e fila de comandas."
        actions={
          <button className="adm-btn" disabled={q.isFetching} onClick={() => q.refetch()}>
            <RefreshCw size={16} />
            Atualizar
          </button>
        }
      />
      <State loading={q.isLoading} error={q.error} retry={q.refetch} />
      <Feedback error={a.error} />
      {d && (
        <>
          <section className="adm-panel adm-pad">
            <div className="adm-section-title">
              <div className="adm-cell-title">
                <span className="adm-thumb">
                  <PrinterIcon size={22} />
                </span>
                <div>
                  <h2>{d.printer.name}</h2>
                  <small>
                    {modeNames[d.printer.mode]} · {d.printer.paperWidth} mm
                  </small>
                </div>
              </div>
              {owner && (
                <button className="adm-btn" onClick={() => confirmEdit('a configuração de impressão', () => setEdit(true))}>
                  <Settings2 size={16} />
                  Configurar
                </button>
              )}
            </div>
            <div className="adm-statsline">
              <div>
                <small>Última tentativa</small>
                <strong>{dateTime(d.attempts?.[0]?.updatedAt)}</strong>
              </div>
              <div>
                <small>Última comanda processada</small>
                <strong>
                  {lastPrinted?.orderNumber
                    ? '#' + formatOrderNumber(lastPrinted.orderNumber) + ' · ' + printLabels[lastPrinted.status]
                    : 'Sem registro'}
                </strong>
              </div>
              <div>
                <small>Trabalhos pendentes</small>
                <strong>{d.pendingCount}</strong>
              </div>
            </div>
            {owner && (
              <div className="adm-actions">
                {(['connection', 'test', 'sample'] as const).map((k, i) => {
                  const Icon = [Wifi, PrinterIcon, FileText][i]
                  return (
                    <button key={k} className="adm-btn" onClick={() => setTest(k)}>
                      <Icon size={15} />
                      {['Testar conexão', 'Imprimir teste', 'Imprimir exemplo'][i]}
                    </button>
                  )
                })}
              </div>
            )}
          </section>
          <section className="adm-panel adm-pad">
            <div className="adm-section-title">
              <h2>Agentes locais</h2>
              {owner && (
                <button
                  className="adm-btn"
                  onClick={() => {
                    setAgentName('')
                    setNewAgent(true)
                  }}
                >
                  <KeyRound size={15} />
                  Credenciar agente
                </button>
              )}
            </div>
            {d.agents.length ? (
              d.agents.map((agent) => {
                const recent =
                  agent.active &&
                  agent.lastSeen &&
                  Date.now() - Date.parse(agent.lastSeen) < Math.max(90000, d.printer.pollSeconds * 4000)
                return (
                  <div key={agent.id} className="adm-list-row">
                    <div>
                      <strong>{agent.name}</strong>
                      <small>Última comunicação · {dateTime(agent.lastSeen)}</small>
                      {agent.details && <small>{agent.details}</small>}
                    </div>
                    <div className="adm-row-actions">
                      <Badge tone={recent ? 'green' : 'neutral'}>
                        {!agent.active
                          ? 'Revogado'
                          : recent
                            ? 'Conectado'
                            : agent.lastSeen
                              ? 'Sem comunicação recente'
                              : 'Aguardando agente'}
                      </Badge>
                      {owner && (
                        <>
                          <button
                            className="adm-link"
                            onClick={() => setCredentialOp({ agent, action: 'rotate' })}
                          >
                            Renovar
                          </button>
                          {agent.active && (
                            <button
                              className="adm-link danger"
                              onClick={() => setCredentialOp({ agent, action: 'revoke' })}
                            >
                              Revogar
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )
              })
            ) : (
              <Empty
                title="Nenhum agente credenciado"
                description="Cadastre o computador que vai processar a fila de impressão."
              />
            )}
          </section>
          <section className="adm-panel">
            <div className="adm-section-title adm-pad">
              <div>
                <h2>Fila e histórico recente</h2>
                <small>Últimas 24 horas</small>
              </div>
            </div>
            {d.jobs.length ? (
              <div className="adm-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Trabalho</th>
                      <th>Data</th>
                      <th>Estado</th>
                      <th>Detalhe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.jobs.map((j) => (
                      <tr key={j.id}>
                        <td>
                          <strong>
                            {kinds[j.kind as keyof typeof kinds] || j.kind}
                            {j.orderNumber ? ' #' + formatOrderNumber(j.orderNumber) : ''}
                          </strong>
                          {j.reprint && <small>Reimpressão</small>}
                        </td>
                        <td>{dateTime(j.createdAt)}</td>
                        <td>
                          <Badge
                            tone={
                              ['failed', 'uncertain'].includes(j.status)
                                ? 'red'
                                : j.status === 'pending'
                                  ? 'gold'
                                  : 'neutral'
                            }
                          >
                            {printLabels[j.status] || j.status}
                          </Badge>
                        </td>
                        <td>{j.message || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="Nenhum trabalho de impressão nas últimas 24 horas" />
            )}
          </section>
          {edit && <EditPrinter initial={d.printer} onClose={() => setEdit(false)} />}
          {test && (
            <Confirm
              title={kinds[test]}
              message={
                'O trabalho será colocado na fila da estação ' +
                d.printer.name +
                ' no modo ' +
                modeNames[d.printer.mode] +
                '.'
              }
              action="Enviar à fila"
              busy={a.busy}
              error={a.error}
              onClose={() => setTest(null)}
              onConfirm={() =>
                a.run(
                  () => api('printing/test', 'POST', { kind: test }),
                  'Trabalho de teste colocado na fila.',
                  () => setTest(null),
                )
              }
            />
          )}
        </>
      )}
      {newAgent && (
        <Modal title="Credenciar agente" onClose={() => setNewAgent(false)}>
          <Form
            busy={a.busy}
            error={a.error}
            onCancel={() => setNewAgent(false)}
            submit="Gerar credencial"
            onSubmit={() =>
              a.run(
                () => api<{ secret: string }>('agents', 'POST', { name: agentName }),
                'Agente credenciado.',
                (result) => {
                  setNewAgent(false)
                  setSecret(result.secret)
                },
              )
            }
          >
            <Field label="Nome do computador ou estação">
              <input
                maxLength={90}
                required
                value={agentName}
                onChange={(e) => setAgentName(e.target.value)}
              />
            </Field>
          </Form>
        </Modal>
      )}
      {credentialOp && (
        <Confirm
          title={credentialOp.action === 'rotate' ? 'Renovar credencial?' : 'Revogar agente?'}
          message={'A credencial atual de ' + credentialOp.agent.name + ' perderá o acesso à fila.'}
          onClose={() => setCredentialOp(null)}
          busy={a.busy}
          error={a.error}
          onConfirm={() =>
            a.run(
              () =>
                credentialOp.action === 'rotate'
                  ? api<{ secret?: string }>('agents/' + credentialOp.agent.id + '/rotate', 'POST', {})
                  : api<{ secret?: string }>('agents/' + credentialOp.agent.id, 'DELETE'),
              'Credencial atualizada.',
              (r) => {
                setCredentialOp(null)
                if (r.secret) setSecret(r.secret)
              },
            )
          }
        />
      )}
      {secret && (
        <Modal
          title="Credencial do agente"
          description="Copie a credencial agora para a configuração protegida do computador de impressão."
          onClose={() => setSecret('')}
        >
          <div className="adm-pad">
            <Field label="Credencial de uso exclusivo do agente">
              <input readOnly value={secret} onFocus={(e) => e.currentTarget.select()} />
            </Field>
            <Feedback error={a.error} />
          </div>
          <div className="adm-bottom">
            <button
              className="adm-btn"
              onClick={() => a.run(() => navigator.clipboard.writeText(secret), 'Credencial copiada.')}
            >
              <ClipboardCopy size={15} />
              Copiar
            </button>
            <button className="adm-btn primary" onClick={() => setSecret('')}>
              Concluir
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
