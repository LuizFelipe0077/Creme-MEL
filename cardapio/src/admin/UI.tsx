import * as Dialog from '@radix-ui/react-dialog'
import { AlertCircle, Check, Inbox, LoaderCircle, X } from 'lucide-react'
import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useId, useRef, useState, type ReactNode, type FormEvent, type RefObject } from 'react'
export function PageTitle({
  title,
  description,
  actions,
}: {
  title: string
  description?: string
  actions?: ReactNode
}) {
  return (
    <div className="adm-title">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="adm-actions">{actions}</div>}
    </div>
  )
}
export function Feedback({ error }: { error?: string }) {
  return error ? (
    <p className="adm-error" role="alert">
      <AlertCircle size={17} />
      {error}
    </p>
  ) : null
}
export function Loading() {
  return (
    <div className="adm-loading" role="status">
      <LoaderCircle size={20} />
      Carregando…
    </div>
  )
}
export function Empty({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="adm-empty">
      <Inbox size={28} />
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {children}
    </div>
  )
}
export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'green' | 'gold' | 'red' | 'purple'
}) {
  return <span className={'adm-badge ' + tone}>{children}</span>
}
export function Modal({
  title,
  description,
  onClose,
  children,
  wide = false,
  explicitClose = false,
  cancelFocus,
}: {
  title: string
  description?: string
  onClose(): void
  children: ReactNode
  wide?: boolean
  explicitClose?: boolean
  cancelFocus?: RefObject<HTMLButtonElement | null>
}) {
  const previous = useRef(document.activeElement)
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={cancelFocus ? 'adm-mask adm-confirm-mask' : 'adm-mask'} />
        <Dialog.Content
          className={'adm-modal cm-admin' + (wide ? ' wide' : '') + (cancelFocus ? ' adm-confirm' : '')}
          {...(!description ? { 'aria-describedby': undefined } : {})}
          onInteractOutside={explicitClose ? (event) => event.preventDefault() : undefined}
          onEscapeKeyDown={explicitClose ? (event) => event.preventDefault() : undefined}
          onOpenAutoFocus={(event) => {
            if (cancelFocus?.current) {
              event.preventDefault()
              cancelFocus.current.focus()
            }
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (previous.current instanceof HTMLElement && previous.current.isConnected)
              previous.current.focus()
          }}
        >
          <div className="adm-modal-head">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {description && <Dialog.Description>{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild>
              <button type="button" className="adm-icon" aria-label="Fechar">
                <X size={20} />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Confirm({
  title,
  message,
  action = 'Confirmar',
  onClose,
  onConfirm,
  busy,
  error,
}: {
  title: string
  message: string
  action?: string
  onClose(): void
  onConfirm(): void
  busy: boolean
  error?: string
}) {
  const cancelFocus = useRef<HTMLButtonElement>(null)
  return (
    <Modal
      title={title}
      description={message}
      cancelFocus={cancelFocus}
      explicitClose
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      {error && <div className="adm-pad"><Feedback error={error} /></div>}
      <div className="adm-bottom">
        <button type="button" ref={cancelFocus} className="adm-btn" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button type="button" className="adm-btn primary" onClick={onConfirm} disabled={busy}>
          {busy ? 'Salvando…' : action}
        </button>
      </div>
    </Modal>
  )
}

export type Confirmation = { title: string; message: string; action?: string }
type RequestConfirmation = (prompt: Confirmation, proceed: () => void) => void
const ConfirmationContext = createContext<RequestConfirmation | null>(null)

export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<(Confirmation & { proceed(): void }) | null>(null)
  const request: RequestConfirmation = (prompt, proceed) => {
    setPending((current) => current ?? { ...prompt, proceed })
  }
  return (
    <ConfirmationContext.Provider value={request}>
      {children}
      {pending && (
        <Confirm
          title={pending.title}
          message={pending.message}
          action={pending.action}
          busy={false}
          onClose={() => setPending(null)}
          onConfirm={() => {
            setPending(null)
            pending.proceed()
          }}
        />
      )}
    </ConfirmationContext.Provider>
  )
}

export function useConfirmation() {
  const request = useContext(ConfirmationContext)
  if (!request) throw Error('A confirmação precisa estar dentro do painel administrativo.')
  return request
}

export function useConfirmEdit() {
  const confirm = useConfirmation()
  return (label: string, open: () => void, action = 'Editar') =>
    confirm({
      title: action + ' ' + label + '?',
      message: 'O formulário será aberto para revisão. As alterações só serão aplicadas após confirmar o salvamento.',
      action: 'Continuar para edição',
    }, open)
}

export function useConfirmDraftRemoval() {
  const confirm = useConfirmation()
  return (label: string, remove: () => void) =>
    confirm({
      title: 'Remover ' + label + '?',
      message: 'O item será retirado deste formulário. A remoção será aplicada ao salvar as alterações.',
      action: 'Confirmar remoção',
    }, remove)
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const id = useId()
  function associate(child: ReactNode): ReactNode {
    if (!isValidElement<{id?:string; children?:ReactNode; 'aria-describedby'?:string}>(child)) return child
    if (['input','select','textarea'].includes(String(child.type))) {
      return cloneElement(child, {id, 'aria-describedby':hint?id+'-hint':undefined})
    }
    return child.props.children ? cloneElement(child,{},Children.map(child.props.children,associate)) : child
  }
  return (
    <div className="adm-field">
      <label htmlFor={id}>{label}</label>
      {Children.map(children,associate)}
      {hint && <small id={id+'-hint'}>{hint}</small>}
    </div>
  )
}
export function Form({
  children,
  onSubmit,
  busy,
  error,
  submit = 'Salvar',
  onCancel,
  savesPendingPhoto = false,
}: {
  children: ReactNode
  onSubmit(): void
  busy: boolean
  error?: string
  submit?: string
  onCancel?(): void
  savesPendingPhoto?: boolean
}) {
  const [pending, setPending] = useState('')
  const confirm = useConfirmation()
  return (
    <form
      className="adm-form"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (!savesPendingPhoto && e.currentTarget.querySelector('[data-photo-pending]')) {
          setPending('Aplique ou descarte a foto selecionada antes de salvar.')
          return
        }
        setPending('')
        if (!busy) {
          confirm({
            title: submit + '?',
            message: 'Revise os dados preenchidos antes de aplicar esta alteração.',
          }, onSubmit)
        }
      }}
    >
      <div className="adm-pad adm-form-fields">
        {children}
        <Feedback error={error || pending} />
      </div>
      <div className="adm-bottom">
        {onCancel && (
          <button disabled={busy} className="adm-btn" type="button" onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button disabled={busy} className="adm-btn primary" type="submit">
          {busy ? <LoaderCircle size={16} /> : <Check size={16} />} {busy ? 'Salvando…' : submit}
        </button>
      </div>
    </form>
  )
}
export function State({
  loading,
  error,
  retry,
}: {
  loading: boolean
  error: Error | null
  retry?(): unknown
}) {
  if (loading) return <Loading />
  if (error)
    return (
      <div className="adm-panel adm-pad">
        <Feedback error={error.message} />
        {retry && (
          <button className="adm-btn" onClick={retry}>
            Tentar novamente
          </button>
        )}
      </div>
    )
  return null
}
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title + ' | Administração Creme & Mel'
  }, [title])
}
