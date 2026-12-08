import { ChevronLeft, ChevronRight, ChevronUp, Pencil, RotateCcw, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ItemPicker } from '../../components/ItemPicker'
import { DeliveryAppsSheet } from '../../components/ShopSettings'
import { api } from '../../lib/api'
import { addDays, fmtDay, fmtTime, istDay, money, newId, plural } from '../../lib/format'
import { channelFee, channelMarkup, describeLine, fromPrice, lineKey, lineTotal, needsChoice, orderTotal, priceForChannel } from '../../lib/pricing'
import { channelName, isAppChannel, type Channel, type Item, type Line, type Order, type PaymentMethod } from '../../lib/types'
import { LOOKBACK, useShop } from '../../state/shop'

interface Cart {
  lines: Line[]
  channel: Channel
  ref: string
  pay: PaymentMethod
  editId: string | null
  /** editing a saved order keeps the prices it was charged at */
  locked: boolean
}
const emptyCart = (): Cart => ({ lines: [], channel: 'counter', ref: '', pay: 'cash', editId: null, locked: false })
const PAD_CHANNELS: Channel[] = ['counter', 'zomato', 'swiggy', 'phone']

export function RecordPage() {
  const { shop, items, orders, ordersReady, addOrder, updateOrder, toast, log } = useShop()
  const cartKey = `ssb-cart-${shop.id}`
  const [cart, setCart] = useState<Cart>(() => {
    try {
      return { ...emptyCart(), ...JSON.parse(localStorage.getItem(cartKey) || '{}') }
    } catch {
      return emptyCart()
    }
  })
  const [picker, setPicker] = useState<Item | null>(null)
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState(istDay())
  const [olderDay, setOlderDay] = useState<Order[] | null>(null)
  const [confirmVoid, setConfirmVoid] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [appsOpen, setAppsOpen] = useState(false)
  const today = istDay()
  const m = (n: number) => money(n, shop.currency)

  useEffect(() => {
    try {
      localStorage.setItem(cartKey, JSON.stringify(cart))
    } catch {
      /* ignore */
    }
  }, [cart, cartKey])

  // Older days than the loaded window are fetched on demand.
  const loadedFrom = addDays(today, -LOOKBACK * 2)
  useEffect(() => {
    setOlderDay(null)
    if (day >= loadedFrom) return
    let alive = true
    void api.listOrders(shop.id, day, day).then((x) => alive && setOlderDay(x)).catch(() => toast("Couldn't load that day."))
    return () => { alive = false }
  }, [day, loadedFrom, shop.id, toast])

  const menu = useMemo(() => items.filter((i) => i.visible && !i.is_addon).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)), [items])
  const addonsById = useMemo(() => new Map(items.filter((i) => i.is_addon).map((a) => [a.id, a])), [items])

  // Most-ordered items in the last 30 days go first, so the common orders are one tap away.
  const sold = useMemo(() => {
    const since = addDays(today, -(LOOKBACK - 1))
    const recent = orders.filter((o) => o.day >= since && o.status === 'placed')
    const qty = new Map<string, number>()
    for (const o of recent) for (const l of o.lines) qty.set(l.item_id, (qty.get(l.item_id) ?? 0) + l.qty)
    return { qty, orders: recent.length }
  }, [orders, today])
  const topSellers = useMemo(() => {
    if (sold.orders < 10) return []
    return menu.filter((i) => sold.qty.has(i.id)).sort((a, b) => sold.qty.get(b.id)! - sold.qty.get(a.id)!).slice(0, 8)
  }, [sold, menu])

  // Sections that sell the most come first.
  const sections = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = q ? menu.filter((i) => i.name.toLowerCase().includes(q)) : menu
    const map = new Map<string, Item[]>()
    for (const i of list) map.set(i.section || 'Menu', [...(map.get(i.section || 'Menu') ?? []), i])
    const weight = (xs: Item[]) => xs.reduce((s, i) => s + (sold.qty.get(i.id) ?? 0), 0)
    return [...map.entries()].sort((a, b) => weight(b[1]) - weight(a[1]))
  }, [menu, search, sold])

  const inCart = useMemo(() => {
    const c = new Map<string, number>()
    for (const l of cart.lines) c.set(l.item_id, (c.get(l.item_id) ?? 0) + l.qty)
    return c
  }, [cart.lines])

  const priced = cart.locked ? cart.lines : priceForChannel(cart.lines, shop, cart.channel)
  const total = orderTotal(priced)
  const count = cart.lines.reduce((s, l) => s + l.qty, 0)

  const addLine = (line: Line) => {
    setCart((c) => {
      const k = lineKey(line)
      const ex = c.lines.find((l) => lineKey(l) === k)
      const lines = ex ? c.lines.map((l) => (l === ex ? { ...l, qty: Math.min(99, l.qty + line.qty) } : l)) : [...c.lines, line]
      return { ...c, lines }
    })
  }
  const tap = (it: Item) => {
    if (needsChoice(it)) return setPicker(it)
    addLine({ item_id: it.id, name: it.name, price: it.price, size: null, flavour: null, addons: [], qty: 1 })
  }
  const setQty = (i: number, d: number) =>
    setCart((c) => ({ ...c, lines: c.lines.flatMap((l, j) => (j !== i ? [l] : l.qty + d <= 0 ? [] : [{ ...l, qty: Math.min(99, l.qty + d) }])) }))

  const dayOrders = (day >= loadedFrom ? orders.filter((o) => o.day === day || (o.unsynced && day === today && !o.day)) : olderDay ?? [])
    .slice()
    .reverse()
  const pending = orders.filter((o) => o.status === 'placed' && o.payment_status === 'pending')
  const lastCounter = [...orders].reverse().find((o) => o.day === today && o.channel !== 'qr' && o.status === 'placed')

  const save = async () => {
    if (!cart.lines.length || saving) return
    setSaving(true)
    try {
      const pay: PaymentMethod = isAppChannel(cart.channel) ? 'upi' : cart.pay
      const ref = isAppChannel(cart.channel) ? cart.ref.trim() || null : null
      if (cart.editId) {
        const orig = orders.find((o) => o.id === cart.editId) ?? olderDay?.find((o) => o.id === cart.editId)
        if (!orig) throw new Error('That order is no longer here.')
        const saved = await updateOrder(orig, {
          lines: priced, total, channel: cart.channel, ref, fee_pct: cart.locked ? orig.fee_pct : channelFee(shop, cart.channel),
          payment_method: orig.channel === 'qr' ? orig.payment_method : pay,
        })
        if (!saved) return
        if (olderDay) setOlderDay(olderDay.map((o) => (o.id === saved.id ? saved : o)))
        toast(`Order #${saved.day_no ?? ''} updated`)
        log('order_edited')
      } else {
        const now = new Date().toISOString()
        await addOrder({
          id: newId(), shop_id: shop.id, day: istDay(), day_no: null, created_at: now, channel: cart.channel,
          table_no: null, customer_name: null, ref, payment_method: pay, payment_status: 'paid', status: 'placed',
          seen: true, total, fee_pct: channelFee(shop, cart.channel), lines: priced,
        })
        toast(`Saved · ${m(total)}`)
        log('order_saved', { channel: cart.channel, lines: priced.length })
      }
      setCart((c) => ({ ...emptyCart(), channel: c.editId ? 'counter' : c.channel, pay: c.pay }))
      setOpen(false)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const edit = (o: Order) => {
    setCart({ lines: o.lines, channel: o.channel, ref: o.ref ?? '', pay: o.payment_method, editId: o.id, locked: true })
    setOpen(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const repeat = (o: Order) => {
    setCart((c) => ({ ...c, lines: o.lines.map((l) => ({ ...l })), channel: o.channel, editId: null, locked: true }))
    setOpen(true)
  }
  const toggleVoid = async (o: Order) => {
    if (o.status === 'placed' && confirmVoid !== o.id) {
      setConfirmVoid(o.id)
      return
    }
    setConfirmVoid(null)
    const saved = await updateOrder(o, { status: o.status === 'void' ? 'placed' : 'void', seen: true })
    if (saved) {
      if (olderDay) setOlderDay(olderDay.map((x) => (x.id === saved.id ? saved : x)))
      toast(saved.status === 'void' ? `Order #${saved.day_no} voided` : `Order #${saved.day_no} restored`)
      log(saved.status === 'void' ? 'order_voided' : 'order_restored')
    }
  }
  const markPaid = async (o: Order, method: PaymentMethod) => {
    const saved = await updateOrder(o, { payment_status: 'paid', payment_method: method, seen: true })
    if (saved) {
      toast(`Order #${saved.day_no} paid`)
      log('order_marked_paid', { method })
    }
  }

  const editing = cart.editId ? orders.find((o) => o.id === cart.editId) ?? olderDay?.find((o) => o.id === cart.editId) : null
  const markup = cart.locked ? 0 : channelMarkup(shop, cart.channel)

  if (!menu.length && ordersReady) {
    return (
      <div className="card empty">
        <h2 className="section-title">No menu yet</h2>
        <p>Add your items in the Menu tab, then come back to take orders.</p>
      </div>
    )
  }

  const MOST = 'Most ordered'
  const chipNames = [...(topSellers.length ? [MOST] : []), ...sections.map(([n]) => n)]
  const q = search.trim()
  const activeCat = cat && chipNames.includes(cat) ? cat : chipNames[0]
  const shown = q ? sections.flatMap(([, l]) => l) : activeCat === MOST ? topSellers : sections.find(([n]) => n === activeCat)?.[1] ?? []
  const live = dayOrders.filter((o) => o.status === 'placed')

  return (
    <div className="rec-layout">
      <div className="stack" style={{ gap: 24 }}>
        {pending.length > 0 && (
          <section className="group">
            <h2 className="group-header"><span>Waiting for payment</span><span className="pill warn">{pending.length}</span></h2>
            <div className="list">
              {pending.map((o) => (
                <div key={o.id} className="list-row">
                  <div style={{ display: 'grid', gap: 2 }}>
                    <span style={{ fontWeight: 600 }}>{o.table_no ? `Table ${o.table_no}` : channelName(o.channel)}{o.customer_name ? ` · ${o.customer_name}` : ''}</span>
                    <span className="note num">#{o.day_no} · {fmtTime(o.created_at)}{o.day !== today ? ` · ${fmtDay(o.day)}` : ''}</span>
                  </div>
                  <span className="row" style={{ flexWrap: 'nowrap' }}>
                    <b className="num">{m(o.total)}</b>
                    <button type="button" className="btn small" onClick={() => void markPaid(o, 'cash')}>Cash</button>
                    <button type="button" className="btn small" onClick={() => void markPaid(o, 'upi')}>UPI</button>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="stack" style={{ gap: 12 }}>
          <label className="search">
            <Search aria-hidden="true" />
            <input type="search" placeholder="Find an item…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find an item" />
          </label>
          {chipNames.length > 1 && (
            <div className="chips scroll" role="group" aria-label="Menu section">
              {chipNames.map((c) => (
                <button key={c} type="button" className="chip" aria-pressed={!q && activeCat === c} onClick={() => { setCat(c); setSearch('') }}>{c}</button>
              ))}
            </div>
          )}
        </div>

        <section aria-label={q ? 'Search results' : activeCat}>
          <h2 className="eyebrow group-title">{q ? `Results for “${q}”` : activeCat}</h2>
          {shown.length === 0 ? (
            <p className="empty dashed">Nothing on the menu matches “{q}”.</p>
          ) : (
            <div className="tiles">{shown.map((it) => <Tile key={it.id} it={it} n={inCart.get(it.id)} cy={shop.currency} onTap={tap} />)}</div>
          )}
        </section>

        <section className="card ledger" aria-label="Day's orders">
          <div className="ledger-head">
            <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
              <button type="button" className="icon-btn plain" onClick={() => setDay(addDays(day, -1))} aria-label="Previous day"><ChevronLeft /></button>
              <h2>{day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : fmtDay(day)}</h2>
              <button type="button" className="icon-btn plain" onClick={() => setDay(addDays(day, 1))} disabled={day >= today} aria-label="Next day"><ChevronRight /></button>
            </div>
            <p className="tot note num">
              {plural(live.length, 'order')} · <b>{m(live.reduce((s, o) => s + o.total, 0))}</b>
            </p>
          </div>
          {!ordersReady && <p className="empty">Loading orders…</p>}
          {ordersReady && !dayOrders.length && <p className="empty">No orders yet {day === today ? 'today' : 'on this day'}. The first one will appear here.</p>}
          {dayOrders.length > 0 && (
            <div className="ledger-list">
              {dayOrders.map((o) => (
                <div key={o.id} className={`orow ${o.status === 'void' ? 'void' : ''}`}>
                  <span className="no">#{o.day_no ?? '…'}</span>
                  <p className="what">{o.customer_name ? `${o.customer_name}: ` : ''}{o.lines.map((l) => `${l.qty}× ${l.name}${describeLine(l) ? ` (${describeLine(l)})` : ''}`).join(', ')}</p>
                  <b className="num amt">{m(o.total)}</b>
                  <div className="meta num">
                    <span>{fmtTime(o.created_at)}</span>
                    <span className="pill">{channelName(o.channel)}{o.table_no ? ` ${o.table_no}` : ''}{o.ref ? ` · ${o.ref}` : ''}</span>
                    {o.payment_status === 'pending' && o.status === 'placed' && <span className="pill warn">Unpaid</span>}
                    {o.payment_status === 'paid' && <span>{isAppChannel(o.channel) ? 'Paid in app' : o.payment_method === 'upi' ? 'UPI' : 'Cash'}</span>}
                    {o.status === 'void' && <span className="pill bad">Voided</span>}
                    {o.unsynced && <span className="pill warn">Not sent yet</span>}
                  </div>
                  <div className="acts">
                    {o.status === 'placed' && <button type="button" onClick={() => edit(o)}>Edit</button>}
                    {o.status === 'placed' && day === today && o.channel !== 'qr' && <button type="button" onClick={() => repeat(o)}>Repeat</button>}
                    <button type="button" className={confirmVoid === o.id ? 'confirm' : o.status === 'void' ? '' : 'danger-text'} onClick={() => void toggleVoid(o)} onBlur={() => setConfirmVoid(null)}>
                      {o.status === 'void' ? 'Restore' : confirmVoid === o.id ? 'Tap again to void' : 'Void'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <aside className={`cart ${open ? 'open' : ''}`} aria-label="Current order">
        <div className={`ticket ${editing ? 'editing' : ''}`}>
          <div className="cart-head">
            <button type="button" className="toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
              <b>{editing ? <><Pencil size={16} /> Editing #{editing.day_no ?? ''}</> : 'New order'}<ChevronUp className="chev" /></b>
              <span>{count ? plural(count, 'item') : 'Tap items to add them'}</span>
            </button>
            <b className="num cart-total">{m(total)}</b>
          </div>

          <div className="cart-body">
            {!(editing?.channel === 'qr') && (
              <div className="tsec">
                <p className="eyebrow">Order from</p>
                <div className="picks" role="group" aria-label="Where is this order from?">
                  {PAD_CHANNELS.map((c) => (
                    <button key={c} type="button" className="pick" aria-pressed={cart.channel === c} onClick={() => setCart({ ...cart, channel: c })}>{channelName(c)}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="stack" style={{ gap: 8 }}>
              <p className="eyebrow" style={{ color: 'var(--ticket-muted)' }}>{isAppChannel(cart.channel) ? `${channelName(cart.channel)} order` : 'Paid by'}</p>
              {isAppChannel(cart.channel) ? (
                <>
                  <input id="ref" className="input" inputMode="numeric" maxLength={30} placeholder={`${channelName(cart.channel)} order no. (optional)`} aria-label={`${channelName(cart.channel)} order number`} value={cart.ref} onChange={(e) => setCart({ ...cart, ref: e.target.value })} />
                  <p className="note" style={{ color: 'var(--ticket-muted)' }}>{channelName(cart.channel)} collects the money and pays you later.{markup > 0 ? ` Prices here are ${markup}% higher.` : ''}</p>
                  {!cart.locked && !channelFee(shop, cart.channel) && !markup && (
                    <div className="between note" style={{ color: 'var(--ticket-muted)' }}>
                      <span>Commission isn't set, so reports can't show what you keep.</span>
                      <button type="button" className="pick" onClick={() => setAppsOpen(true)}>Set up</button>
                    </div>
                  )}
                </>
              ) : editing?.channel === 'qr' ? (
                <p className="note" style={{ color: 'var(--ticket-muted)' }}>Table order, paid at the counter.</p>
              ) : (
                <div className="picks" role="group" aria-label="Payment">
                  {(['cash', 'upi'] as const).map((p) => (
                    <button key={p} type="button" className="pick" aria-pressed={cart.pay === p} onClick={() => setCart({ ...cart, pay: p })}>{p === 'cash' ? 'Cash' : 'UPI'}</button>
                  ))}
                </div>
              )}
            </div>

            <div className="tsec">
              {!cart.lines.length ? (
                <div className="cart-empty">
                  <p>Tap items to start an order.</p>
                  {lastCounter && (
                    <button type="button" className="pick num" style={{ minHeight: 40, padding: '0 16px', display: 'inline-flex', alignItems: 'center', gap: 8 }} onClick={() => repeat(lastCounter)}>
                      <RotateCcw size={16} /> Repeat last order (#{lastCounter.day_no ?? '…'} · {m(lastCounter.total)})
                    </button>
                  )}
                </div>
              ) : (
                <div className="cart-lines">
                  {priced.map((l, i) => (
                    <div className="cline" key={lineKey(l) + i}>
                      <div className="top">
                        <span className="nm">{l.name}</span>
                        <span className="leader" />
                        <span className="amt num">{m(lineTotal(l))}</span>
                      </div>
                      <div className="sub">
                        <span className="num">{describeLine(l) || `${m(lineTotal(l) / l.qty)} each`}</span>
                        <div className="qty">
                          <button type="button" onClick={() => setQty(i, -1)} aria-label={`One less ${l.name}`}>−</button>
                          <b>{l.qty}</b>
                          <button type="button" onClick={() => setQty(i, 1)} aria-label={`One more ${l.name}`}>+</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="cart-foot">
            {(cart.lines.length > 0 || editing) && (
              <button type="button" className="btn" onClick={() => setCart({ ...emptyCart(), channel: cart.editId ? 'counter' : cart.channel, pay: cart.pay })}>
                {editing ? 'Cancel edit' : 'Clear'}
              </button>
            )}
            <button type="button" className="btn primary num" disabled={!cart.lines.length || saving} onClick={() => void save()}>
              {editing ? `Update order · ${m(total)}` : total ? `Save order · ${m(total)}` : 'Save order'}
            </button>
          </div>
        </div>
        <div className="ticket-edge" aria-hidden="true" />
      </aside>

      {appsOpen && isAppChannel(cart.channel) && <DeliveryAppsSheet focus={cart.channel} onClose={() => setAppsOpen(false)} />}
      {picker && (
        <ItemPicker item={picker} currency={shop.currency}
          addons={picker.addon_ids.map((id) => addonsById.get(id)).filter((a): a is Item => !!a && a.visible)}
          onClose={() => setPicker(null)}
          onAdd={(l) => { addLine(l); setPicker(null) }} />
      )}
    </div>
  )
}

function Tile({ it, n, cy, onTap }: { it: Item; n?: number; cy: string; onTap: (it: Item) => void }) {
  const tag = it.sizes.length ? `${it.sizes.length} sizes` : it.flavours.length ? `${it.flavours.length} flavours` : it.addon_ids.length ? '+ extras' : ''
  return (
    <button type="button" className={`tile ${n ? 'has' : ''}`} onClick={() => onTap(it)}>
      <span className="tile-name">{it.name}</span>
      <span className="tile-foot">
        <span className="tile-price num">{it.sizes.length ? <small>from </small> : null}{money(fromPrice(it), cy)}</span>
        {tag && <span className="tile-tag">{tag}</span>}
      </span>
      {n ? <span className="tile-badge" aria-label={`${n} in order`}>{n}</span> : null}
    </button>
  )
}
