import { ServerControl } from './ServerControl'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { KeyRound, Pencil, Plus } from 'lucide-react'
import { api, useAction, useResource } from './api'
import { Badge, Confirm, Empty, Feedback, Field, Form, Modal, PageTitle, State, useConfirmEdit } from './UI'
import { NoticeSettings, WeeklyHours } from './BusinessSettings'
import { ImageField } from './ImageField'
import {
  dateTime,
  type AdminUser,
  type AuditEntry,
  type Settings as StoreSettings,
  type Role,
} from './types'
const PrintMenuSettings = lazy(() => import('../features/print-menu/PrintMenuSettings'))

function UserEditor({ user, onClose }: { user: AdminUser | null; onClose(): void }) {
  const [name, setName] = useState(user?.username || ''),
    [role, setRole] = useState<Role>(user?.role || 'operator'),
    [password, setPassword] = useState(''),
    [active, setActive] = useState(user?.active ?? true),
    a = useAction()
  return (
    <Modal title={user ? 'Editar usuário' : 'Novo usuário'} onClose={onClose}>
      <Form
        busy={a.busy}
        error={a.error}
        onCancel={onClose}
        submit="Salvar usuário"
        onSubmit={() =>
          a.run(
            () =>
              api('users' + (user ? '/' + user.id : ''), user ? 'PATCH' : 'POST', {
                username: name,
                role,
                active,
                ...(password ? { password } : {}),
              }),
            'Acesso atualizado.',
            onClose,
          )
        }
      >
        <Field label="Usuário">
          <input
            required
            pattern="[a-zA-Z0-9_.@\-]{3,64}"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Permissão">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="owner">Proprietário</option>
            <option value="operator">Operador</option>
          </select>
        </Field>
        <Field label={user ? 'Nova senha (opcional)' : 'Senha'} hint="De 12 a 128 caracteres.">
          <input
            type="password"
            minLength={12}
            maxLength={128}
            required={!user}
            value={password}
            autoComplete="new-password"
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <label className="adm-check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Acesso ativo
        </label>
        {user && <p className="adm-muted">Salvar alterações encerra as sessões desse usuário.</p>}
      </Form>
    </Modal>
  )
}
function RecentAudit() {
  const audit = useQuery({
    queryKey: ['admin', 'audit'],
    queryFn: async () => {
      const startedAt = performance.now()
      const { logs } = await api<{ logs: (AuditEntry & { expiresInMs: number })[] }>('audit')
      return logs.map((entry) => ({ ...entry, deadline: startedAt + entry.expiresInMs }))
    },
    refetchInterval: 60_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    retry: false,
  })
  const [time, setTime] = useState(() => performance.now())
  const entries = audit.data?.filter((entry) => entry.deadline > Math.max(time, performance.now()))
  const deadline = Math.min(...(entries?.map((entry) => entry.deadline) ?? []))
  const { refetch } = audit
  useEffect(() => {
    if (!Number.isFinite(deadline)) return
    const timer = setTimeout(() => {
      setTime(performance.now())
      void refetch()
    }, Math.max(1, Math.ceil(deadline - performance.now())))
    return () => clearTimeout(timer)
  }, [deadline, refetch])
  return (
    <section className="adm-panel adm-pad">
      <h2>Auditoria recente <small className="adm-muted">— Últimas 24 horas</small></h2>
      <State loading={audit.isLoading} error={audit.error} retry={refetch} />
      {entries?.length === 0 && !audit.error && (
        <p className="adm-muted">Nenhuma atividade registrada nas últimas 24 horas.</p>
      )}
      {entries?.map((l) => (
        <div className="adm-list-row" key={l.id}>
          <div>
            <strong>{l.action}</strong>
            <small>{l.actor} · {l.target}</small>
          </div>
          <small>{dateTime(l.createdAt)}</small>
        </div>
      ))}
    </section>
  )
}
function Security() {
  const confirmEdit = useConfirmEdit()
  const users = useResource<{ users: AdminUser[] }>('users'),
    [edit, setEdit] = useState<AdminUser | null | undefined>(undefined)
  return (
    <>
      <ServerControl />
      <section className="adm-panel adm-pad">
        <div className="adm-section-title">
          <h2>Usuários e permissões</h2>
          <button className="adm-btn" onClick={() => setEdit(null)}>
            <Plus size={15} />
            Novo usuário
          </button>
        </div>
        <State loading={users.isLoading} error={users.error} retry={users.refetch} />
        {users.data?.users.map((u) => (
          <div className="adm-list-row" key={u.id}>
            <div>
              <strong>{u.username}</strong>
              <small>{u.role === 'owner' ? 'Proprietário' : 'Operador'}</small>
            </div>
            <div className="adm-row-actions">
              <Badge tone={u.active ? 'green' : 'neutral'}>{u.active ? 'Ativo' : 'Inativo'}</Badge>
              <button
                className="adm-icon"
                aria-label={'Editar ' + u.username}
                onClick={() => confirmEdit('o usuário “' + u.username + '”', () => setEdit(u))}
              >
                <Pencil size={16} />
              </button>
            </div>
          </div>
        ))}
      </section>
      <RecentAudit />
      {edit !== undefined && <UserEditor user={edit} onClose={() => setEdit(undefined)} />}
    </>
  )
}
function OrderingControl({
  enabled,
  notices,
}: {
  enabled: boolean
  notices: StoreSettings['consultationNotices']
}) {
  const [confirm, setConfirm] = useState<boolean | null>(null)
  const action = useAction()
  return (
    <section className="adm-panel adm-pad adm-qr-settings">
      <div className="adm-section-title">
        <div>
          <h2>Pedidos pelo QR Code</h2>
          <p>Permite que os clientes façam pedidos diretamente pelo cardápio das mesas.</p>
        </div>
        <button
          type="button"
          className="adm-btn adm-ordering-switch"
          role="switch"
          aria-checked={enabled}
          aria-label="Pedidos pelo QR Code"
          onClick={() => {
            action.clear()
            setConfirm(!enabled)
          }}
        >
          {enabled ? 'Ativado' : 'Desativado'}
        </button>
      </div>
      {confirm !== null && (
        <Confirm
          title={confirm ? 'Reativar pedidos pelo cardápio?' : 'Desativar pedidos pelo cardápio?'}
          message={
            confirm
              ? 'Os clientes poderão voltar a adicionar produtos ao carrinho e enviar pedidos diretamente pelo QR Code.'
              : 'Os clientes continuarão visualizando os produtos e preços, mas não poderão enviar novos pedidos pelo QR Code. Os pedidos já recebidos permanecerão disponíveis para atendimento e impressão.'
          }
          action={confirm ? 'Reativar pedidos' : 'Desativar pedidos'}
          busy={action.busy}
          error={action.error}
          onClose={() => setConfirm(null)}
          onConfirm={() =>
            action.run(
              () => api('settings/table-ordering', 'PATCH', { enabled: confirm }),
              confirm ? 'Pedidos pelo QR Code ativados.' : 'Pedidos pelo QR Code desativados.',
              () => setConfirm(null),
            )
          }
        />
      )}
      <NoticeSettings initial={notices} />
    </section>
  )
}
function EditSettings({ initial, tab }: { initial: StoreSettings; tab: string }) {
  const [s, set] = useState(initial),
    a = useAction(),
    [imgBusy, setImgBusy] = useState(false)
  function patch<K extends keyof StoreSettings>(k: K, v: StoreSettings[K]) {
    set((p) => ({ ...p, [k]: v }))
  }
  return (
    <section className="adm-panel">
      <Form
        busy={a.busy || imgBusy}
        error={a.error}
        submit="Salvar configurações"
        onSubmit={() => {
          const { defaultFulfillmentMode, orderAutoFinalize, ...draft } = s
          const changes = tab === 'Pedidos' ? { ...draft, orderAutoFinalize } : draft
          void a.run(() => api('settings', 'PATCH', changes), 'Configurações salvas.')
        }}
      >
        {tab === 'Geral' && (
          <>
            <Field label="Nome da loja">
              <input
                value={s.name}
                required
                maxLength={100}
                onChange={(e) => patch('name', e.target.value)}
              />
            </Field>
            <ImageField
              label="Logotipo da loja"
              value={s.logoUrl}
              onChange={(url) => patch('logoUrl', url)}
              onBusy={setImgBusy}
            />
            <Field label="Sobre a sorveteria">
              <textarea
                maxLength={2000}
                value={s.about}
                onChange={(e) => patch('about', e.target.value)}
              />
            </Field>
            <Field
              label="Horário informado anteriormente"
              hint="Texto informativo preservado. A programação semanal é definida acima."
            >
              <input maxLength={250} value={s.hours} onChange={(e) => patch('hours', e.target.value)} />
            </Field>
            <Field
              label="Limite da foto enviada (kB)"
              hint="Aplicado ao arquivo depois de preparado pelo editor."
            >
              <input
                type="number"
                required
                min="100"
                max="4000"
                value={Math.round(s.uploadMaxBytes / 1000)}
                onChange={(e) => patch('uploadMaxBytes', Number(e.target.value) * 1000)}
              />
            </Field>
          </>
        )}
        {tab === 'Pedidos' && (
          <>
            <div className="adm-callout">
              <label className="adm-check">
                <input
                  type="checkbox"
                  checked={s.orderAutoFinalize.enabled}
                  onChange={(e) => patch('orderAutoFinalize', {
                    minutes: Number.isInteger(s.orderAutoFinalize.minutes) &&
                      s.orderAutoFinalize.minutes >= 1 && s.orderAutoFinalize.minutes <= 480
                      ? s.orderAutoFinalize.minutes
                      : initial.orderAutoFinalize.minutes,
                    enabled: e.target.checked,
                  })}
                />
                Ativar temporizador de finalização
              </label>
              {s.orderAutoFinalize.enabled && (
                <Field
                  label="Finalizar automaticamente após (minutos)"
                  hint="O prazo conta desde o envio, inclusive para pedidos já em preparação. Ao vencer, o pedido é marcado como finalizado e o cliente recebe a atualização."
                >
                  <input
                    type="number"
                    min={1}
                    max={480}
                    required
                    value={s.orderAutoFinalize.minutes || ''}
                    onChange={(e) => patch('orderAutoFinalize', {
                      ...s.orderAutoFinalize, minutes: Number(e.target.value),
                    })}
                  />
                </Field>
              )}
            </div>
            <Field
              label="Validade de Meus pedidos (horas)"
              hint="Contada a partir do último pedido enviado pelo cliente."
            >
              <input
                type="number"
                required
                min="1"
                max="24"
                value={s.guestHistoryHours}
                onChange={(e) => patch('guestHistoryHours', Number(e.target.value))}
              />
            </Field>
            <Field label="Recebimento de pedidos">
              <select
                value={s.receiving}
                onChange={(e) => patch('receiving', e.target.value as StoreSettings['receiving'])}
              >
                <option value="open">Recebendo pedidos</option>
                <option value="paused">Pedidos pausados</option>
                <option value="closed">Loja indisponível</option>
              </select>
            </Field>
            <Field label="Mensagem de indisponibilidade">
              <textarea
                maxLength={350}
                value={s.message}
                onChange={(e) => patch('message', e.target.value)}
              />
            </Field>
            <Field
              label="Estimativa de preparo (minutos)"
              hint="Deixe em branco quando a loja não usar uma estimativa."
            >
              <input
                type="number"
                min="0"
                max="480"
                value={s.estimatedMinutes ?? ''}
                onChange={(e) =>
                  patch('estimatedMinutes', e.target.value === '' ? null : Number(e.target.value))
                }
              />
            </Field>
            <div className="adm-two">
              {(
                [
                  ['maxQuantity', 'Unidades por item', 1, 99],
                  ['maxLines', 'Itens por pedido', 1, 40],
                  ['maxNote', 'Caracteres nas observações', 0, 500],
                  ['ordersPerMinute', 'Pedidos por mesa por minuto', 1, 60],
                ] as const
              ).map(([k, l, min, max]) => (
                <Field key={k} label={l}>
                  <input
                    required
                    type="number"
                    min={min}
                    max={max}
                    value={s[k]}
                    onChange={(e) => patch(k, Number(e.target.value))}
                  />
                </Field>
              ))}
            </div>
            <label className="adm-check">
              <input
                type="checkbox"
                checked={s.tracking}
                onChange={(e) => patch('tracking', e.target.checked)}
              />
              Permitir acompanhamento pelo cliente
            </label>
            <label className="adm-check">
              <input
                type="checkbox"
                checked={s.alertSound}
                onChange={(e) => patch('alertSound', e.target.checked)}
              />
              Preferir alerta sonoro na central de pedidos
            </label>
          </>
        )}
        {tab === 'Artes de mesa' && (
          <>
            <Field label="URL pública HTTPS" hint="Domínio usado ao gerar os QR Codes das mesas.">
              <input
                type="url"
                pattern="https://.+"
                placeholder="https://..."
                value={s.publicUrl}
                onChange={(e) => patch('publicUrl', e.target.value)}
              />
            </Field>
            <div className="adm-two">
              <Field label="Modelo da arte">
                <select
                  value={s.qrTemplate}
                  onChange={(e) => patch('qrTemplate', e.target.value as StoreSettings['qrTemplate'])}
                >
                  <option value="classic">Clássico</option>
                  <option value="compact">QR ampliado</option>
                </select>
              </Field>
              <Field label="Cor de destaque">
                <input
                  type="color"
                  value={s.qrColor}
                  onChange={(e) => patch('qrColor', e.target.value)}
                />
              </Field>
            </div>
            <Field label="Mensagem da arte">
              <textarea
                maxLength={160}
                value={s.qrMessage}
                onChange={(e) => patch('qrMessage', e.target.value)}
              />
            </Field>
            <div className="adm-two">
              <Field label="Lado da arte (mm)">
                <input
                  type="number"
                  min="50"
                  max="250"
                  required
                  value={s.qrSizeMm}
                  onChange={(e) => patch('qrSizeMm', Number(e.target.value))}
                />
              </Field>
              <Field label="Sangria por lado (mm)">
                <input
                  type="number"
                  min="0"
                  max="10"
                  required
                  value={s.qrBleedMm}
                  onChange={(e) => patch('qrBleedMm', Number(e.target.value))}
                />
              </Field>
            </div>
          </>
        )}
      </Form>
    </section>
  )
}
function DeliverySettings({ mode }: { mode: StoreSettings['defaultFulfillmentMode'] }) {
  const a = useAction()
  const choices = [
    { value: 'COUNTER_PICKUP', label: 'Retirada no balcão', description: 'Quando o pedido for finalizado, o cliente será avisado para retirá-lo no balcão.' },
    { value: 'TABLE_DELIVERY', label: 'Entrega na mesa', description: 'Quando o pedido for finalizado, o cliente será avisado de que a equipe levará o pedido até sua mesa.' },
  ] as const
  return (
    <section className="adm-panel adm-pad adm-delivery">
      <h2>Entrega dos pedidos</h2>
      <p>Escolha como os clientes receberão seus pedidos após a preparação.</p>
      <fieldset disabled={a.busy}>
        <legend>Forma de entrega dos pedidos</legend>
        <div className="adm-two">
          {choices.map(({ value, label, description }) => (
            <label key={value} className="adm-delivery-option">
              <input type="radio" name="delivery" value={value} checked={mode === value}
                onChange={() => void a.run(() => api('settings', 'PATCH', { defaultFulfillmentMode: value }), 'Forma de entrega salva.')} />
              <span><strong>{label}</strong><small>{description}</small></span>
            </label>
          ))}
        </div>
      </fieldset>
      {a.busy && <small role="status">Salvando forma de entrega…</small>}
      <Feedback error={a.error} />
    </section>
  )
}
export function Settings() {
  const [tab, setTab] = useState('Geral'),
    q = useResource<{ settings: StoreSettings }>('settings')
  return (
    <>
      <PageTitle
        title="Configurações"
        description="Identidade da loja, recebimento, artes das mesas e acessos."
      />
      <div className="adm-tabs adm-settings-tabs" role="group" aria-label="Seções de Configurações">
        {['Geral', 'Pedidos', 'Artes de mesa', 'Cardápio impresso', 'Segurança'].map((t) => (
          <button type="button" aria-pressed={tab === t} key={t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Segurança' ? (
        <Security />
      ) : tab === 'Cardápio impresso' ? (
        <Suspense fallback={<p role="status">Abrindo o gerador de cardápio…</p>}>
          <PrintMenuSettings />
        </Suspense>
      ) : (
        <>
          <State loading={q.isLoading} error={q.error} retry={q.refetch} />
          {q.data && tab === 'Geral' && (
            <>
              <OrderingControl
                enabled={q.data.settings.tableOrderingEnabled}
                notices={q.data.settings.consultationNotices}
              />
              <WeeklyHours initial={q.data.settings.weeklyHours} />
            </>
          )}
          {q.data && tab === 'Pedidos' && <DeliverySettings mode={q.data.settings.defaultFulfillmentMode} />}
          {q.data && <EditSettings key={tab} tab={tab} initial={q.data.settings} />}
        </>
      )}
    </>
  )
}
