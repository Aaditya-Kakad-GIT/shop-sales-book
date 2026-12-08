import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ItemPicker } from '../../components/ItemPicker'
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
  const [name, setName] = useState(() => localStorage.getItem('ssb-customer-name') ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api.getPublicMenu(slug).then(setMenu).catch(() => setMenu(null))
  }, [slug])
  useEffect(() => {
    if (menu) {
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
    <div className="guest-page">
      {api.mode === 'demo' && (
        <div className="guest-top">
          <Link to="/app/menu" className="back-link"><ArrowLeft /> Back to the sales book</Link>
          <span className="eyebrow">Guest view preview</span>
        </div>
      )}
      <div className="guest-card">
        <header className="cust-hero">
          <p className="eyebrow">Welcome to</p>
          <h1>{menu.shop.name}</h1>
          {validTable && <span className="where">You are at table <b className="num">{tableNo}</b></span>}
        </header>

        <div className="guest-body">
          {!menu.shop.qr_ordering && <div className="banner">Ordering from the table is off right now. Please order at the counter.</div>}
          {menu.shop.qr_ordering && !validTable && <div className="banner">This code doesn't match a table. Please ask at the counter.</div>}
          {!items.length && <div className="card empty">The menu is being updated. Please order at the counter.</div>}
          {sections.map(([section, list]) => (
            <section key={section}>
              <h2>{section}</h2>
              <ul className="guest-list">
                {list.map((it) => {
                  const inCart = lines.filter((l) => l.item_id === it.id).reduce((s, l) => s + l.qty, 0)
                  const tag = it.sizes.length ? `${it.sizes.length} sizes` : it.flavours.length ? `${it.flavours.length} flavours` : it.addon_ids.length ? '+ extras' : ''
                  return (
                    <li className="cust-item" key={it.id}>
                      <div style={{ minWidth: 0 }}>
                        <p className="nm">{it.name}</p>
                        <p className="note num">{it.sizes.length ? 'from ' : ''}{m(fromPrice(it))}{tag ? ` · ${tag}` : ''}</p>
                      </div>
                      {canOrder && (
                        <button type="button" className={`add-btn ${inCart ? 'on' : ''}`} onClick={() => tap(it)} aria-label={`Add ${it.name}`}>
                          {inCart ? `${inCart} added` : 'Add'}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>

        {canOrder && count > 0 && (
          <div className="ticket cust-bar">
            <div className="cart-lines">
              {lines.map((l, i) => (
                <div className="cline-row" key={lineKey(l)}>
                  <div className="grow">
                    <p style={{ fontWeight: 500 }}>{l.name}</p>
                    {describeLine(l) && <p className="note" style={{ color: 'var(--ticket-muted)' }}>{describeLine(l)}</p>}
                  </div>
                  <div className="qty">
                    <button type="button" onClick={() => setQty(i, -1)} aria-label={`One less ${l.name}`}>−</button>
                    <b>{l.qty}</b>
                    <button type="button" onClick={() => setQty(i, 1)} aria-label={`One more ${l.name}`}>+</button>
                  </div>
                  <span className="amt num">{m(lineTotal(l))}</span>
                </div>
              ))}
            </div>
            <div className="field" style={{ marginBottom: 10 }}>
              <label htmlFor="c-name" className="eyebrow" style={{ color: 'var(--ticket-muted)' }}>Your name</label>
              <input id="c-name" className="input" style={{ background: 'transparent', borderColor: 'var(--ticket-rule)' }} maxLength={40} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="So we can call you" />
            </div>
            <p className="form-err" role="alert">{err}</p>
            <button type="button" className="btn primary block num" style={{ minHeight: 52 }} onClick={() => void place()} disabled={busy || !lines.length}>
              {busy ? 'Sending…' : `Send ${plural(count, 'item')} to the counter · ${m(total)}`}
            </button>
            <p className="note" style={{ marginTop: 10, textAlign: 'center', color: 'var(--ticket-muted)' }}>Pay at the counter, by cash or UPI.</p>
          </div>
        )}
      </div>

      {picker && (
        <ItemPicker item={picker} currency={cy}
          addons={picker.addon_ids.map((id) => addonsById.get(id)).filter((a): a is Item => !!a)}
          onClose={() => setPicker(null)}
          onAdd={(l) => { add(l); setPicker(null) }} />
      )}
    </div>
  )
}
