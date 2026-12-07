import type { Order } from '../types'

// Orders taken at the counter go here first and are sent to the server when it can be reached.
// Each order has an id made on this device, so sending it twice never creates a duplicate.

const KEY = 'ssb-outbox-v1'

function read(): Order[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function write(list: Order[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    /* storage full or blocked: the order stays in memory for this session */
  }
}

let memory: Order[] | null = null
const all = () => (memory ??= read())

export const outbox = {
  list: (shopId?: string) => all().filter((o) => !shopId || o.shop_id === shopId),
  put(o: Order) {
    const list = all().filter((x) => x.id !== o.id)
    list.push({ ...o, unsynced: true })
    memory = list
    write(list)
  },
  remove(id: string) {
    memory = all().filter((x) => x.id !== id)
    write(memory)
  },
  get: (id: string) => all().find((o) => o.id === id),
}
