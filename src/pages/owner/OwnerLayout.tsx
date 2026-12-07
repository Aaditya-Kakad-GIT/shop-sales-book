import { NavLink, Outlet } from 'react-router-dom'
import { FeedbackButton } from '../../components/FeedbackButton'
import { OrderAlert } from '../../components/OrderAlert'
import { api } from '../../lib/api'
import { istDay, money, plural } from '../../lib/format'
import { useShop } from '../../state/shop'

export function OwnerLayout() {
  const { shop, orders, online } = useShop()
  const today = istDay()
  const todays = orders.filter((o) => o.day === today && o.status === 'placed')
  const takings = todays.reduce((s, o) => s + o.total, 0)
  const unsynced = orders.filter((o) => o.unsynced).length

  return (
    <>
      <header className="top no-print">
        <div className="wrap">
          <div className="top-row">
            <div className="brand">
              <small>{api.mode === 'demo' ? 'Demo · data stays on this phone' : 'Shop Sales Book'}</small>
              <h1>{shop.name}</h1>
            </div>
            <div className="today-chip" aria-label="Today's sales">
              <span>Today</span>
              <b>{money(takings, shop.currency)}</b>
            </div>
          </div>
          {(!online || unsynced > 0) && (
            <div className="status-strip" role="status" style={{ marginBottom: 8 }}>
              {!online ? 'Offline. Keep taking orders; they will be sent when the internet is back.' : 'Sending saved orders…'}
              {unsynced > 0 && <b>{plural(unsynced, 'order')} waiting to send</b>}
            </div>
          )}
          <nav className="tabs" aria-label="Sections">
            <NavLink to="/app" end>Orders</NavLink>
            <NavLink to="/app/reports">Reports</NavLink>
            <NavLink to="/app/menu">Menu</NavLink>
            <NavLink to="/app/shop">Shop</NavLink>
          </nav>
        </div>
      </header>
      <main className="page wrap">
        <Outlet />
      </main>
      <OrderAlert />
      <FeedbackButton />
    </>
  )
}
