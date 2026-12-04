// Cookies and uploaded media share the shop origin (the host proxies /api to the Worker).
export function apiFetch(path: string, init: RequestInit = {}) {
  const base = import.meta.env.VITE_PUBLIC_API_URL || '/api'
  const url = new URL(base.replace(/\/$/, '') + path.slice(4), location.origin)
  if (url.origin !== location.origin || !path.startsWith('/api/'))
    throw Error('Origem pública da API inválida.')
  const timeout = AbortSignal.timeout(15000)
  return fetch(url, {
    ...init,
    credentials: 'same-origin',
    redirect: 'error',
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  })
}
