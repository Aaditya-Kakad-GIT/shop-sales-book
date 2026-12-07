import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { FeedbackButton } from '../../components/FeedbackButton'
import { OrderAlert } from '../../components/OrderAlert'
import { ShopSheet } from '../../components/ShopSettings'
import { api } from '../../lib/api'
import { istDay, money, plural } from '../../lib/format'
import { useShop } from '../../state/shop'

export function OwnerLayout() {
  const { shop, orders, online } = useShop()
  const loc = useLocation()
  const today = istDay()
  const todays = orders.filter((o) => o.day === today && o.status === 'placed')
  const takings = todays.reduce((s, o) => s + o.total, 0)
  const unsynced = orders.filter((o) => o.unsynced).length
  const onOrders = loc.pathname === '/app' || loc.pathname === '/app/'
  const [shopOpen, setShopOpen] = useState(false)

  return (
    <div className={onOrders ? 'has-drawer' : ''}>
      <header className="top material no-print">
        <div className="wrap">
          <div className="top-row">
            <button type="button" className="brand-btn" onClick={() => setShopOpen(true)} aria-label={`${shop.name}: shop details and account`}>
              <span className="caption">{api.mode === 'demo' ? 'Demo · data stays on this device' : 'Shop Sales Book'}</span>
              <h1 className="display">{shop.name}</h1>
            </button>
            <div className="today" aria-label="Today's sales">
              <span className="caption">Today</span>
              <b className="num">{money(takings, shop.currency)}</b>
            </div>
          </div>
          {(!online || unsynced > 0) && (
            <div className="status-strip" role="status">
              <span>{!online ? 'Offline. Keep taking orders; they will be sent when the internet is back.' : 'Sending saved orders…'}</span>
              {unsynced > 0 && <b>{plural(unsynced, 'order')} waiting to send</b>}
            </div>
          )}
          <nav className="tabs" aria-label="Sections">
            <NavLink to="/app" end>Orders</NavLink>
            <NavLink to="/app/reports">Reports</NavLink>
            <NavLink to="/app/menu">Menu</NavLink>
          </nav>
        </div>
      </header>
      <main className="page wrap">
        <Outlet />
      </main>
      {shopOpen && <ShopSheet onClose={() => setShopOpen(false)} />}
      <OrderAlert />
      <FeedbackButton />
    </div>
  )
}
