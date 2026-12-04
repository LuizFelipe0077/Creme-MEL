import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles/app.css'

const admin = import.meta.env.MODE !== 'portable' && /^\/admin(?:\/|$)/.test(location.pathname)
const Admin = import.meta.env.MODE === 'portable' ? null : lazy(() => import('./admin/Admin'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {admin && Admin ? (
      <Suspense
        fallback={
          <main className="frame" role="status">
            Carregando administração…
          </main>
        }
      >
        <Admin />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
)
