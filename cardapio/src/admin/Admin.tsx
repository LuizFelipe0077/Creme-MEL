import { useEffect, useState, useCallback, useRef, type MouseEvent } from 'react'
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  FolderOpen,
  Images,
  IceCreamCone,
  LayoutDashboard,
  LogOut,
  Menu,
  Printer,
  QrCode,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react'
import { api, ApiError, Notices, useResource } from './api'
import { ConfirmationProvider, Feedback, Field, Loading, State, usePageTitle } from './UI'
import { Products, Categories } from './Catalog'
import { Banners } from './Banners'
import { Tables } from './Tables'
import { Orders } from './Orders'
import { Printing } from './Printing'
import { Dashboard } from './Dashboard'
import { ServerControl } from './ServerControl'
import { useQuery } from '@tanstack/react-query'
import { fetchMenu } from '../services/catalog'
import { Settings } from './Settings'
import type { AdminUser } from './types'
import './admin.css'

const pages = [
  { id: '', label: 'Visão geral', icon: LayoutDashboard, owner: true },
  { id: 'pedidos', label: 'Pedidos', icon: ClipboardList, owner: false },
  { id: 'produtos', label: 'Produtos', icon: IceCreamCone, owner: true },
  { id: 'categorias', label: 'Categorias', icon: FolderOpen, owner: true },
  { id: 'banners', label: 'Banners da Home', icon: Images, owner: true },
  { id: 'mesas', label: 'Mesas e QR Codes', icon: QrCode, owner: true },
  { id: 'impressoras', label: 'Impressão', icon: Printer, owner: false },
  { id: 'configuracoes', label: 'Configurações', icon: Settings2, owner: true },
]
const currentPath = () =>
  decodeURI(location.pathname)
    .replace(/^\/admin\/?/, '')
    .replace(/\/$/, '')
function Login({ onSuccess }: { onSuccess(user: AdminUser): void }) {
  const [name, setName] = useState(''),
    [password, setPassword] = useState(''),
    [visible, setVisible] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const lock = useRef(false)
  return (
    <div className="cm-admin adm-login">
      <div className="adm-login-shell">
        <img
          className="adm-login-logo"
          src="/images/logo-horizontal.webp"
          alt="Creme & Mel · Sorveteria e Açaí"
        />
        <span className="adm-login-line" />
        <div className="adm-login-heading">
          <ShieldCheck size={20} />
          <h1>Acesso à administração</h1>
        </div>
        <p>Entre com sua conta da loja.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (lock.current) return
            lock.current = true
            setBusy(true)
            setError('')
            try {
              const r = await api<{ user: AdminUser }>('login', 'POST', {
                username: name.trim(),
                password,
              })
              setPassword('')
              onSuccess(r.user)
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Não foi possível entrar.')
            } finally {
              lock.current = false
              setBusy(false)
            }
          }}
        >
          <Field label="Usuário">
            <input
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Senha">
            <span className="adm-password">
              <input
                required
                autoComplete="current-password"
                type={visible ? 'text' : 'password'}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="adm-icon"
                aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
          </Field>
          <Feedback error={error} />
          <button className="adm-btn primary" type="submit" disabled={busy}>
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <a className="adm-link" href="/">
          Abrir cardápio <ArrowUpRight size={14} />
        </a>
      </div>
    </div>
  )
}
function Shell() {
  const client = useQueryClient(),
    me = useResource<{ user: AdminUser }>('me'),
    [page, setPage] = useState(currentPath),
    [menu, setMenu] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState(''),
    [exiting, setExiting] = useState(false)
  const [signedOut, setSignedOut] = useState(false)
  const user = signedOut ? undefined : me.data?.user,
    admin = user?.role === 'owner',
    allowed = pages.filter((p) => !p.owner || admin),
    active = allowed.find((p) => p.id === page)
  const connection = useQuery({ queryKey: ['operational-status'], enabled: !!user,
    queryFn: () => fetchMenu<{ active: boolean; mode?: 'cloud' }>('/api/ordering'),
    refetchInterval: q => q.state.data?.mode === 'cloud' && !q.state.error ? 60000 : 8000 })
  const [ordersVisit, setOrdersVisit] = useState(0)
  const notify = useCallback((s: string) => setNotice(s), [])
  const sessionExpired = useCallback(() => {
    setSignedOut(true)
    client.clear()
    setMenu(false)
    setNotice('')
    setError('')
  }, [client])
  useEffect(() => {
    const pop = () => {
      setPage(currentPath())
      setMenu(false)
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('cm-session-expired', sessionExpired)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('cm-session-expired', sessionExpired)
    }
  }, [sessionExpired])
  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    if (user?.role === 'operator' && page === '') {
      history.replaceState(null, '', '/admin/pedidos')
      setPage('pedidos')
    }
  }, [page, user])
  useEffect(() => {
    if (!menu) return
    const listener = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [menu])
  usePageTitle(user ? active?.label || 'Administração' : 'Acesso à administração')
  function navigate(e: MouseEvent<HTMLAnchorElement>, id: string) {
    if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    history.pushState(null, '', '/admin' + (id ? '/' + id : ''))
    if (id === 'pedidos') setOrdersVisit((visit) => visit + 1)
    setPage(id)
    setMenu(false)
    setError('')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  function renderNavLink(link: (typeof pages)[number]) {
    return (
      <a
        key={link.id}
        href={'/admin' + (link.id ? '/' + link.id : '')}
        onClick={(e) => navigate(e, link.id)}
        aria-current={active?.id === link.id ? 'page' : undefined}
      >
        <link.icon size={18} />
        {link.label}
        {link.id === active?.id && <ChevronRight size={15} />}
      </a>
    )
  }
  if (!user) {
    if (!signedOut && me.isLoading)
      return (
        <div className="cm-admin adm-screen">
          <Loading />
        </div>
      )
    if (!signedOut && me.error && (!(me.error instanceof ApiError) || me.error.status !== 401))
      return (
        <div className="cm-admin adm-screen">
          <State loading={false} error={me.error} retry={me.refetch} />
        </div>
      )
    return (
      <Login
        onSuccess={(u) => {
          client.setQueryData(['admin', 'me'], { user: u })
          setSignedOut(false)
        }}
      />
    )
  }
  let content
  switch (active?.id) {
    case '':
      content = <Dashboard />
      break
    case 'pedidos':
      content = <Orders key={ordersVisit} role={user.role} />
      break
    case 'produtos':
      content = <Products />
      break
    case 'categorias':
      content = <Categories />
      break
    case 'banners':
      content = <Banners />
      break
    case 'mesas':
      content = <Tables />
      break
    case 'impressoras':
      content = <Printing role={user.role} />
      break
    case 'configuracoes':
      content = <Settings />
      break
    default:
      content = (
        <div className="adm-panel adm-pad">
          <h1>Área indisponível</h1>
          <a className="adm-link" href="/admin/pedidos" onClick={(e) => navigate(e, 'pedidos')}>
            Abrir central de pedidos
          </a>
        </div>
      )
  }
  return (
    <Notices.Provider value={notify}>
      <div className="cm-admin adm-shell">
        <a className="adm-skip" href="#admin-content">
          Ir para o conteúdo
        </a>
        {menu && (
          <button
            aria-label="Fechar navegação"
            className="adm-nav-mask"
            onClick={() => setMenu(false)}
          />
        )}
        <aside className={'adm-sidebar ' + (menu ? 'opened' : '')}>
          <div className="adm-side-head">
            <a href="/admin" onClick={(e) => navigate(e, admin ? '' : 'pedidos')}>
              <img alt="Creme & Mel" src="/images/logo-horizontal.webp" />
            </a>
            <button
              className="adm-icon close-nav"
              aria-label="Fechar menu"
              onClick={() => setMenu(false)}
            >
              <X size={20} />
            </button>
          </div>
          <span className="adm-nav-label">Administração</span>
          <nav aria-label="Módulos administrativos">
            <div className="adm-side-links">
              {allowed.filter((link) => link.id !== 'configuracoes').map(renderNavLink)}
            </div>
            {admin && (
              <div className="adm-side-footer">
                {allowed.filter((link) => link.id === 'configuracoes').map(renderNavLink)}
              </div>
            )}
          </nav>
        </aside>
        <div className="adm-main">
          <header className="adm-top">
            <button
              aria-label="Abrir navegação"
              aria-expanded={menu}
              className="adm-icon mobile-nav"
              onClick={() => setMenu(!menu)}
            >
              <Menu size={22} />
            </button>
            <span>
              Administração <ChevronRight size={14} /> <b>{active?.label || 'Área restrita'}</b>
            </span>
            <div className="adm-user">
              <div className="adm-avatar">{user.username.slice(0, 1).toUpperCase()}</div>
              <div>
                <strong>{user.username}</strong>
                <small>{admin ? 'Proprietário' : 'Operador'}</small>
              </div>
              <button
                className="adm-icon"
                aria-label="Sair da administração"
                title="Sair"
                disabled={exiting}
                onClick={async () => {
                  setExiting(true)
                  try {
                    await api('logout', 'POST', {})
                    sessionExpired()
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Falha ao sair.')
                  } finally {
                    setExiting(false)
                  }
                }}
              >
                <LogOut size={17} />
              </button>
            </div>
          </header>
          <main id="admin-content" tabIndex={-1}>
            <Feedback error={error} />
            <ConfirmationProvider key={active?.id}>{connection.data?.active && !connection.isError ? content :
              <><p role="status">Aguardando conexão do servidor operacional.</p>{admin && <ServerControl />}</>}</ConfirmationProvider>
          </main>
        </div>
        <div className="adm-notice" role="status">
          {notice && (
            <span>
              <CheckCircle2 size={17} />
              {notice}
            </span>
          )}
        </div>
      </div>
    </Notices.Provider>
  )
}
export default function Admin() {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true } } }),
  )
  return (
    <QueryClientProvider client={client}>
      <Shell />
    </QueryClientProvider>
  )
}
