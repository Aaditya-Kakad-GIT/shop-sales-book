import { fmtHourRange, money, plural, WEEKDAYS } from './format'
import type { Report } from './reports'
import type { Item } from './types'

export interface Insight {
  id: string
  text: string
  tone: 'good' | 'bad' | 'info'
}

const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)

/**
 * Turns a report into a few plain sentences an owner can act on.
 * Each rule stays quiet until there is enough data for it to be true.
 */
export function buildInsights(cur: Report, prev: Report | null, prevLabel: string, menu: Item[], cy = '₹'): Insight[] {
  const out: Insight[] = []
  const m = (n: number) => money(Math.round(n), cy)

  if (cur.payments.pendingOrders > 0) {
    out.push({
      id: 'pending',
      tone: 'bad',
      text: `${plural(cur.payments.pendingOrders, 'table order is', 'table orders are')} still waiting for payment (${m(cur.payments.pending)}).`,
    })
  }

  if (prev && prev.orders >= 5 && prev.revenue > 0 && cur.orders > 0) {
    const ch = pctOf(cur.revenue - prev.revenue, prev.revenue)
    if (Math.abs(ch) >= 5) {
      out.push({
        id: 'trend',
        tone: ch > 0 ? 'good' : 'bad',
        text: `Sales are ${ch > 0 ? 'up' : 'down'} ${Math.abs(ch)}% on ${prevLabel}: ${m(cur.revenue)} against ${m(prev.revenue)}.`,
      })
    }
  }

  const top = cur.items[0]
  if (top && top.qty >= 3) {
    const totalQty = cur.items.reduce((s, i) => s + i.qty, 0)
    const share = pctOf(top.qty, totalQty)
    out.push({
      id: 'best',
      tone: 'info',
      text: `${top.name} is your best seller: ${top.qty} sold for ${m(top.revenue)}${share >= 15 ? `, ${share}% of everything sold` : ''}.`,
    })
  }

  if (cur.orders >= 10) {
    let best = 0
    cur.hours.forEach((h, i) => { if (h.orders > cur.hours[best].orders) best = i })
    out.push({
      id: 'hour',
      tone: 'info',
      text: `${fmtHourRange(best)} is your busiest hour, with ${pctOf(cur.hours[best].orders, cur.orders)}% of orders. Have staff and stock ready before it.`,
    })
  }

  if (cur.dayCount >= 14 && cur.orders >= 20) {
    const avgs = cur.weekdays.map((w, i) => ({ i, avg: w.days ? w.revenue / w.days : 0, days: w.days })).filter((w) => w.days > 0)
    const overall = cur.revenue / cur.dayCount
    const slow = avgs.reduce((a, b) => (b.avg < a.avg ? b : a))
    const busy = avgs.reduce((a, b) => (b.avg > a.avg ? b : a))
    if (overall > 0 && slow.avg < overall * 0.8) {
      out.push({
        id: 'slowday',
        tone: 'info',
        text: `${WEEKDAYS[slow.i]}s are your slowest day, about ${m(slow.avg)} against ${m(overall)} on an average day. ${WEEKDAYS[busy.i]}s are your best.`,
      })
    }
  }

  if (cur.commission > 0) {
    const appRevenue = cur.channels.filter((c) => c.commission > 0).reduce((s, c) => s + c.revenue, 0)
    out.push({
      id: 'commission',
      tone: 'bad',
      text: `Delivery apps kept ${m(cur.commission)} in commission, ${pctOf(cur.commission, appRevenue)}% of what those orders brought in.`,
    })
  }

  if (prev) {
    const prevQty = new Map(prev.items.map((i) => [i.id, i.qty]))
    type Move = { name: string; cur: number; prev: number; ch: number }
    let rising = null as Move | null
    let falling = null as Move | null
    for (const it of cur.items) {
      const p = prevQty.get(it.id) ?? 0
      if (it.qty >= 5 && p >= 3) {
        const ch = pctOf(it.qty - p, p)
        if (ch >= 30 && (!rising || ch > rising.ch)) rising = { name: it.name, cur: it.qty, prev: p, ch }
      }
    }
    for (const p of prev.items) {
      const c = cur.items.find((i) => i.id === p.id)?.qty ?? 0
      const ch = pctOf(c - p.qty, p.qty)
      if (p.qty >= 8 && ch <= -40 && (!falling || ch < falling.ch)) falling = { name: p.name, cur: c, prev: p.qty, ch }
    }
    if (rising) out.push({ id: 'rising', tone: 'good', text: `${rising.name} is picking up: ${rising.cur} sold against ${rising.prev} in ${prevLabel}.` })
    if (falling) out.push({ id: 'falling', tone: 'bad', text: `${falling.name} has slowed down: ${falling.cur} sold against ${falling.prev} in ${prevLabel}.` })
  }

  if (cur.addonRevenue > 0 && cur.addons[0]) {
    out.push({
      id: 'addons',
      tone: 'good',
      text: `Extras brought in ${m(cur.addonRevenue)}. ${cur.addons[0].name} was added ${plural(cur.addons[0].qty, 'time')}.`,
    })
  }

  if (cur.dayCount >= 7 && cur.orders >= 20) {
    const sold = new Set(cur.items.map((i) => i.id))
    const dead = menu.filter((i) => i.visible && !i.is_addon && !sold.has(i.id))
    if (dead.length) {
      const names = dead.slice(0, 3).map((d) => d.name).join(', ')
      out.push({
        id: 'dead',
        tone: 'info',
        text: `${plural(dead.length, 'menu item')} didn't sell at all: ${names}${dead.length > 3 ? ' and more' : ''}. Worth a look.`,
      })
    }
  }

  return out
}
