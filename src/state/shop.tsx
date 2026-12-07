import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { addDays, istDay } from '../lib/format'
import { chime } from '../lib/sound'
import type { Item, Order, Shop } from '../lib/types'

// Everything the owner app shares: the shop, its menu, recent orders (kept live), table-order
// alerts and a toast. Recent orders cover the last LOOKBACK days, enough for top sellers.

export const LOOKBACK = 30

interface ShopState {
  shop: Shop
  shops: Shop[]
  switchShop: (id: string) => void
  setShop: (s: Shop) => void
  items: Item[]
  setItems: (fn: (items: Item[]) => Item[]) => void
  orders: Order[]
  ordersReady: boolean
  addOrder: (o: Order) => Promise<Order>
  updateOrder: (o: Order, patch: Partial<Order>) => Promise<Order | null>
  alerts: Order[]
  dismissAlert: (id: string) => void
  toast: (msg: string) => void
  log: (name: string, props?: Record<string, unknown>) => void
  online: boolean
  isAdmin: boolean
}

const Ctx = createContext<ShopState | null>(null)
export const useShop = () => {
  const v = useContext(Ctx)
  if (!v) throw new Error('useShop outside ShopProvider')
  return v
}

const upsert = (list: Order[], o: Order) => {
  const i = list.findIndex((x) => x.id === o.id)
  if (i < 0) return [...list, o].sort((a, b) => a.created_at.localeCompare(b.created_at))
  const next = list.slice()
  next[i] = o
  return next
}

export function ShopProvider({ shops: initialShops, children }: { shops: Shop[]; children: ReactNode }) {
  const [shops, setShops] = useState(initialShops)
  const [shopId, setShopId] = useState(() => {
    const saved = localStorage.getItem('ssb-shop')
    return initialShops.find((s) => s.id === saved)?.id ?? initialShops[0].id
  })
  const shop = shops.find((s) => s.id === shopId) ?? shops[0]
  const [items, setItemsState] = useState<Item[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [ordersReady, setOrdersReady] = useState(false)
  const [alerts, setAlerts] = useState<Order[]>([])
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const [isAdmin, setIsAdmin] = useState(false)
  const toastTimer = useRef<number | undefined>(undefined)
  const seenAlerts = useRef(new Set<string>())

  const toast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2800)
  }, [])
  const log = useCallback((name: string, props?: Record<string, unknown>) => api.logEvent(shop.id, name, props), [shop.id])

  const raiseAlert = useCallback((o: Order) => {
    if (o.channel !== 'qr' || o.seen || o.status !== 'placed' || seenAlerts.current.has(o.id)) return
    seenAlerts.current.add(o.id)
    setAlerts((a) => [...a, o])
    chime()
  }, [])

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    void api.isAdmin().then(setIsAdmin)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  useEffect(() => {
    localStorage.setItem('ssb-shop', shop.id)
    document.documentElement.style.setProperty('--accent', shop.accent)
    document.title = `${shop.name} · Shop Sales Book`
  }, [shop.id, shop.accent, shop.name])

  useEffect(() => {
    let alive = true
    setOrdersReady(false)
    seenAlerts.current = new Set()
    setAlerts([])
    void api.listItems(shop.id).then((x) => alive && setItemsState(x)).catch(() => toast("Couldn't load the menu. Check your connection."))
    const from = addDays(istDay(), -(LOOKBACK * 2))
    void api
      .listOrders(shop.id, from)
      .then((list) => {
        if (!alive) return
        let merged = list
        for (const u of api.unsyncedOrders(shop.id)) merged = upsert(merged, u)
        setOrders(merged)
        setOrdersReady(true)
        const today = istDay()
        merged.filter((o) => o.day === today).forEach(raiseAlert)
      })
      .catch(() => {
        if (!alive) return
        setOrders(api.unsyncedOrders(shop.id))
        setOrdersReady(true)
        toast("Couldn't load orders. Showing what's saved on this phone.")
      })
    const off = api.subscribeOrders(shop.id, (e) => {
      if (e.kind === 'synced') {
        setOrders((list) => upsert(list.filter((x) => x.id !== e.localId), e.order))
      } else {
        setOrders((list) => upsert(list, e.order))
        raiseAlert(e.order)
        if (e.order.seen) setAlerts((a) => a.filter((x) => x.id !== e.order.id))
      }
    })
    api.logEvent(shop.id, 'app_open')
    return () => {
      alive = false
      off()
    }
  }, [shop.id, raiseAlert, toast])

  const addOrder = useCallback(async (o: Order) => {
    const saved = await api.addOrder(o)
    setOrders((list) => upsert(list, saved))
    return saved
  }, [])

  const updateOrder = useCallback(async (o: Order, patch: Partial<Order>) => {
    try {
      const saved = await api.updateOrder(o, patch)
      setOrders((list) => upsert(list, saved))
      return saved
    } catch (e) {
      toast((e as Error).message)
      return null
    }
  }, [toast])

  const value = useMemo<ShopState>(() => ({
    shop,
    shops,
    switchShop: setShopId,
    setShop: (s) => setShops((list) => list.map((x) => (x.id === s.id ? s : x))),
    items,
    setItems: (fn) => setItemsState(fn),
    orders,
    ordersReady,
    addOrder,
    updateOrder,
    alerts,
    dismissAlert: (id) => setAlerts((a) => a.filter((x) => x.id !== id)),
    toast,
    log,
    online,
    isAdmin,
  }), [shop, shops, items, orders, ordersReady, addOrder, updateOrder, alerts, toast, log, online, isAdmin])

  return (
    <Ctx.Provider value={value}>
      {children}
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </Ctx.Provider>
  )
}
