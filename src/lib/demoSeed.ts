import { addDays, istDay, istHour } from './format'
import { channelFee, orderTotal, priceForChannel } from './pricing'
import type { Channel, Item, Line, Order, Shop } from './types'

// Sample café used by demo mode, with 10 weeks of believable orders so reports have something to show.

export const DEMO_SHOP_ID = 'demo-shop'

export function demoShop(): Shop {
  return {
    id: DEMO_SHOP_ID,
    slug: 'chai-and-co',
    name: 'Chai & Co. (demo)',
    accent: '#0e6a5b',
    currency: '₹',
    table_count: 6,
    qr_ordering: true,
    channels: { zomato: { fee: 25, markup: 10 }, swiggy: { fee: 22, markup: 10 } },
  }
}

const it = (id: string, name: string, section: string, price: number, extra: Partial<Item> = {}): Item => ({
  id,
  shop_id: DEMO_SHOP_ID,
  name,
  section,
  price,
  flavours: [],
  sizes: [],
  is_addon: false,
  addon_ids: [],
  visible: true,
  sort: 0,
  ...extra,
})

export function demoItems(): Item[] {
  return [
    it('a-cheese', 'Extra cheese', 'Extras', 20, { is_addon: true }),
    it('a-shot', 'Extra espresso shot', 'Extras', 30, { is_addon: true }),
    it('a-butter', 'Extra butter', 'Extras', 10, { is_addon: true }),
    it('cutting', 'Cutting chai', 'Chai & Coffee', 15),
    it('masala', 'Masala chai', 'Chai & Coffee', 25),
    it('hotcoffee', 'Hot coffee', 'Chai & Coffee', 50, { addon_ids: ['a-shot'] }),
    it('coldcoffee', 'Cold coffee', 'Chai & Coffee', 0, {
      sizes: [{ name: 'Regular', price: 90 }, { name: 'Large', price: 130 }],
      addon_ids: ['a-shot'],
    }),
    it('shake', 'Thick shake', 'Shakes', 120, { flavours: ['Oreo', 'Mango', 'Chocolate', 'KitKat'] }),
    it('vadapav', 'Vada pav', 'Snacks', 25, { addon_ids: ['a-cheese', 'a-butter'] }),
    it('maggi', 'Maggi', 'Snacks', 60, { flavours: ['Classic', 'Masala', 'Schezwan'], addon_ids: ['a-cheese', 'a-butter'] }),
    it('sandwich', 'Grilled sandwich', 'Snacks', 90, { flavours: ['Veg', 'Paneer', 'Corn'], addon_ids: ['a-cheese'] }),
    it('fries', 'French fries', 'Snacks', 0, { sizes: [{ name: 'Regular', price: 80 }, { name: 'Peri peri', price: 100 }] }),
    it('brownie', 'Brownie', 'Desserts', 80),
    it('bunmaska', 'Bun maska', 'Snacks', 30, { addon_ids: ['a-butter'] }),
  ]
}

function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(r: () => number, weighted: [T, number][]) => {
  const sum = weighted.reduce((s, [, w]) => s + w, 0)
  let x = r() * sum
  for (const [v, w] of weighted) if ((x -= w) <= 0) return v
  return weighted[0][0]
}

const DAYS = 70

// Orders per hour (India time): morning chai rush and an evening peak.
const HOUR_WEIGHT = [0, 0, 0, 0, 0, 0, 0, 2, 5, 6, 4, 3, 3, 3, 2, 3, 5, 7, 8, 6, 4, 2, 1, 0]

export function demoOrders(now = new Date()): Order[] {
  const r = rng(42)
  const shop = demoShop()
  const items = demoItems()
  const byId = new Map(items.map((i) => [i.id, i]))
  const today = istDay(now)
  const nowHour = istHour(now)
  const orders: Order[] = []
  const popular: [string, number][] = [
    ['cutting', 30], ['masala', 22], ['coldcoffee', 14], ['vadapav', 16], ['maggi', 10],
    ['sandwich', 8], ['shake', 7], ['fries', 6], ['hotcoffee', 5], ['bunmaska', 9], ['brownie', 2],
  ]

  for (let back = DAYS - 1; back >= 0; back--) {
    const day = addDays(today, -back)
    const wd = new Date(day + 'T00:00:00Z').getUTCDay()
    const base = wd === 0 || wd === 6 ? 46 : wd === 2 ? 24 : 34
    const count = Math.round(base * (0.85 + r() * 0.3) * (1 + (DAYS - 1 - back) * 0.003))
    let no = 0
    const times: number[] = []
    for (let i = 0; i < count; i++) {
      const hour = pick(r, HOUR_WEIGHT.map((w, h) => [h, w] as [number, number]))
      if (back === 0 && hour >= nowHour) continue
      times.push(hour * 60 + Math.floor(r() * 60))
    }
    times.sort((a, b) => a - b)
    for (const t of times) {
      const channel: Channel = pick(r, [['counter', 62], ['qr', 14], ['zomato', 10], ['swiggy', 9], ['phone', 5]])
      const lines: Line[] = []
      const n = 1 + Math.floor(r() * r() * 4)
      for (let k = 0; k < n; k++) {
        // Late in the period, cold coffee picks up and sandwiches slow down.
        const weights = popular.map(([id, w]) => [id, id === 'coldcoffee' && back < 7 ? w * 1.8 : id === 'sandwich' && back < 7 ? w * 0.4 : w] as [string, number])
        const item = byId.get(pick(r, weights))!
        const size = item.sizes.length ? item.sizes[Math.floor(r() * item.sizes.length)] : null
        const flavour = item.flavours.length ? item.flavours[Math.floor(r() * item.flavours.length)] : null
        const addons = item.addon_ids.filter(() => r() < 0.18).map((id) => byId.get(id)!).map((a) => ({ id: a.id, name: a.name, price: a.price }))
        const qty = item.id === 'cutting' ? 1 + Math.floor(r() * 3) : 1
        lines.push({ item_id: item.id, name: item.name, price: size ? size.price : item.price, size: size?.name ?? null, flavour, addons, qty })
      }
      const priced = priceForChannel(lines, shop, channel)
      const created = new Date(`${day}T00:00:00+05:30`)
      created.setMinutes(t)
      const upi = channel === 'zomato' || channel === 'swiggy' || r() < 0.55
      orders.push({
        id: `demo-${day}-${++no}`,
        shop_id: DEMO_SHOP_ID,
        day,
        day_no: no,
        created_at: created.toISOString(),
        channel,
        table_no: channel === 'qr' ? 1 + Math.floor(r() * shop.table_count) : null,
        customer_name: channel === 'qr' ? pick(r, [['Riya', 1], ['Aman', 1], ['Sana', 1], ['Kabir', 1], ['Meera', 1]]) : null,
        ref: channel === 'zomato' || channel === 'swiggy' ? String(10000 + Math.floor(r() * 89999)) : null,
        payment_method: upi ? 'upi' : 'cash',
        payment_status: 'paid',
        status: r() < 0.01 ? 'void' : 'placed',
        seen: true,
        total: orderTotal(priced),
        fee_pct: channelFee(shop, channel),
        lines: priced,
      })
    }
  }
  return orders
}
