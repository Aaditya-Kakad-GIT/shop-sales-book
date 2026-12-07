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
  daily: { day: string; revenue: number; orders: number }[]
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
  const daily = new Map<string, { day: string; revenue: number; orders: number }>()
  for (let i = 0; i < dayCount && dayCount <= 400; i++) {
    const d = addDays(from, i)
    daily.set(d, { day: d, revenue: 0, orders: 0 })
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

    const h = hours[istHour(o.created_at)]
    h.orders++
    h.revenue += total
    const w = weekdays[weekdayOf(o.day)]
    w.orders++
    w.revenue += total
    const d = daily.get(o.day)
    if (d) {
      d.orders++
      d.revenue += total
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
    daily: [...daily.values()],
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
