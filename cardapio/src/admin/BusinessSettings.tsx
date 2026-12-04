import { useState } from 'react'
import { ConsultationNotice, type Notice } from '../components/ConsultationNotice'
import defaults from '../domain/notice-defaults.json'
import { api, useAction } from './api'
import { Field, Form, useConfirmation, useConfirmDraftRemoval } from './UI'

export type Notices = Record<'manual' | 'scheduled', Notice>
type Shift = { open: string; close: string }
export type Week = (Shift | null)[]
const days = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
]

export function NoticeSettings({ initial }: { initial: Notices }) {
  const confirm = useConfirmation()
  const confirmRemove = useConfirmDraftRemoval()
  const [draft, setDraft] = useState(initial)
  const action = useAction()
  return (
    <div className="adm-notice-settings">
      <h3>Mensagem do modo consulta</h3>
      <Form
        busy={action.busy}
        error={action.error}
        submit="Salvar mensagem"
        onSubmit={() =>
          action.run(() => api('settings/consultationNotices', 'PATCH', draft), 'Mensagens salvas.')
        }
      >
        {(['manual', 'scheduled'] as const).map((key) => (
          <fieldset key={key}>
            <legend>{key === 'manual' ? 'Pedidos desligados' : 'Fora do expediente'}</legend>
            <Field label={key === 'manual' ? 'Título do aviso' : 'Título fora do expediente'}>
              <input
                maxLength={100}
                value={draft[key].title}
                onChange={(e) => setDraft({ ...draft, [key]: { ...draft[key], title: e.target.value } })}
              />
            </Field>
            <Field label={key === 'manual' ? 'Mensagem' : 'Mensagem fora do expediente'}>
              <textarea
                rows={2}
                maxLength={500}
                value={draft[key].message}
                onChange={(e) =>
                  setDraft({ ...draft, [key]: { ...draft[key], message: e.target.value } })
                }
              />
            </Field>
            <div aria-label="Prévia do aviso">
              <ConsultationNotice notice={draft[key]} />
            </div>
            <div className="adm-actions">
              <button
                type="button"
                className="adm-btn"
                onClick={() =>
                  confirm({
                    title: 'Restaurar mensagem padrão?',
                    message: 'O título e o texto deste aviso serão substituídos no formulário.',
                  }, () => setDraft({ ...draft, [key]: defaults[key] }))
                }
              >
                Restaurar mensagem padrão
              </button>
              <button
                type="button"
                className="adm-btn"
                onClick={() =>
                  confirmRemove('o texto deste aviso', () =>
                    setDraft({ ...draft, [key]: { title: '', message: '' } }),
                  )
                }
              >
                Limpar mensagem
              </button>
            </div>
          </fieldset>
        ))}
      </Form>
    </div>
  )
}

export function WeeklyHours({ initial }: { initial: Week | null }) {
  const confirm = useConfirmation()
  const [draft, setDraft] = useState<Week>(initial ?? days.map(() => null))
  const [saved, setSaved] = useState(!!initial)
  const action = useAction()
  function update(i: number, value: Shift | null) {
    setDraft((previous) => previous.map((day, index) => (index === i ? value : day)))
  }
  return (
    <section className="adm-panel adm-pad adm-week">
      <h2>Horários de funcionamento</h2>
      <p>Fuso horário de São Paulo. Defina um período por dia, com fechamento no mesmo dia.</p>
      {!saved && <p>A programação começa a controlar os pedidos depois de salvar os sete dias.</p>}
      <Form
        busy={action.busy}
        error={action.error}
        submit="Salvar horários"
        onSubmit={() =>
          action.run(
            async () => {
              if (draft.some((shift) => shift && shift.open >= shift.close))
                throw Error('O fechamento precisa ocorrer após a abertura, no mesmo dia.')
              return api('settings/weeklyHours', 'PATCH', draft)
            },
            'Horários salvos.',
            () => setSaved(true),
          )
        }
      >
        {days.map((day, i) => {
          const shift = draft[i]
          return (
            <div className="adm-week-row" key={day}>
              <strong>{day}</strong>
              <Field label={'Funcionamento · ' + day}>
                <select
                  value={shift ? 'open' : 'closed'}
                  onChange={(e) => update(i, e.target.value === 'open' ? { open: '', close: '' } : null)}
                >
                  <option value="open">Aberto</option>
                  <option value="closed">Fechado</option>
                </select>
              </Field>
              {shift && (
                <>
                  <Field label={'Abertura · ' + day}>
                    <input
                      type="time"
                      required
                      value={shift.open}
                      onChange={(e) => update(i, { ...shift, open: e.target.value })}
                    />
                  </Field>
                  <Field label={'Fechamento · ' + day}>
                    <input
                      type="time"
                      required
                      value={shift.close}
                      onChange={(e) => update(i, { ...shift, close: e.target.value })}
                    />
                  </Field>
                  <button
                    type="button"
                    className="adm-btn"
                    disabled={!shift.open || !shift.close || shift.open >= shift.close}
                    aria-label={'Copiar horário para os outros dias · ' + day}
                    onClick={() =>
                      confirm({
                        title: 'Copiar horário para os outros dias?',
                        message: 'O expediente de ' + day + ' substituirá os horários dos demais dias no formulário.',
                      }, () => setDraft(days.map(() => ({ ...shift }))))
                    }
                  >
                    Copiar horário
                  </button>
                </>
              )}
            </div>
          )
        })}
      </Form>
    </section>
  )
}
