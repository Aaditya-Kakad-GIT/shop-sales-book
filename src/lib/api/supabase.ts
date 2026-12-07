import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Item, Order, QrOrderStatus, Shop } from '../types'
import { outbox } from './outbox'
import type { Api, OrderEvent, Session } from './types'

const num = (v: unknown) => Number(v) || 0

function mapItem(r: Record<string, unknown>): Item {
  return {
    id: String(r.id),
    shop_id: String(r.shop_id),
    name: String(r.name ?? ''),
    section: String(r.section ?? ''),
    price: num(r.price),
    flavours: (r.flavours as string[]) ?? [],
    sizes: ((r.sizes as { name: string; price: unknown }[]) ?? []).map((s) => ({ name: s.name, price: num(s.price) })),
    is_addon: Boolean(r.is_addon),
    addon_ids: (r.addon_ids as string[]) ?? [],
    visible: r.visible !== false,
    sort: num(r.sort),
  }
}

export function mapOrder(r: Record<string, unknown>): Order {
  const lines = ((r.lines as Order['lines']) ?? []).map((l) => ({
    ...l,
    price: num(l.price),
    qty: num(l.qty),
    size: l.size ?? null,
    flavour: l.flavour ?? null,
    addons: (l.addons ?? []).map((a) => ({ ...a, price: num(a.price) })),
  }))
  return {
    id: String(r.id),
    shop_id: String(r.shop_id),
    day: String(r.day),
    day_no: r.day_no == null ? null : num(r.day_no),
    created_at: String(r.created_at),
    channel: r.channel as Order['channel'],
    table_no: r.table_no == null ? null : num(r.table_no),
    customer_name: (r.customer_name as string) ?? null,
    ref: (r.ref as string) ?? null,
    payment_method: r.payment_method as Order['payment_method'],
    payment_status: r.payment_status as Order['payment_status'],
    status: r.status as Order['status'],
    seen: r.seen !== false,
    total: num(r.total),
    fee_pct: num(r.fee_pct),
    lines,
  }
}

function mapShop(r: Record<string, unknown>): Shop {
  const ch = (r.channels ?? {}) as Shop['channels']
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    accent: String(r.accent ?? '#0e6a5b'),
    currency: String(r.currency ?? '₹'),
    table_count: num(r.table_count),
    qr_ordering: r.qr_ordering !== false,
    channels: {
      zomato: { fee: num(ch.zomato?.fee), markup: num(ch.zomato?.markup) },
      swiggy: { fee: num(ch.swiggy?.fee), markup: num(ch.swiggy?.markup) },
    },
  }
}

/** Columns the app may write on an order; the server fills in day, number and token. */
function orderRow(o: Order) {
  return {
    id: o.id,
    shop_id: o.shop_id,
    created_at: o.created_at,
    channel: o.channel,
    table_no: o.table_no,
    customer_name: o.customer_name,
    ref: o.ref,
    payment_method: o.payment_method,
    payment_status: o.payment_status,
    status: o.status,
    seen: o.seen,
    total: o.total,
    fee_pct: o.fee_pct,
    lines: o.lines,
  }
}

const friendly = (e: { message?: string } | null) => new Error(e?.message || 'Something went wrong. Please try again.')

export function supabaseApi(url: string, key: string): Api {
  const sb: SupabaseClient = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  const listeners = new Set<(e: OrderEvent) => void>()
  const emit = (e: OrderEvent) => listeners.forEach((l) => l(e))
  let flushing = false

  /** Sends queued orders. Safe to call often. */
  async function flush() {
    if (flushing) return
    flushing = true
    try {
      for (const o of outbox.list()) {
        const { data, error } = await sb.from('orders').upsert(orderRow(o), { onConflict: 'id', ignoreDuplicates: true }).select()
        if (error) {
          // A network failure has no code: stop and retry later. An order the server rejects
          // stays queued too (shown as "not sent"), so nothing taken at the counter is silently dropped.
          if (!error.code) break
          continue
        }
        let row = data?.[0]
        if (!row) row = (await sb.from('orders').select('*').eq('id', o.id).maybeSingle()).data ?? undefined
        if (row) {
          outbox.remove(o.id)
          emit({ kind: 'synced', localId: o.id, order: mapOrder(row) })
        }
      }
    } finally {
      flushing = false
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => void flush())
    setInterval(() => { if (outbox.list().length) void flush() }, 20000)
  }

  const session = (s: { user: { id: string; email?: string } } | null): Session | null =>
    s ? { userId: s.user.id, email: s.user.email ?? '' } : null

  return {
    mode: 'supabase',

    async getSession() {
      const { data } = await sb.auth.getSession()
      return session(data.session)
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, s) => cb(session(s)))
      return () => data.subscription.unsubscribe()
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password })
      if (error) throw friendly(error)
    },
    async signUp(email, password) {
      const { data, error } = await sb.auth.signUp({ email, password })
      if (error) throw friendly(error)
      return { needsConfirmation: !data.session }
    },
    async signOut() {
      await sb.auth.signOut()
    },

    async myShops() {
      const { data, error } = await sb.from('shops').select('*').order('created_at')
      if (error) throw friendly(error)
      return (data ?? []).map(mapShop)
    },
    async createShop(name, slug) {
      const { data, error } = await sb.rpc('create_shop', { p_name: name, p_slug: slug })
      if (error) throw error.code === '23505' ? new Error('That web address is taken. Try another.') : friendly(error)
      return mapShop(data as Record<string, unknown>)
    },
    async updateShop(id, patch) {
      const { data, error } = await sb.from('shops').update(patch).eq('id', id).select().single()
      if (error) throw error.code === '23505' ? new Error('That web address is taken. Try another.') : friendly(error)
      return mapShop(data)
    },
    async isAdmin() {
      const { data } = await sb.rpc('is_platform_admin')
      return Boolean(data)
    },

    async listItems(shopId) {
      const { data, error } = await sb.from('items').select('*').eq('shop_id', shopId).order('sort').order('name')
      if (error) throw friendly(error)
      return (data ?? []).map(mapItem)
    },
    async saveItem(item) {
      const row = { ...item }
      const { data, error } = await sb.from('items').upsert(row).select().single()
      if (error) throw friendly(error)
      return mapItem(data)
    },
    async deleteItem(id) {
      const { error } = await sb.from('items').delete().eq('id', id)
      if (error) throw friendly(error)
    },

    async listOrders(shopId, from, to) {
      const out: Order[] = []
      const page = 1000
      for (let i = 0; ; i += page) {
        let q = sb.from('orders').select('*').eq('shop_id', shopId)
        if (from) q = q.gte('day', from)
        if (to) q = q.lte('day', to)
        const { data, error } = await q.order('created_at').range(i, i + page - 1)
        if (error) throw friendly(error)
        out.push(...(data ?? []).map(mapOrder))
        if (!data || data.length < page) break
      }
      return out
    },
    async addOrder(order) {
      outbox.put(order)
      void flush()
      return { ...order, unsynced: true }
    },
    async updateOrder(order, patch) {
      if (outbox.get(order.id)) {
        const next = { ...order, ...patch, unsynced: true }
        outbox.put(next)
        void flush()
        return next
      }
      const body = { ...orderRow({ ...order, ...patch }) } as Record<string, unknown>
      delete body.id
      delete body.shop_id
      delete body.created_at
      const { data, error } = await sb.from('orders').update(body).eq('id', order.id).select().single()
      if (error) throw new Error("Couldn't save the change. Check your connection and try again.")
      return mapOrder(data)
    },
    unsyncedOrders: (shopId) => outbox.list(shopId),
    subscribeOrders(shopId, cb) {
      listeners.add(cb)
      const ch = sb
        .channel('orders-' + shopId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `shop_id=eq.${shopId}` }, (p) => {
          if (p.new && (p.new as { id?: string }).id) cb({ kind: 'upsert', order: mapOrder(p.new as Record<string, unknown>) })
        })
        .subscribe()
      void flush()
      return () => {
        listeners.delete(cb)
        void sb.removeChannel(ch)
      }
    },

    async getPublicMenu(slug) {
      const { data, error } = await sb.rpc('get_public_menu', { p_slug: slug })
      if (error) throw friendly(error)
      if (!data) return null
      const d = data as { shop: Record<string, unknown>; items: Record<string, unknown>[] }
      return {
        shop: {
          id: String(d.shop.id),
          slug: String(d.shop.slug),
          name: String(d.shop.name),
          accent: String(d.shop.accent),
          currency: String(d.shop.currency),
          table_count: num(d.shop.table_count),
          qr_ordering: d.shop.qr_ordering !== false,
        },
        items: d.items.map((i) => mapItem({ ...i, shop_id: d.shop.id, visible: true })),
      }
    },
    async placeQrOrder(slug, table, name, lines) {
      const { data, error } = await sb.rpc('place_qr_order', { p_slug: slug, p_table: table, p_name: name, p_lines: lines })
      if (error) throw friendly(error)
      return data as { id: string; day_no: number; view_token: string; total: number }
    },
    async getQrOrder(id, token) {
      const { data, error } = await sb.rpc('get_qr_order', { p_id: id, p_token: token })
      if (error) throw friendly(error)
      if (!data) return null
      const d = data as Record<string, unknown>
      const o = mapOrder({ ...d, shop_id: '', day: '' })
      return {
        id: o.id,
        day_no: o.day_no ?? 0,
        total: o.total,
        lines: o.lines,
        payment_status: o.payment_status,
        status: o.status,
        seen: o.seen,
        table_no: o.table_no ?? 0,
        created_at: o.created_at,
        shop: d.shop as QrOrderStatus['shop'],
      }
    },

    async sendFeedback(shopId, message, page) {
      const { data } = await sb.auth.getSession()
      const { error } = await sb.from('feedback').insert({ shop_id: shopId, message, page, user_id: data.session?.user.id })
      if (error) throw friendly(error)
    },
    logEvent(shopId, name, props = {}) {
      void sb.auth.getSession().then(({ data }) => {
        if (data.session) void sb.from('events').insert({ shop_id: shopId, name, props, user_id: data.session.user.id })
      })
    },
    async adminStats() {
      const { data, error } = await sb.rpc('admin_shop_stats')
      if (error) throw friendly(error)
      return (data ?? []) as Awaited<ReturnType<Api['adminStats']>>
    },
    async adminFeedback() {
      const { data, error } = await sb.from('feedback').select('id, shop_id, message, page, created_at').order('created_at', { ascending: false }).limit(200)
      if (error) throw friendly(error)
      return data ?? []
    },
  }
}
