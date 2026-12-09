import { describe, expect, it } from 'vitest'
import { demoItems, demoOrders, demoShop } from '../src/lib/demoSeed'
import { addDays, istDay, istHour } from '../src/lib/format'
import { buildInsights } from '../src/lib/insights'
import { lineKey, orderTotal, priceForChannel, priceQrOrder } from '../src/lib/pricing'
import { buildReport, ordersToCsv, rangeBounds } from '../src/lib/reports'
import type { Order } from '../src/lib/types'

const menu = demoItems()

describe('pricing', () => {
  it('prices a customer order from the menu, ignoring nothing it should check', () => {
    const { lines, total } = priceQrOrder(menu, [
      { item_id: 'coldcoffee', size: 'Large', flavour: null, addon_ids: ['a-shot'], qty: 2 },
      { item_id: 'shake', size: null, flavour: 'Mango', addon_ids: [], qty: 1 },
    ])
    expect(lines[0].price).toBe(130)
    expect(total).toBe((130 + 30) * 2 + 120)
  })

  it('rejects missing choices and extras that do not belong', () => {
    expect(() => priceQrOrder(menu, [{ item_id: 'shake', size: null, flavour: null, addon_ids: [], qty: 1 }])).toThrow(/flavour/)
    expect(() => priceQrOrder(menu, [{ item_id: 'coldcoffee', size: 'Huge', flavour: null, addon_ids: [], qty: 1 }])).toThrow(/size/)
    expect(() => priceQrOrder(menu, [{ item_id: 'brownie', size: null, flavour: null, addon_ids: ['a-cheese'], qty: 1 }])).toThrow(/extra/)
    expect(() => priceQrOrder(menu, [{ item_id: 'a-cheese', size: null, flavour: null, addon_ids: [], qty: 1 }])).toThrow(/available/)
    expect(() => priceQrOrder(menu, [])).toThrow(/empty/)
  })

  it('applies delivery-app markup', () => {
    const lines = [{ item_id: 'x', name: 'X', price: 100, size: null, flavour: null, addons: [{ id: 'a', name: 'A', price: 20 }], qty: 2 }]
    const up = priceForChannel(lines, demoShop(), 'zomato')
    expect(orderTotal(up)).toBe((110 + 22) * 2)
    expect(priceForChannel(lines, demoShop(), 'counter')).toBe(lines)
  })

  it('treats the same choices in any add-on order as one line', () => {
    const a = { item_id: 'x', size: null, flavour: 'Oreo', addons: [{ id: '1', name: '', price: 0 }, { id: '2', name: '', price: 0 }] }
    const b = { ...a, addons: [...a.addons].reverse() }
    expect(lineKey(a)).toBe(lineKey(b))
  })
})

describe('dates', () => {
  it('uses India time for days and hours', () => {
    expect(istDay(new Date('2026-12-06T19:00:00Z'))).toBe('2026-12-07') // 00:30 IST
    expect(istHour('2026-12-06T19:00:00Z')).toBe(0)
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('reports', () => {
  const orders = demoOrders(new Date('2026-12-07T13:00:00Z'))
  const today = '2026-12-07'

  it('keeps add-ons out of the item ranking and counts them separately', () => {
    const b = rangeBounds('30', today, null)
    const r = buildReport(orders, b.from, b.to)
    expect(r.items.some((i) => i.id.startsWith('a-'))).toBe(false)
    expect(r.addons.length).toBeGreaterThan(0)
    const lineSum = r.items.reduce((s, i) => s + i.revenue, 0) + r.addonRevenue
    expect(Math.round(lineSum)).toBe(Math.round(r.revenue))
  })

  it('takes commission only on delivery apps and leaves voided orders out', () => {
    const b = rangeBounds('7', today, null)
    const r = buildReport(orders, b.from, b.to)
    const counter = r.channels.find((c) => c.channel === 'counter')!
    expect(counter.commission).toBe(0)
    expect(r.commission).toBeGreaterThan(0)
    const placed = orders.filter((o) => o.status === 'placed' && o.day >= b.from && o.day <= b.to)
    expect(r.orders).toBe(placed.length)
  })

  it('compares against an equal earlier period', () => {
    expect(rangeBounds('7', today, null).prev).toEqual({ from: '2026-11-24', to: '2026-11-30' })
    expect(rangeBounds('month', today, null).prev).toEqual({ from: '2026-11-01', to: '2026-11-07' })
  })

  it('writes plain-language insights', () => {
    const b = rangeBounds('30', today, null)
    const cur = buildReport(orders, b.from, b.to)
    const prev = buildReport(orders, b.prev!.from, b.prev!.to)
    const ins = buildInsights(cur, prev, b.label, menu)
    const ids = ins.map((i) => i.id)
    expect(ids).toContain('best')
    expect(ids).toContain('hour')
    expect(ids).toContain('commission')
    expect(ins.find((i) => i.id === 'slowday')?.text).toMatch(/Tuesdays/)
  })

  it('stays quiet without enough data', () => {
    const r = buildReport([], today, today)
    expect(buildInsights(r, null, '', menu)).toEqual([])
  })

  it('adds up the deeper numbers the full pages use', () => {
    const b = rangeBounds('30', today, null)
    const r = buildReport(orders, b.from, b.to)
    const placed = orders.filter((o) => o.status === 'placed' && o.day >= b.from && o.day <= b.to)
    // every order lands in exactly one basket size, one weekday-hour cell, and one payment column
    expect(r.basket.reduce((s, n) => s + n, 0)).toBe(r.orders)
    expect(r.grid.flat().reduce((s, n) => s + n, 0)).toBe(r.orders)
    for (const d of r.daily) expect(Math.round(d.cash + d.upi + d.app + d.pending)).toBe(Math.round(d.revenue))
    expect(r.itemsSold).toBe(placed.reduce((s, o) => s + o.lines.reduce((n, l) => n + l.qty, 0), 0))
    // voids are counted apart, never in sales
    const voided = orders.filter((o) => o.status === 'void' && o.day >= b.from && o.day <= b.to)
    expect(r.voids.orders).toBe(voided.length)
    // per-item stats match the ranking
    for (const it of r.items) {
      const st = r.itemStats[it.id]
      expect(st.hours.reduce((s, n) => s + n, 0)).toBe(it.qty)
      expect(Object.values(st.days).reduce((s, n) => s + n, 0)).toBe(it.qty)
    }
    expect(r.pairs.every((p) => p.a < p.b && p.orders > 1)).toBe(true)
  })

  it('exports CSV with quoting', () => {
    const o: Order = { ...orders[0], customer_name: 'A, "B"' }
    expect(ordersToCsv([o]).split('\n')[1]).toContain('"A, ""B"""')
  })
})
