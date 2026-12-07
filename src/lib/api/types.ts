import type {
  FeedbackRow,
  Item,
  Order,
  PlacedQrOrder,
  PublicMenu,
  QrLineRequest,
  QrOrderStatus,
  Shop,
  ShopStat,
} from '../types'

export interface Session {
  userId: string
  email: string
}

export type OrderEvent = { kind: 'upsert'; order: Order } | { kind: 'synced'; localId: string; order: Order }

/** Everything the app needs from a backend. Two implementations: Supabase and on-device demo. */
export interface Api {
  mode: 'supabase' | 'demo'

  getSession(): Promise<Session | null>
  onAuthChange(cb: (s: Session | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>
  signOut(): Promise<void>

  myShops(): Promise<Shop[]>
  createShop(name: string, slug: string): Promise<Shop>
  updateShop(id: string, patch: Partial<Omit<Shop, 'id'>>): Promise<Shop>
  isAdmin(): Promise<boolean>

  listItems(shopId: string): Promise<Item[]>
  saveItem(item: Item): Promise<Item>
  deleteItem(id: string): Promise<void>

  /** Orders between two India-time days, inclusive. Omit both for all time. */
  listOrders(shopId: string, from?: string, to?: string): Promise<Order[]>
  /** Saves a new counter order. Works offline: it is queued and sent when the connection is back. */
  addOrder(order: Order): Promise<Order>
  updateOrder(order: Order, patch: Partial<Order>): Promise<Order>
  /** Orders saved on this device that have not reached the server yet. */
  unsyncedOrders(shopId: string): Order[]
  subscribeOrders(shopId: string, cb: (e: OrderEvent) => void): () => void

  getPublicMenu(slug: string): Promise<PublicMenu | null>
  placeQrOrder(slug: string, table: number, name: string, lines: QrLineRequest[]): Promise<PlacedQrOrder>
  getQrOrder(id: string, token: string): Promise<QrOrderStatus | null>

  sendFeedback(shopId: string, message: string, page: string): Promise<void>
  logEvent(shopId: string, name: string, props?: Record<string, unknown>): void
  adminStats(): Promise<ShopStat[]>
  adminFeedback(): Promise<FeedbackRow[]>
}
