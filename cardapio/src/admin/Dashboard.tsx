import { CalendarDays, ClipboardList, Coins, Package, TrendingUp } from 'lucide-react'
import { useResource } from './api'
import { Empty, PageTitle, State } from './UI'
import { money, type DashboardSummary } from './types'

const fmtDay = (s: string) => s.split('-').reverse().join('/')
export function Dashboard() {
  const q = useResource<{ dashboard: DashboardSummary }>('dashboard', {
    poll: 60000, rollover: (data) => data?.dashboard.refreshInMs,
  }),
    r = q.data?.dashboard
  return (
    <>
      <PageTitle title="Visão geral" description="A operação da loja hoje, no horário de São Paulo." />
      <State loading={q.isLoading} error={q.error} retry={q.refetch} />
      {r && (
        <>
          <div className="adm-dashboard-banner">
            <div>
              <CalendarDays size={20} />
              <span>{fmtDay(r.day)}</span>
            </div>
            <h2>Pedidos de hoje</h2>
            <strong>{r.summary.orders}</strong>
            <div className="adm-banner-stats">
              <span>
                <b>{r.last24Hours}</b> nas últimas 24 horas
              </span>
            </div>
          </div>
          <div className="adm-kpis">
            {[
              [Package, 'Itens pedidos', r.summary.units],
              [ClipboardList, 'Em preparação', r.summary.preparing],
              [TrendingUp, 'Concluídos', r.summary.completed],
              [Coins, 'Valor registrado', money(r.summary.completedTotal)],
            ].map(([Icon, label, value]) => {
              const Symbol = Icon as typeof Package
              return (
                <section key={label as string}>
                  <Symbol size={19} />
                  <span>{label as string}</span>
                  <strong>{value as string | number}</strong>
                </section>
              )
            })}
          </div>
          <div className="adm-dash-grid">
            <section className="adm-panel adm-pad">
              <h2>Produtos mais pedidos</h2>
              {r.products.length ? (
                <Bars rows={r.products} />
              ) : (
                <Empty
                  title="Ainda sem unidades pedidas"
                  description="O ranking acompanha os pedidos registrados hoje."
                />
              )}
            </section>
            <section className="adm-panel adm-pad">
              <h2>Atendimento de hoje</h2>
              <div className="adm-list-row">
                <span>Pedidos registrados</span>
                <strong>{r.summary.orders}</strong>
              </div>
              <div className="adm-list-row">
                <span>Concluídos</span>
                <strong>{r.summary.completed}</strong>
              </div>
              <div className="adm-list-row">
                <span>Cancelados</span>
                <strong>{r.summary.cancelled}</strong>
              </div>
              <div className="adm-list-row">
                <span>Valor dos cancelados</span>
                <strong>{money(r.summary.cancelledTotal)}</strong>
              </div>
            </section>
          </div>
        </>
      )}
    </>
  )
}
function Bars({ rows }: { rows: DashboardSummary['products'] }) {
  const max = Math.max(1, ...rows.map((r) => r.units || 0))
  return (
    <div className="adm-bars">
      {rows.map((r, i) => (
        <div key={r.id || r.name + '-' + i}>
          <div>
            <span>{r.name}</span>
            <b>{r.units || 0}</b>
          </div>
          <i aria-hidden="true" style={{ width: ((r.units || 0) / max) * 100 + '%' }} />
        </div>
      ))}
    </div>
  )
}
