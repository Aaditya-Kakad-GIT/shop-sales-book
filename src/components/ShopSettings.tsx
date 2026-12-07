import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { resetDemo } from '../lib/api/demo'
import { slugify } from '../lib/format'
import type { AppChannel, Shop } from '../lib/types'
import { appUrl } from '../lib/url'
import { useSession } from '../state/session'
import { useShop } from '../state/shop'
import { Sheet, useSheetDismiss } from './Sheet'

// Shop settings live next to the thing they affect, not on a tab of their own:
// - name, colour, web address and account: tap the shop name in the header (ShopSheet)
// - tables, table ordering and QR codes: top of the Menu tab (TableOrdering); carts switch tables off
// - Zomato/Swiggy commission and prices: Reports' channel table and the order pad (DeliveryAppsSheet)

function useSaveShop() {
  const { shop, setShop, toast, log } = useShop()
  const [busy, setBusy] = useState(false)
  const save = async (patch: Partial<Omit<Shop, 'id'>>, done?: string) => {
    setBusy(true)
    try {
      const saved = await api.updateShop(shop.id, patch)
      setShop(saved)
      if (done) toast(done)
      log('shop_settings_saved', { fields: Object.keys(patch) })
      return saved
    } catch (e) {
      toast((e as Error).message)
      throw e
    } finally {
      setBusy(false)
    }
  }
  return { save, busy }
}

const pctNum = (s: string) => {
  const n = Number(s || 0)
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
}

/* ---------------- header: shop details + account ---------------- */

export function ShopSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Shop details" onClose={onClose}>
      <ShopSheetBody />
    </Sheet>
  )
}

function ShopSheetBody() {
  const { shop, shops, switchShop, isAdmin } = useShop()
  const { session } = useSession()
  const nav = useNavigate()
  const dismiss = useSheetDismiss()
  const { save, busy } = useSaveShop()
  const [name, setName] = useState(shop.name)
  const [slug, setSlug] = useState(shop.slug)
  const [accent, setAccent] = useState(shop.accent)
  const [currency, setCurrency] = useState(shop.currency)
  const [err, setErr] = useState('')
  const changed = name !== shop.name || slugify(slug) !== shop.slug || accent !== shop.accent || currency !== shop.currency

  const submit = async () => {
    setErr('')
    const nm = name.trim()
    const sl = slugify(slug)
    if (!nm) return setErr('Enter the shop name.')
    if (sl.length < 2) return setErr('The web address needs at least 2 letters or numbers.')
    try {
      await save({ name: nm, slug: sl, accent, currency: currency.trim() || '₹' }, 'Shop details saved')
      dismiss()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const go = (to: string) => dismiss(() => nav(to))

  return (
    <>
      <div className="between">
        <h2>Shop details</h2>
        <button type="button" className="btn ghost small" onClick={() => dismiss()} data-skip-focus>Close</button>
      </div>
      <div className="field">
        <label htmlFor="sd-name">Shop name</label>
        <input id="sd-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="sd-slug">Web address for table menus</label>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <span className="muted" style={{ whiteSpace: 'nowrap' }}>/s/</span>
          <input id="sd-slug" className="input" maxLength={40} value={slug} onChange={(e) => setSlug(e.target.value)} />
        </div>
        {slugify(slug) !== shop.slug && <span className="note" style={{ color: 'var(--warn)' }}>Printed QR codes will stop working. Reprint them after saving.</span>}
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="sd-accent">Colour</label>
          <input id="sd-accent" type="color" value={accent} onChange={(e) => setAccent(e.target.value)} />
        </div>
        <div className="field" style={{ width: 110 }}>
          <label htmlFor="sd-cur">Currency sign</label>
          <input id="sd-cur" className="input" maxLength={4} value={currency} onChange={(e) => setCurrency(e.target.value)} />
        </div>
      </div>
      <p className="form-err" role="alert">{err}</p>
      <button type="button" className="btn primary block" disabled={!changed || busy} onClick={() => void submit()}>Save shop details</button>

      <div className="group">
        <h3 className="group-header" style={{ paddingInline: 0 }}>Account</h3>
        {api.mode === 'supabase' && <p className="note" style={{ marginBottom: 8 }}>Signed in as {session?.email}</p>}
        {shops.length > 1 && (
          <div className="field" style={{ marginBottom: 10 }}>
            <label htmlFor="sd-switch">Switch shop</label>
            <select id="sd-switch" className="select" value={shop.id} onChange={(e) => { dismiss(); switchShop(e.target.value) }}>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        <div className="row">
          {isAdmin && <button type="button" className="btn" onClick={() => go('/admin')}>All shops (admin)</button>}
          {api.mode === 'supabase' && <button type="button" className="btn" onClick={() => go('/setup')}>Add another shop</button>}
          {api.mode === 'supabase' ? (
            <button type="button" className="btn danger-text" onClick={() => void api.signOut().then(() => nav('/login'))}>Sign out</button>
          ) : (
            <button type="button" className="btn danger-text" onClick={() => { resetDemo(); location.reload() }}>Reset demo data</button>
          )}
        </div>
      </div>
    </>
  )
}

/* ---------------- Menu tab: table ordering ---------------- */

export function TableOrdering() {
  const { shop } = useShop()
  const { save, busy } = useSaveShop()
  const hasTables = shop.table_count > 0
  const lastKey = `ssb-last-tables-${shop.id}`
  const setTables = (n: number) => void save({ table_count: Math.max(1, Math.min(200, n)) }).catch(() => {})
  const preview = appUrl(`/s/${shop.slug}/t/1`)

  // Carts and counters have no tables: one switch hides everything about tables and QR codes.
  const toggleTables = (on: boolean) => {
    if (on) {
      const last = Number(localStorage.getItem(lastKey)) || 6
      void save({ table_count: last, qr_ordering: true }, 'Tables turned on').catch(() => {})
    } else {
      localStorage.setItem(lastKey, String(shop.table_count))
      void save({ table_count: 0, qr_ordering: false }, 'No tables: table ordering is hidden').catch(() => {})
    }
  }

  return (
    <section className="group">
      <h3 className="group-header">Tables</h3>
      <div className="list">
        <label className="list-row" style={{ cursor: 'pointer' }}>
          <span style={{ display: 'grid', gap: 2 }}>
            <span style={{ fontWeight: 600 }}>This shop has tables</span>
            <span className="note">{hasTables ? 'Turn off for a cart or a counter-only shop' : 'Off: no table numbers or table QR codes'}</span>
          </span>
          <input type="checkbox" className="switch" checked={hasTables} disabled={busy} onChange={(e) => toggleTables(e.target.checked)} />
        </label>
        {hasTables && (
          <>
            <div className="list-row">
              <span style={{ fontWeight: 600 }}>Number of tables</span>
              <div className="qty" aria-label="Number of tables">
                <button type="button" onClick={() => setTables(shop.table_count - 1)} disabled={busy || shop.table_count <= 1} aria-label="One table less">−</button>
                <b>{shop.table_count}</b>
                <button type="button" onClick={() => setTables(shop.table_count + 1)} disabled={busy || shop.table_count >= 200} aria-label="One table more">+</button>
              </div>
            </div>
            <label className="list-row" style={{ cursor: 'pointer' }}>
              <span style={{ display: 'grid', gap: 2 }}>
                <span style={{ fontWeight: 600 }}>Customers order from their table</span>
                <span className="note">They scan the QR code, order, and pay at the counter</span>
              </span>
              <input type="checkbox" className="switch" checked={shop.qr_ordering} disabled={busy}
                onChange={(e) => void save({ qr_ordering: e.target.checked }, e.target.checked ? 'Table ordering is on' : 'Table ordering is off').catch(() => {})} />
            </label>
            <div className="list-row">
              <span className="note">Each table gets its own QR code</span>
              <span className="row" style={{ flexWrap: 'nowrap' }}>
                <a className="btn small" href={preview} target="_blank" rel="noreferrer">Preview</a>
                <Link className="btn small" to="/app/qr">Print QR codes</Link>
              </span>
            </div>
          </>
        )}
      </div>
      {api.mode === 'demo' && hasTables && <p className="note" style={{ padding: '6px 16px 0' }}>Demo: open Preview, place an order, and come back to this tab to see it arrive.</p>}
    </section>
  )
}

/* ---------------- Reports + order pad: delivery apps ---------------- */

export function DeliveryAppsSheet({ onClose, focus }: { onClose: () => void; focus?: AppChannel }) {
  return (
    <Sheet title="Delivery apps" onClose={onClose}>
      <DeliveryAppsBody focus={focus} />
    </Sheet>
  )
}

function DeliveryAppsBody({ focus }: { focus?: AppChannel }) {
  const { shop } = useShop()
  const dismiss = useSheetDismiss()
  const { save, busy } = useSaveShop()
  const [f, setF] = useState({
    zf: String(shop.channels.zomato.fee || ''), zm: String(shop.channels.zomato.markup || ''),
    sf: String(shop.channels.swiggy.fee || ''), sm: String(shop.channels.swiggy.markup || ''),
  })
  const [err, setErr] = useState('')
  const both = [['zomato', 'Zomato', 'zf', 'zm'], ['swiggy', 'Swiggy', 'sf', 'sm']] as const
  const rows = focus === 'swiggy' ? [both[1], both[0]] : [both[0], both[1]]

  const submit = async () => {
    setErr('')
    const v = [f.zf, f.zm, f.sf, f.sm].map(pctNum)
    if (v.some((x) => x == null)) return setErr('Use numbers between 0 and 100.')
    try {
      await save({ channels: { zomato: { fee: v[0]!, markup: v[1]! }, swiggy: { fee: v[2]!, markup: v[3]! } } }, 'Delivery app settings saved')
      dismiss()
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  return (
    <>
      <div className="between">
        <h2>Delivery apps</h2>
        <button type="button" className="btn ghost small" onClick={() => dismiss()} data-skip-focus>Close</button>
      </div>
      <p className="note">Commission lets Reports show what you actually keep. If your prices on an app are higher than at the counter, put the difference in percent and app orders will use those prices.</p>
      {rows.map(([, label, fee, mk]) => (
        <div className="group" key={label} style={{ gap: 8 }}>
          <span className="eyebrow">{label}</span>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <div className="field grow">
              <label htmlFor={`da-${fee}`}>Commission %</label>
              <input id={`da-${fee}`} className="input num" inputMode="decimal" placeholder="e.g. 25" value={f[fee]} onChange={(e) => setF({ ...f, [fee]: e.target.value })} />
            </div>
            <div className="field grow">
              <label htmlFor={`da-${mk}`}>Prices higher by %</label>
              <input id={`da-${mk}`} className="input num" inputMode="decimal" placeholder="0" value={f[mk]} onChange={(e) => setF({ ...f, [mk]: e.target.value })} />
            </div>
          </div>
        </div>
      ))}
      <p className="form-err" role="alert">{err}</p>
      <button type="button" className="btn primary block" disabled={busy} onClick={() => void submit()}>Save</button>
    </>
  )
}
