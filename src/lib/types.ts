export type Channel = 'counter' | 'qr' | 'zomato' | 'swiggy' | 'phone'
export type AppChannel = 'zomato' | 'swiggy'
export type PaymentMethod = 'cash' | 'upi'

export const CHANNELS: { id: Channel; name: string; app?: boolean }[] = [
  { id: 'counter', name: 'Counter' },
  { id: 'qr', name: 'Table QR' },
  { id: 'zomato', name: 'Zomato', app: true },
  { id: 'swiggy', name: 'Swiggy', app: true },
  { id: 'phone', name: 'Phone / WhatsApp' },
]
export const channelName = (c: Channel) => CHANNELS.find((x) => x.id === c)?.name ?? c
export const isAppChannel = (c: Channel): c is AppChannel => c === 'zomato' || c === 'swiggy'

export interface ChannelSettings {
  fee: number // commission %
  markup: number // app prices higher than counter by %
}

export interface Shop {
  id: string
  slug: string
  name: string
  accent: string
  currency: string
  table_count: number
  qr_ordering: boolean
  channels: Record<AppChannel, ChannelSettings>
}

export interface Size {
  name: string
  price: number
}

export interface Item {
  id: string
  shop_id: string
  name: string
  section: string
  price: number
  flavours: string[]
  sizes: Size[]
  is_addon: boolean
  addon_ids: string[]
  visible: boolean
  sort: number
}

export interface LineAddon {
  id: string
  name: string
  price: number
}

/** One line of an order. `price` is the unit price before add-ons; add-on prices are per unit too. */
export interface Line {
  item_id: string
  name: string
  price: number
  size: string | null
  flavour: string | null
  addons: LineAddon[]
  qty: number
}

export interface Order {
  id: string
  shop_id: string
  day: string // YYYY-MM-DD in India time
  day_no: number | null // null while waiting to sync
  created_at: string
  channel: Channel
  table_no: number | null
  customer_name: string | null
  ref: string | null
  payment_method: PaymentMethod
  payment_status: 'paid' | 'pending'
  status: 'placed' | 'void'
  seen: boolean
  total: number
  fee_pct: number
  lines: Line[]
  /** set on orders saved on this device that have not reached the server yet */
  unsynced?: boolean
}

export interface PublicMenu {
  shop: Pick<Shop, 'id' | 'slug' | 'name' | 'accent' | 'currency' | 'table_count' | 'qr_ordering'>
  items: Item[]
}

/** What a customer's cart sends: ids and choices only, never prices. */
export interface QrLineRequest {
  item_id: string
  size: string | null
  flavour: string | null
  addon_ids: string[]
  qty: number
}

export interface PlacedQrOrder {
  id: string
  day_no: number
  view_token: string
  total: number
}

export interface QrOrderStatus {
  id: string
  day_no: number
  total: number
  lines: Line[]
  payment_status: 'paid' | 'pending'
  status: 'placed' | 'void'
  seen: boolean
  table_no: number
  created_at: string
  shop: { name: string; accent: string; currency: string; slug: string }
}

export interface ShopStat {
  shop_id: string
  name: string
  slug: string
  created_at: string
  members: number
  orders_today: number
  orders_7d: number
  active_days_7d: number
  last_order_at: string | null
  events_7d: number
  feedback_count: number
}

export interface FeedbackRow {
  id: number
  shop_id: string
  message: string
  page: string | null
  created_at: string
}
