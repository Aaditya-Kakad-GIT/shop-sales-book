import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { api } from './lib/api'
import type { Shop } from './lib/types'
import { BASE } from './lib/url'
import { Admin } from './pages/Admin'
import { CustomerMenu } from './pages/customer/CustomerMenu'
import { OrderStatus } from './pages/customer/OrderStatus'
import { Login } from './pages/Login'
import { MenuPage } from './pages/owner/MenuPage'
import { OwnerLayout } from './pages/owner/OwnerLayout'
import { QrPrintPage } from './pages/owner/QrPrintPage'
import { RecordPage } from './pages/owner/RecordPage'
import { ReportsPage } from './pages/owner/ReportsPage'
import { Setup } from './pages/Setup'
import { SessionProvider, useSession } from './state/session'
import { ShopProvider } from './state/shop'

/** Signed-in owner area: loads the user's shops, or sends them to set one up. */
function OwnerRoot() {
  const { session, ready } = useSession()
  const [shops, setShops] = useState<Shop[] | null>(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!session) return
    void api.myShops().then(setShops).catch((e: Error) => setErr(e.message))
  }, [session])

  if (!ready) return <div className="center-page muted">Loading…</div>
  if (!session) return <Navigate to="/login" replace />
  if (err) return <div className="center-page"><div className="card stack auth-card"><p>{err}</p><button type="button" className="btn" onClick={() => location.reload()}>Try again</button></div></div>
  if (!shops) return <div className="center-page muted">Loading your shop…</div>
  if (!shops.length) return <Navigate to="/setup" replace />
  return (
    <ShopProvider shops={shops}>
      <OwnerLayout />
    </ShopProvider>
  )
}

function AdminRoot() {
  const { session, ready } = useSession()
  if (!ready) return null
  if (!session) return <Navigate to="/login" replace />
  return <Admin />
}

export default function App() {
  return (
    <BrowserRouter basename={BASE || undefined}>
      <SessionProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/app" replace />} />
          <Route path="/login" element={<Login />} />
          <Route path="/setup" element={<Setup />} />
          <Route path="/app" element={<OwnerRoot />}>
            <Route index element={<RecordPage />} />
            <Route path="reports/:view?" element={<ReportsPage />} />
            <Route path="menu" element={<MenuPage />} />
            <Route path="shop" element={<Navigate to="/app" replace />} />
            <Route path="qr" element={<QrPrintPage />} />
          </Route>
          <Route path="/admin" element={<AdminRoot />} />
          <Route path="/s/:slug/t/:table" element={<CustomerMenu />} />
          <Route path="/s/:slug/order/:id" element={<OrderStatus />} />
          <Route path="*" element={<div className="center-page"><div className="card empty">Page not found. <Link to="/app">Go to your shop</Link></div></div>} />
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  )
}
