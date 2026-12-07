import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../../lib/api'
import { fmtTime, money } from '../../lib/format'
import { describeLine, lineTotal } from '../../lib/pricing'
import type { QrOrderStatus } from '../../lib/types'

/** The customer's receipt after ordering. Refreshes itself so "paid" shows up without a reload. */
export function OrderStatus() {
  const { slug = '', id = '' } = useParams()
  const [sp] = useSearchParams()
  const token = sp.get('k') ?? ''
  const table = sp.get('t')
  const [o, setO] = useState<QrOrderStatus | null | undefined>(undefined)

  useEffect(() => {
    let alive = true
    const load = () => api.getQrOrder(id, token).then((x) => alive && setO(x)).catch(() => alive && setO((p) => p ?? null))
    void load()
    const t = setInterval(() => void load(), 8000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [id, token])
  useEffect(() => {
    if (o) document.documentElement.style.setProperty('--accent', o.shop.accent)
  }, [o])

  if (o === undefined) return <div className="center-page muted">Loading your order…</div>
  if (!o) return <div className="center-page"><div className="card empty">We couldn't find this order. Please ask at the counter.</div></div>
  const m = (n: number) => money(n, o.shop.currency)
  const paid = o.payment_status === 'paid'

  return (
    <div>
      <header className="cust-head">
        <div className="wrap" style={{ padding: 0 }}>
          <h1>{o.shop.name}</h1>
          <div style={{ opacity: 0.9 }}>Table {o.table_no}</div>
        </div>
      </header>
      <main className="wrap stack" style={{ paddingTop: 16, maxWidth: 560 }}>
        <section className="card stack" style={{ gap: 10, textAlign: 'center' }}>
          {o.status === 'void' ? (
            <>
              <h2 className="page-title">Order cancelled</h2>
              <p className="muted">Please ask at the counter.</p>
            </>
          ) : (
            <>
              <div className="eyebrow">Order number</div>
              <div className="page-title num" style={{ fontSize: '3rem' }}>#{o.day_no}</div>
              <p style={{ margin: 0 }}>
                {paid ? 'Paid. Thank you!' : <>Pay <b className="num">{m(o.total)}</b> at the counter.</>}
              </p>
              <p className="note">{o.seen ? 'The shop has your order.' : 'Sent to the shop.'} Placed at {fmtTime(o.created_at)}.</p>
            </>
          )}
        </section>
        <section className="card">
          {o.lines.map((l, i) => (
            <div className="cline" key={i}>
              <div className="nm">{l.qty}× {l.name}{describeLine(l) && <small>{describeLine(l)}</small>}</div>
              <span />
              <span className="amt num">{m(lineTotal(l))}</span>
            </div>
          ))}
          <div className="between" style={{ paddingTop: 10 }}><b>Total</b><b className="num">{m(o.total)}</b></div>
        </section>
        <Link className="btn block" to={`/s/${slug}/t/${table ?? o.table_no}`}>Order something else</Link>
      </main>
    </div>
  )
}
