import { round2 } from './format'
import { isAppChannel, type Channel, type Item, type Line, type QrLineRequest, type Shop } from './types'

export const unitPrice = (l: Pick<Line, 'price' | 'addons'>) => l.price + l.addons.reduce((s, a) => s + a.price, 0)
export const lineTotal = (l: Line) => round2(unitPrice(l) * l.qty)
export const orderTotal = (lines: Line[]) => round2(lines.reduce((s, l) => s + lineTotal(l), 0))

/** Lowest price shown on a menu tile: the item price, or the cheapest size. */
export const fromPrice = (it: Item) => (it.sizes.length ? Math.min(...it.sizes.map((s) => s.price)) : it.price)
export const needsChoice = (it: Item) => it.sizes.length > 0 || it.flavours.length > 0 || it.addon_ids.length > 0

export const sizePrice = (it: Item, size: string | null) =>
  it.sizes.length ? (it.sizes.find((s) => s.name === size)?.price ?? null) : it.price

/** Same line = same item with the same choices; used to merge taps into one line. */
export const lineKey = (l: Pick<Line, 'item_id' | 'size' | 'flavour' | 'addons'>) =>
  [l.item_id, l.size ?? '', l.flavour ?? '', l.addons.map((a) => a.id).sort().join('+')].join('|')

export const describeLine = (l: Line) => {
  const bits = [l.size, l.flavour, ...l.addons.map((a) => '+ ' + a.name)].filter(Boolean)
  return bits.join(', ')
}

/** Delivery apps can list the shop at higher prices; orders on that channel use them. */
export function channelMarkup(shop: Pick<Shop, 'channels'>, channel: Channel) {
  return isAppChannel(channel) ? Number(shop.channels?.[channel]?.markup) || 0 : 0
}
export function channelFee(shop: Pick<Shop, 'channels'>, channel: Channel) {
  return isAppChannel(channel) ? Number(shop.channels?.[channel]?.fee) || 0 : 0
}
export function priceForChannel(lines: Line[], shop: Pick<Shop, 'channels'>, channel: Channel): Line[] {
  const m = channelMarkup(shop, channel)
  if (!m) return lines
  const up = (p: number) => Math.round(p * (1 + m / 100))
  return lines.map((l) => ({ ...l, price: up(l.price), addons: l.addons.map((a) => ({ ...a, price: up(a.price) })) }))
}

/**
 * Builds priced lines for a customer order from the menu. Mirrors place_qr_order in the
 * database (used by demo mode, and by the customer page to show totals). Throws the same messages.
 */
export function priceQrOrder(menu: Item[], req: QrLineRequest[]): { lines: Line[]; total: number } {
  if (!req.length || req.length > 50) throw new Error('Your order is empty')
  const byId = new Map(menu.map((i) => [i.id, i]))
  const lines: Line[] = req.map((r) => {
    const it = byId.get(r.item_id)
    if (!it || !it.visible || it.is_addon) throw new Error('An item in your order is no longer available')
    if (!Number.isInteger(r.qty) || r.qty < 1 || r.qty > 50) throw new Error('Invalid quantity')
    const size = it.sizes.length ? r.size : null
    const base = sizePrice(it, size)
    if (base == null) throw new Error(`Please pick a size for ${it.name}`)
    const flavour = it.flavours.length ? r.flavour : null
    if (it.flavours.length && (!flavour || !it.flavours.includes(flavour))) throw new Error(`Please pick a flavour for ${it.name}`)
    const addons = r.addon_ids.map((id) => {
      const a = byId.get(id)
      if (!a || !a.is_addon || !a.visible || !it.addon_ids.includes(id)) throw new Error('An extra in your order is no longer available')
      return { id: a.id, name: a.name, price: a.price }
    })
    return { item_id: it.id, name: it.name, price: base, size, flavour, addons, qty: r.qty }
  })
  return { lines, total: orderTotal(lines) }
}
