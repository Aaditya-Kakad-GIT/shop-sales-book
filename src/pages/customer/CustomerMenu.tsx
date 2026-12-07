import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ItemPicker } from '../../components/ItemPicker'
import { Sheet } from '../../components/Sheet'
import { api } from '../../lib/api'
import { money, plural } from '../../lib/format'
import { describeLine, fromPrice, lineKey, lineTotal, needsChoice, orderTotal } from '../../lib/pricing'
import type { Item, Line, PublicMenu } from '../../lib/types'

/** What a customer sees after scanning the QR code on their table. No app, no account. */
export function CustomerMenu() {
  const { slug = '', table = '' } = useParams()
  const tableNo = Number(table)
  const nav = useNavigate()
  const cartKey = `ssb-qr-cart-${slug}-${tableNo}`
  const [menu, setMenu] = useState<PublicMenu | null | undefined>(undefined)
  const [lines, setLines] = useState<Line[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(cartKey) || '[]')
    } catch {
      return []
    }
  })
  const [picker, setPicker] = useState<Item | null>(null)
  const [checkout, setCheckout] = useState(false)
  const [name, setName] = useState(() => localStorage.getItem('ssb-customer-name') ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api.getPublicMenu(slug).then(setMenu).catch(() => setMenu(null))
  }, [slug])
  useEffect(() => {
    if (menu) {
      document.documentElement.style.setProperty('--accent', menu.shop.accent)
      document.title = `${menu.shop.name} · Menu`
    }
  }, [menu])
  useEffect(() => {
    sessionStorage.setItem(cartKey, JSON.stringify(lines))
  }, [lines, cartKey])

  const items = useMemo(() => (menu?.items ?? []).filter((i) => !i.is_addon), [menu])
  const addonsById = useMemo(() => new Map((menu?.items ?? []).filter((i) => i.is_addon).map((i) => [i.id, i])), [menu])
  const sections = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const i of items) map.set(i.section || 'Menu', [...(map.get(i.section || 'Menu') ?? []), i])
    return [...map.entries()]
  }, [items])

  if (menu === undefined) return <div className="center-page muted">Loading the menu…</div>
  if (menu === null || !menu.shop) return <div className="center-page"><div className="card empty">We couldn't find this menu. Please ask at the counter.</div></div>
  const cy = menu.shop.currency
  const m = (n: number) => money(n, cy)
  const validTable = Number.isInteger(tableNo) && tableNo >= 1 && tableNo <= menu.shop.table_count
  const canOrder = menu.shop.qr_ordering && validTable
  const total = orderTotal(lines)
  const count = lines.reduce((s, l) => s + l.qty, 0)

  const add = (line: Line) => {
    setLines((ls) => {
      const k = lineKey(line)
      const ex = ls.find((l) => lineKey(l) === k)
      return ex ? ls.map((l) => (l === ex ? { ...l, qty: Math.min(50, l.qty + line.qty) } : l)) : [...ls, line]
    })
  }
  const tap = (it: Item) => {
    if (!canOrder) return
    if (needsChoice(it)) return setPicker(it)
    add({ item_id: it.id, name: it.name, price: it.price, size: null, flavour: null, addons: [], qty: 1 })
  }
  const setQty = (i: number, d: number) =>
    setLines((ls) => ls.flatMap((l, j) => (j !== i ? [l] : l.qty + d <= 0 ? [] : [{ ...l, qty: Math.min(50, l.qty + d) }])))

  const place = async () => {
    setErr('')
    const nm = name.trim()
    if (!nm) return setErr('Please enter your name so we can call you.')
    setBusy(true)
    try {
      localStorage.setItem('ssb-customer-name', nm)
      const placed = await api.placeQrOrder(slug, tableNo, nm, lines.map((l) => ({
        item_id: l.item_id, size: l.size, flavour: l.flavour, addon_ids: l.addons.map((a) => a.id), qty: l.qty,
      })))
      setLines([])
      sessionStorage.removeItem(cartKey)
      nav(`/s/${slug}/order/${placed.id}?k=${placed.view_token}&t=${tableNo}`)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ paddingBottom: 120 }}>
      <main className="wrap stack" style={{ maxWidth: 680 }}>
        <header className="cust-hero">
          <h1>{menu.shop.name}</h1>
          <span className="where">{validTable ? `Table ${tableNo}` : 'Menu'}</span>
        </header>
        {!menu.shop.qr_ordering && <div className="banner">Ordering from the table is off right now. Please order at the counter.</div>}
        {menu.shop.qr_ordering && !validTable && <div className="banner">This code doesn't match a table. Please ask at the counter.</div>}
        {!items.length && <div className="card empty">The menu is being updated. Please order at the counter.</div>}
        {sections.map(([section, list]) => (
          <section key={section} className="group">
            <h2 className="group-header">{section}</h2>
            <div className="list">
            {list.map((it) => {
              const inCart = lines.filter((l) => l.item_id === it.id).reduce((s, l) => s + l.qty, 0)
              return (
                <div className="cust-item" key={it.id}>
                  <div style={{ display: 'grid', gap: 2 }}>
                    <div className="headline">{it.name}</div>
                    <div className="note num">
                      {it.sizes.length ? it.sizes.map((s) => `${s.name} ${m(s.price)}`).join(' · ') : m(fromPrice(it))}
                    </div>
                    {it.flavours.length > 0 && <div className="note">{it.flavours.join(' · ')}</div>}
                  </div>
                  {canOrder && (
                    <button type="button" className={`btn small ${inCart ? 'primary' : ''}`} style={{ minWidth: 76 }} onClick={() => tap(it)} aria-label={`Add ${it.name}`}>
                      {inCart ? `${inCart} added` : 'Add'}
                    </button>
                  )}
                </div>
              )
            })}
            </div>
          </section>
        ))}
      </main>

      {canOrder && count > 0 && (
        <div className="cust-bar">
          <div className="wrap" style={{ padding: 0, maxWidth: 680 }}>
            <button type="button" className="btn primary block" style={{ minHeight: 52, fontSize: '1.0625rem' }} onClick={() => setCheckout(true)}>
              View order · {plural(count, 'item')} · <span className="num">{m(total)}</span>
            </button>
          </div>
        </div>
      )}

      {picker && (
        <ItemPicker item={picker} currency={cy}
          addons={picker.addon_ids.map((id) => addonsById.get(id)).filter((a): a is Item => !!a)}
          onClose={() => setPicker(null)}
          onAdd={(l) => { add(l); setPicker(null) }} />
      )}

      {checkout && (
        <Sheet title="Your order" onClose={() => setCheckout(false)}>
          <div className="between">
            <h2>Your order · Table {tableNo}</h2>
            <button type="button" className="btn ghost small" onClick={() => setCheckout(false)} data-skip-focus>Add more</button>
          </div>
          <div className="cart-lines">
            {lines.map((l, i) => (
              <div className="cline" key={lineKey(l)}>
                <div className="nm">{l.name}{describeLine(l) && <small>{describeLine(l)}</small>}</div>
                <div className="qty">
                  <button type="button" onClick={() => setQty(i, -1)} aria-label={`One less ${l.name}`}>−</button>
                  <b>{l.qty}</b>
                  <button type="button" onClick={() => setQty(i, 1)} aria-label={`One more ${l.name}`}>+</button>
                </div>
                <span className="amt num">{m(lineTotal(l))}</span>
              </div>
            ))}
          </div>
          <div className="between"><b>Total</b><b className="num cart-total">{m(total)}</b></div>
          <div className="field">
            <label htmlFor="c-name">Your name</label>
            <input id="c-name" className="input" maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="So we can call you" />
          </div>
          <div className="banner quiet">
            <span>Pay at the counter, by cash or UPI, when your order is ready.</span>
          </div>
          <p className="form-err" role="alert">{err}</p>
          <button type="button" className="btn primary block" style={{ minHeight: 52 }} onClick={() => void place()} disabled={busy || !lines.length}>
            {busy ? 'Placing order…' : `Place order · ${m(total)}`}
          </button>
        </Sheet>
      )}
    </div>
  )
}
