import { apiFetch } from '../services/http'
import { useInfiniteQuery, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import type { AdminOrder } from './types'
import { ADMIN_ORDER_REFRESH_MS } from '../domain/order-sync'
import { createContext, useContext, useRef, useState } from 'react'
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public fields: string[] = [],
  ) {
    super(message)
  }
}
export async function api<T>(path: string, method = 'GET', data?: unknown, revision?: { ifMatch?: string; onRead?(etag: string): void }): Promise<T> {
  const isFile = data instanceof FormData
  const response = await apiFetch('/api/admin/' + path, {
    method,
    credentials: 'same-origin',
    headers: { ...(data !== undefined && !isFile ? { 'Content-Type': 'application/json' } : {}), ...(revision?.ifMatch ? { 'If-Match': revision.ifMatch } : {}) },
    body: data === undefined ? undefined : isFile ? data : JSON.stringify(data),
  }).catch(() => {
    throw new ApiError('Não foi possível conectar ao serviço da loja. Confira se o sistema está em execução e tente novamente.', 0)
  })
  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('application/json'))
    throw new ApiError(
      'A API da loja está indisponível. Verifique o serviço e tente novamente.',
      response.status,
    )
  const result = await response.json()
  if (!response.ok) {
    if (response.status === 401 && path !== 'login' && path !== 'me')
      window.dispatchEvent(new Event('cm-session-expired'))
    throw new ApiError(
      result.error || 'Não foi possível concluir a operação.',
      response.status,
      typeof result.code === 'string' ? result.code : undefined,
      Array.isArray(result.fields) ? result.fields.filter((field: unknown) => typeof field === 'string') : [],
    )
  }
  revision?.onRead?.(response.headers.get('etag') || '')
  return result as T
}
export function useResource<T>(
  path: string,
  options: { enabled?: boolean; poll?: number; rollover?: (data: T | undefined) => number | undefined } = {},
): UseQueryResult<T, Error> {
  return useQuery({
    queryKey: ['admin', path],
    queryFn: () => api<T>(path),
    enabled: options.enabled,
    refetchInterval: (q) => q.state.error
      ? options.poll ?? (options.rollover ? 60000 : false)
      : Math.min(options.poll ?? Infinity, (options.rollover?.(q.state.data) ?? Infinity) + 50),
    staleTime: 12000,
    refetchOnWindowFocus: options.rollover ? 'always' : undefined,
    refetchOnReconnect: options.rollover ? 'always' : undefined,
    retry: false,
    refetchIntervalInBackground: false,
  })
}
export const Notices = createContext<(message: string) => void>(() => {})
export function useOrders(filters:Record<string,string>) {
  const query = new URLSearchParams(filters).toString()
  return useInfiniteQuery({
    queryKey:['admin','orders-pages',query],
    initialPageParam:0,
    queryFn:async({pageParam})=>{
      const params=new URLSearchParams(query)
      if(pageParam)params.set('before', String(pageParam))
      return api<{ orders: AdminOrder[] }>('orders?' + params)
    },
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    getNextPageParam: (last) => last.orders.length === 100 ? last.orders.at(-1)?.sequence : undefined,
    refetchInterval: (q) => {
      const pages = q.state.data?.pages.length || 1
      const failureBackoff = 2 ** Math.min(q.state.fetchFailureCount, 4)
      return Math.min(60_000, ADMIN_ORDER_REFRESH_MS * pages * failureBackoff)
    },
    refetchIntervalInBackground:false,
  })
}
export function useAction() {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const guard = useRef(false),
    client = useQueryClient(),
    notify = useContext(Notices)
  async function run<T>(task: () => Promise<T>, message?: string, done?: (result: T) => void) {
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setError('')
    try {
      const result = await task()
      await client.invalidateQueries({ queryKey: ['admin'], predicate: (q) => q.queryKey[1] !== 'me' })
      if (message) notify(message)
      done?.(result)
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await client.invalidateQueries({ queryKey: ['admin'], predicate: q => ['banners', 'featured'].includes(String(q.queryKey[1])) })
      }
      setError(err instanceof Error ? err.message : 'Não foi possível concluir. Tente novamente.')
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  return { busy, error, run, clear: () => setError('') }
}
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export async function downloadApi(path: string, filename: string) {
  const response = await apiFetch('/api/admin/' + path, { credentials: 'same-origin' })
  if (!response.ok) throw Error('A exportação falhou. Verifique sua sessão e tente novamente.')
  const type = response.headers.get('content-type') || ''
  if (type.includes('text/html')) throw Error('A exportação está indisponível.')
  saveBlob(await response.blob(), filename)
}
