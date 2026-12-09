import { addDays, daysBetween, istDay, istHour, round2, weekdayOf } from './format'
import { isAppChannel, type Channel, type Order } from './types'

export type RangeId = 'today' | '7' | '30' | 'month' | 'all'
export const RANGES: { id: RangeId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'all', label: 'All time' },
]

export interface Bounds {
  from: string
  to: string
  prev: { from: string; to: string } | null
  label: string // "the previous 7 days"
}

/** Day range for a report, plus the equal-length period before it for comparisons. */
export function rangeBounds(range: RangeId, today: string, firstDay: string | null): Bounds {
  if (range === 'today') return { from: today, to: today, prev: { from: addDays(today, -7), to: addDays(today, -7) }, label: 'the same day last week' }
  if (range === '7' || range === '30') {
    const n = Number(range)
    const from = addDays(today, -(n - 1))
    return { from, to: today, prev: { from: addDays(from, -n), to: addDays(from, -1) }, label: `the previous ${n} days` }
  }
  if (range === 'month') {
    const from = today.slice(0, 8) + '01'
    const n = daysBetween(from, today) + 1
    const prevFrom = addDays(from, -1).slice(0, 8) + '01'
    return { from, to: today, prev: { from: prevFrom, to: addDays(prevFrom, n - 1) }, label: 'the same days last month' }
  }
  return { from: firstDay ?? today, to: today, prev: null, label: '' }
}

export interface Ranked {
  id: string
  name: string
  qty: number
  revenue: number
}
export interface ChannelRow {
  channel: Channel
  orders: number
  revenue: number
  commission: number
  net: number
}
export interface Report {
  from: string
  to: string
  dayCount: number
  revenue: number
  orders: number
  avg: number
  commission: number
  net: number
  items: Ranked[] // add-ons never appear here
  addons: Ranked[]
  addonRevenue: number
  channels: ChannelRow[]
  hours: { orders: number; revenue: number }[] // 24
  weekdays: { orders: number; revenue: number; days: number }[] // 7, Sunday first
  payments: { cash: number; upi: number; pending: number; cashOrders: number; upiOrders: number; pendingOrders: number }
  daily: DayRow[]
  /** units sold (add-ons not counted) */
  itemsSold: number
  /** orders with 1, 2, 3 and 4+ units */
  basket: [number, number, number, number]
  /** orders that had at least one extra */
  withExtras: { orders: number; revenue: number }
  voids: { orders: number; value: number }
  tables: { table: number; orders: number; revenue: number }[]
  /** items most often in the same order */
  pairs: { a: string; b: string; orders: number }[]
  /** orders by weekday (Sunday first) and hour */
  grid: number[][]
  itemStats: Record<string, ItemStat>
}
export interface DayRow {
  day: string
  revenue: number
  orders: number
  cash: number
  upi: number
  app: number
  pending: number
}
export interface ItemStat {
  hours: number[] // units per hour of day
  days: Record<string, number> // units per day
  variants: { name: string; qty: number }[]
  withExtras: number // units sold with at least one extra
}

export function buildReport(all: Order[], from: string, to: string): Report {
  const orders = all.filter((o) => o.status === 'placed' && o.day >= from && o.day <= to)
  const items = new Map<string, Ranked>()
  const addons = new Map<string, Ranked>()
  const channels = new Map<Channel, ChannelRow>()
  const hours = Array.from({ length: 24 }, () => ({ orders: 0, revenue: 0 }))
  const dayCount = daysBetween(from, to) + 1
  const weekdays = Array.from({ length: 7 }, () => ({ orders: 0, revenue: 0, days: 0 }))
  for (let i = 0; i < dayCount; i++) weekdays[weekdayOf(addDays(from, i))].days++
  const daily = new Map<string, DayRow>()
  for (let i = 0; i < dayCount && dayCount <= 400; i++) {
    const d = addDays(from, i)
    daily.set(d, { day: d, revenue: 0, orders: 0, cash: 0, upi: 0, app: 0, pending: 0 })
  }
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  const basket: [number, number, number, number] = [0, 0, 0, 0]
  const withExtras = { orders: 0, revenue: 0 }
  const tables = new Map<number, { table: number; orders: number; revenue: number }>()
  const pairs = new Map<string, { a: string; b: string; orders: number }>()
  const stats = new Map<string, { hours: number[]; days: Record<string, number>; variants: Map<string, number>; withExtras: number }>()
  let itemsSold = 0
  const voids = { orders: 0, value: 0 }
  for (const o of all) {
    if (o.status === 'void' && o.day >= from && o.day <= to) {
      voids.orders++
      voids.value += Number(o.total) || 0
    }
  }
  const payments = { cash: 0, upi: 0, pending: 0, cashOrders: 0, upiOrders: 0, pendingOrders: 0 }
  let revenue = 0
  let commission = 0
  let addonRevenue = 0

  const bump = (m: Map<string, Ranked>, id: string, name: string, qty: number, rev: number) => {
    const r = m.get(id) ?? { id, name, qty: 0, revenue: 0 }
    r.qty += qty
    r.revenue += rev
    r.name = name
    m.set(id, r)
  }

  for (const o of orders) {
    const total = Number(o.total) || 0
    const fee = isAppChannel(o.channel) ? (total * (Number(o.fee_pct) || 0)) / 100 : 0
    revenue += total
    commission += fee
    const c = channels.get(o.channel) ?? { channel: o.channel, orders: 0, revenue: 0, commission: 0, net: 0 }
    c.orders++
    c.revenue += total
    c.commission += fee
    c.net += total - fee
    channels.set(o.channel, c)

    const hour = istHour(o.created_at)
    const h = hours[hour]
    grid[weekdayOf(o.day)][hour]++
    h.orders++
    h.revenue += total
    const w = weekdays[weekdayOf(o.day)]
    w.orders++
    w.revenue += total
    const d = daily.get(o.day)
    if (d) {
      d.orders++
      d.revenue += total
      if (isAppChannel(o.channel)) d.app += total
      else if (o.payment_status === 'pending') d.pending += total
      else if (o.payment_method === 'upi') d.upi += total
      else d.cash += total
    }
    if (o.table_no != null) {
      const t = tables.get(o.table_no) ?? { table: o.table_no, orders: 0, revenue: 0 }
      t.orders++
      t.revenue += total
      tables.set(o.table_no, t)
    }
    const units = o.lines.reduce((n, l) => n + l.qty, 0)
    itemsSold += units
    basket[Math.min(3, Math.max(1, units) - 1)]++
    if (o.lines.some((l) => l.addons.length)) {
      withExtras.orders++
      withExtras.revenue += total
    }
    const names = [...new Map(o.lines.map((l) => [l.item_id, l.name])).values()].sort()
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        const k = names[i] + '\u0000' + names[j]
        const p = pairs.get(k) ?? { a: names[i], b: names[j], orders: 0 }
        p.orders++
        pairs.set(k, p)
      }

    if (!isAppChannel(o.channel)) {
      if (o.payment_status === 'pending') {
        payments.pending += total
        payments.pendingOrders++
      } else if (o.payment_method === 'upi') {
        payments.upi += total
        payments.upiOrders++
      } else {
        payments.cash += total
        payments.cashOrders++
      }
    }

    for (const l of o.lines) {
      bump(items, l.item_id, l.name, l.qty, l.price * l.qty)
      const st = stats.get(l.item_id) ?? { hours: Array<number>(24).fill(0), days: {}, variants: new Map<string, number>(), withExtras: 0 }
      st.hours[hour] += l.qty
      st.days[o.day] = (st.days[o.day] ?? 0) + l.qty
      const v = [l.size, l.flavour].filter(Boolean).join(', ')
      if (v) st.variants.set(v, (st.variants.get(v) ?? 0) + l.qty)
      if (l.addons.length) st.withExtras += l.qty
      stats.set(l.item_id, st)
      for (const a of l.addons) {
        bump(addons, a.id, a.name, l.qty, a.price * l.qty)
        addonRevenue += a.price * l.qty
      }
    }
  }

  const byQty = (a: Ranked, b: Ranked) => b.qty - a.qty || b.revenue - a.revenue
  const r2 = (x: Ranked) => ({ ...x, revenue: round2(x.revenue) })
  return {
    from,
    to,
    dayCount,
    revenue: round2(revenue),
    orders: orders.length,
    avg: orders.length ? round2(revenue / orders.length) : 0,
    commission: round2(commission),
    net: round2(revenue - commission),
    items: [...items.values()].sort(byQty).map(r2),
    addons: [...addons.values()].sort(byQty).map(r2),
    addonRevenue: round2(addonRevenue),
    channels: [...channels.values()].sort((a, b) => b.revenue - a.revenue).map((c) => ({
      ...c,
      revenue: round2(c.revenue),
      commission: round2(c.commission),
      net: round2(c.net),
    })),
    hours,
    weekdays,
    payments,
    daily: [...daily.values()].map((d) => ({ ...d, revenue: round2(d.revenue), cash: round2(d.cash), upi: round2(d.upi), app: round2(d.app), pending: round2(d.pending) })),
    itemsSold,
    basket,
    withExtras: { orders: withExtras.orders, revenue: round2(withExtras.revenue) },
    voids: { orders: voids.orders, value: round2(voids.value) },
    tables: [...tables.values()].sort((a, b) => a.table - b.table).map((t) => ({ ...t, revenue: round2(t.revenue) })),
    pairs: [...pairs.values()].filter((p) => p.orders > 1).sort((a, b) => b.orders - a.orders).slice(0, 8),
    grid,
    itemStats: Object.fromEntries(
      [...stats.entries()].map(([id, st]) => [id, {
        hours: st.hours,
        days: st.days,
        variants: [...st.variants.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty),
        withExtras: st.withExtras,
      }]),
    ),
  }
}

export function ordersToCsv(orders: Order[]) {
  const head = ['Date', 'Order no', 'Time (IST)', 'Channel', 'Table', 'Customer', 'App order no', 'Payment', 'Payment status', 'Status', 'Items', 'Total', 'Commission %']
  const esc = (v: unknown) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = orders.map((o) => [
    o.day,
    o.day_no ?? '',
    new Date(o.created_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
    o.channel,
    o.table_no ?? '',
    o.customer_name ?? '',
    o.ref ?? '',
    o.payment_method,
    o.payment_status,
    o.status,
    o.lines
      .map((l) => `${l.qty}x ${l.name}${l.size ? ` (${l.size})` : ''}${l.flavour ? ` (${l.flavour})` : ''}${l.addons.map((a) => ` +${a.name}`).join('')}`)
      .join('; '),
    o.total,
    o.fee_pct,
  ])
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n')
}

export const todayKey = () => istDay()
