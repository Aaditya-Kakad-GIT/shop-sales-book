import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { resetDemo } from '../../lib/api/demo'
import { slugify } from '../../lib/format'
import type { AppChannel, Shop } from '../../lib/types'
import { useSession } from '../../state/session'
import { useShop } from '../../state/shop'

export function ShopPage() {
  const { shop, shops, switchShop, setShop, toast, isAdmin } = useShop()
  const { session } = useSession()
  const nav = useNavigate()
  const [f, setF] = useState(() => ({
    name: shop.name, slug: shop.slug, accent: shop.accent, currency: shop.currency,
    table_count: String(shop.table_count), qr_ordering: shop.qr_ordering,
    zf: String(shop.channels.zomato.fee || ''), zm: String(shop.channels.zomato.markup || ''),
    sf: String(shop.channels.swiggy.fee || ''), sm: String(shop.channels.swiggy.markup || ''),
  }))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v })
  const customerUrl = `${location.origin}/s/${shop.slug}/t/1`

  const pctNum = (s: string) => {
    const n = Number(s || 0)
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null
  }

  const save = async () => {
    setErr('')
    const name = f.name.trim()
    const slug = slugify(f.slug)
    const tables = Number(f.table_count)
    const fees = [f.zf, f.zm, f.sf, f.sm].map(pctNum)
    if (!name) return setErr('Enter the shop name.')
    if (slug.length < 2) return setErr('The web address needs at least 2 letters or numbers.')
    if (!Number.isInteger(tables) || tables < 0 || tables > 200) return setErr('Tables must be a number from 0 to 200.')
    if (fees.some((x) => x == null)) return setErr('Commission and price differences must be between 0 and 100.')
    const ch = (fee: number, markup: number) => ({ fee, markup })
    const patch: Partial<Shop> = {
      name, slug, accent: f.accent, currency: f.currency.trim() || '₹', table_count: tables, qr_ordering: f.qr_ordering,
      channels: { zomato: ch(fees[0]!, fees[1]!), swiggy: ch(fees[2]!, fees[3]!) } as Record<AppChannel, { fee: number; markup: number }>,
    }
    setBusy(true)
    try {
      const saved = await api.updateShop(shop.id, patch)
      setShop(saved)
      setF({ ...f, slug: saved.slug })
      toast('Shop details saved')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <h2 className="page-title">Shop</h2>

      <section className="group">
        <h3 className="group-header">Shop details</h3>
        <div className="card stack" style={{ gap: 14 }}>
        <div className="field">
          <label htmlFor="s-name">Shop name</label>
          <input id="s-name" className="input" maxLength={60} value={f.name} onChange={(e) => set('name', e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="s-slug">Web address for table menus</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <span className="muted" style={{ whiteSpace: 'nowrap' }}>/s/</span>
            <input id="s-slug" className="input" maxLength={40} value={f.slug} onChange={(e) => set('slug', e.target.value)} />
          </div>
          <span className="note">Changing it makes printed QR codes stop working. Reprint them after a change.</span>
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="s-accent">Colour</label>
            <input id="s-accent" type="color" value={f.accent} onChange={(e) => set('accent', e.target.value)} style={{ width: 64, height: 42, border: 0, background: 'none' }} />
          </div>
          <div className="field" style={{ width: 110 }}>
            <label htmlFor="s-cur">Currency sign</label>
            <input id="s-cur" className="input" maxLength={4} value={f.currency} onChange={(e) => set('currency', e.target.value)} />
          </div>
        </div>
        </div>
      </section>

      <section className="group">
        <h3 className="group-header">Table ordering</h3>
        <div className="card stack" style={{ gap: 14 }}>
        <label className="check"><input type="checkbox" checked={f.qr_ordering} onChange={(e) => set('qr_ordering', e.target.checked)} /> Customers can order by scanning the QR code on their table</label>
        <div className="field" style={{ width: 160 }}>
          <label htmlFor="s-tables">Number of tables</label>
          <input id="s-tables" className="input num" inputMode="numeric" value={f.table_count} onChange={(e) => set('table_count', e.target.value)} />
        </div>
        <div className="row">
          <Link className="btn" to="/app/qr">Print table QR codes</Link>
          <a className="btn ghost" href={customerUrl} target="_blank" rel="noreferrer">See table 1's menu</a>
        </div>
        {api.mode === 'demo' && <p className="note">Demo mode: open the table menu in another tab of this browser and place an order to see the alert here.</p>}
        </div>
      </section>

      <section className="group">
        <h3 className="group-header">Delivery apps</h3>
        <div className="card stack" style={{ gap: 14 }}>
        <p className="note">Reports use these to show what the shop actually keeps. If your prices on an app are higher than at the counter, put the difference in percent.</p>
        {([['Zomato', 'zf', 'zm'], ['Swiggy', 'sf', 'sm']] as const).map(([label, fee, mk]) => (
          <div className="stack" style={{ gap: 6 }} key={label}>
            <b>{label}</b>
            <div className="row">
            <div className="field" style={{ width: 140 }}>
              <label htmlFor={`s-${fee}`}>Commission %</label>
              <input id={`s-${fee}`} className="input num" inputMode="decimal" placeholder="e.g. 25" value={f[fee]} onChange={(e) => set(fee, e.target.value)} />
            </div>
            <div className="field" style={{ width: 150 }}>
              <label htmlFor={`s-${mk}`}>Prices higher by %</label>
              <input id={`s-${mk}`} className="input num" inputMode="decimal" placeholder="0" value={f[mk]} onChange={(e) => set(mk, e.target.value)} />
            </div>
            </div>
          </div>
        ))}
        </div>
      </section>

      <p className="form-err" role="alert">{err}</p>
      <div><button type="button" className="btn primary" onClick={() => void save()} disabled={busy}>Save shop details</button></div>

      <section className="group">
        <h3 className="group-header">Account</h3>
        <div className="card stack" style={{ gap: 14 }}>
        {api.mode === 'supabase' && <p className="note">Signed in as {session?.email}</p>}
        {shops.length > 1 && (
          <div className="field" style={{ maxWidth: 320 }}>
            <label htmlFor="s-switch">Switch shop</label>
            <select id="s-switch" className="select" value={shop.id} onChange={(e) => switchShop(e.target.value)}>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        <div className="row">
          {isAdmin && <Link className="btn" to="/admin">Admin: all shops</Link>}
          {api.mode === 'supabase' && <Link className="btn" to="/setup">Add another shop</Link>}
          {api.mode === 'supabase' ? (
            <button type="button" className="btn" onClick={() => void api.signOut().then(() => nav('/login'))}>Sign out</button>
          ) : (
            <button type="button" className="btn" onClick={() => { resetDemo(); location.reload() }}>Reset demo data</button>
          )}
        </div>
        </div>
      </section>
    </div>
  )
}
