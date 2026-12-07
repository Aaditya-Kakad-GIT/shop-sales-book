import { demoItems, demoOrders, demoShop, DEMO_SHOP_ID } from '../demoSeed'
import { istDay, newId } from '../format'
import { priceQrOrder } from '../pricing'
import type { FeedbackRow, Item, Order, Shop } from '../types'
import type { Api, OrderEvent } from './types'

// Demo mode: everything lives in this browser. No account, no server.
// Opening a table QR page in another tab of the same browser reaches the owner's screen live.

const KEY = 'ssb-demo-v1'

interface Store {
  shops: Shop[]
  items: Item[]
  orders: (Order & { view_token?: string })[]
  feedback: FeedbackRow[]
  events: { shop_id: string; name: string; created_at: string }[]
}

function seed(): Store {
  return { shops: [demoShop()], items: demoItems(), orders: demoOrders(), feedback: [], events: [] }
}

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    /* fall through to a fresh seed */
  }
  const s = seed()
  save(s)
  return s
}
function save(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* demo data too big or storage blocked: keep going in memory */
  }
}

export function resetDemo() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

const strip = ({ view_token: _t, ...o }: Order & { view_token?: string }): Order => o

export function demoApi(): Api {
  let db = load()
  const listeners = new Set<(e: OrderEvent) => void>()
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ssb-demo') : null
  const emit = (order: Order, remote = false) => {
    listeners.forEach((l) => l({ kind: 'upsert', order: strip(order) }))
    if (!remote) bc?.postMessage({ order: strip(order) })
  }
  if (bc) {
    bc.onmessage = (ev: MessageEvent<{ order: Order }>) => {
      db = load()
      emit(ev.data.order, true)
    }
  }
  const commit = () => save(db)
  const nextNo = (shopId: string, day: string) =>
    db.orders.filter((o) => o.shop_id === shopId && o.day === day).reduce((m, o) => Math.max(m, o.day_no ?? 0), 0) + 1

  function insertOrder(o: Order & { view_token?: string }) {
    db = load()
    if (db.orders.some((x) => x.id === o.id)) return db.orders.find((x) => x.id === o.id)!
    const day = istDay(new Date(o.created_at))
    const row = { ...o, day, day_no: nextNo(o.shop_id, day), unsynced: undefined }
    db.orders.push(row)
    commit()
    emit(row)
    return row
  }

  return {
    mode: 'demo',

    getSession: async () => ({ userId: 'demo', email: 'demo@shop-sales-book' }),
    onAuthChange: () => () => {},
    signIn: async () => {},
    signUp: async () => ({ needsConfirmation: false }),
    signOut: async () => {},

    myShops: async () => (db = load()).shops,
    async createShop(name, slug) {
      const s = { ...demoShop(), id: newId(), name, slug }
      db.shops.push(s)
      commit()
      return s
    },
    async updateShop(id, patch) {
      db = load()
      const i = db.shops.findIndex((s) => s.id === id)
      db.shops[i] = { ...db.shops[i], ...patch }
      commit()
      return db.shops[i]
    },
    isAdmin: async () => true,

    listItems: async (shopId) => (db = load()).items.filter((i) => i.shop_id === shopId),
    async saveItem(item) {
      db = load()
      const i = db.items.findIndex((x) => x.id === item.id)
      if (i >= 0) db.items[i] = item
      else db.items.push(item)
      commit()
      return item
    },
    async deleteItem(id) {
      db = load()
      db.items = db.items.filter((i) => i.id !== id)
      db.items.forEach((i) => (i.addon_ids = i.addon_ids.filter((a) => a !== id)))
      commit()
    },

    async listOrders(shopId, from, to) {
      db = load()
      return db.orders
        .filter((o) => o.shop_id === shopId && (!from || o.day >= from) && (!to || o.day <= to))
        .map(strip)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
    },
    addOrder: async (o) => strip(insertOrder(o)),
    async updateOrder(order, patch) {
      db = load()
      const i = db.orders.findIndex((o) => o.id === order.id)
      if (i < 0) throw new Error('Order not found')
      const { id: _id, shop_id: _s, day: _d, day_no: _n, ...rest } = patch
      db.orders[i] = { ...db.orders[i], ...rest }
      commit()
      emit(db.orders[i])
      return strip(db.orders[i])
    },
    unsyncedOrders: () => [],
    subscribeOrders(_shopId, cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },

    async getPublicMenu(slug) {
      db = load()
      const s = db.shops.find((x) => x.slug === slug)
      if (!s) return null
      return {
        shop: { id: s.id, slug: s.slug, name: s.name, accent: s.accent, currency: s.currency, table_count: s.table_count, qr_ordering: s.qr_ordering },
        items: db.items.filter((i) => i.shop_id === s.id && i.visible),
      }
    },
    async placeQrOrder(slug, table, name, req) {
      db = load()
      const s = db.shops.find((x) => x.slug === slug)
      if (!s || !s.qr_ordering) throw new Error('This shop is not taking table orders')
      if (!Number.isInteger(table) || table < 1 || table > s.table_count) throw new Error('Unknown table')
      const nm = name.trim()
      if (!nm || nm.length > 40) throw new Error('Please enter your name')
      const { lines, total } = priceQrOrder(db.items.filter((i) => i.shop_id === s.id), req)
      const token = newId()
      const row = insertOrder({
        id: newId(), shop_id: s.id, day: '', day_no: null, created_at: new Date().toISOString(), channel: 'qr',
        table_no: table, customer_name: nm, ref: null, payment_method: 'cash', payment_status: 'pending',
        status: 'placed', seen: false, total, fee_pct: 0, lines, view_token: token,
      })
      return { id: row.id, day_no: row.day_no ?? 0, view_token: token, total }
    },
    async getQrOrder(id, token) {
      db = load()
      const o = db.orders.find((x) => x.id === id && x.view_token === token)
      const s = o && db.shops.find((x) => x.id === o.shop_id)
      if (!o || !s) return null
      return {
        id: o.id, day_no: o.day_no ?? 0, total: o.total, lines: o.lines, payment_status: o.payment_status, status: o.status,
        seen: o.seen, table_no: o.table_no ?? 0, created_at: o.created_at,
        shop: { name: s.name, accent: s.accent, currency: s.currency, slug: s.slug },
      }
    },

    async sendFeedback(shopId, message, page) {
      db = load()
      db.feedback.unshift({ id: Date.now(), shop_id: shopId, message, page, created_at: new Date().toISOString() })
      commit()
    },
    logEvent(shopId, name) {
      db = load()
      db.events.push({ shop_id: shopId, name, created_at: new Date().toISOString() })
      if (db.events.length > 500) db.events = db.events.slice(-500)
      commit()
    },
    async adminStats() {
      db = load()
      const today = istDay()
      const weekAgo = Date.now() - 7 * 864e5
      return db.shops.map((s) => {
        const os = db.orders.filter((o) => o.shop_id === s.id)
        const placed = os.filter((o) => o.status === 'placed')
        const recent = placed.filter((o) => Date.parse(o.created_at) > weekAgo)
        return {
          shop_id: s.id, name: s.name, slug: s.slug, created_at: new Date().toISOString(), members: 1,
          orders_today: placed.filter((o) => o.day === today).length,
          orders_7d: recent.length,
          active_days_7d: new Set(os.filter((o) => Date.parse(o.created_at) > weekAgo).map((o) => o.day)).size,
          last_order_at: os.length ? os[os.length - 1].created_at : null,
          events_7d: db.events.filter((e) => e.shop_id === s.id && Date.parse(e.created_at) > weekAgo).length,
          feedback_count: db.feedback.filter((f) => f.shop_id === s.id).length,
        }
      })
    },
    adminFeedback: async () => (db = load()).feedback,
  }
}

export { DEMO_SHOP_ID }
