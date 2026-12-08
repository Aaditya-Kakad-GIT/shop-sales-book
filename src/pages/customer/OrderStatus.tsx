import { Check } from 'lucide-react'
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

  if (o === undefined) return <div className="center-page muted">Loading your order…</div>
  if (!o) return <div className="center-page"><div className="card empty">We couldn't find this order. Please ask at the counter.</div></div>
  const m = (n: number) => money(n, o.shop.currency)
  const paid = o.payment_status === 'paid'

  return (
    <div className="guest-page">
      <div className="guest-card">
        <header className="cust-hero">
          <p className="eyebrow">Your order at</p>
          <h1>{o.shop.name}</h1>
          <span className="where">Table <b className="num">{o.table_no}</b></span>
        </header>
        <div className="guest-body">
          <section className="stack" style={{ gap: 10, justifyItems: 'center', textAlign: 'center', paddingTop: 12 }}>
            {o.status === 'void' ? (
              <>
                <h2 className="page-title">Order cancelled</h2>
                <p className="muted">Please ask at the counter.</p>
              </>
            ) : (
              <>
                <span className="done-badge" aria-hidden="true"><Check /></span>
                <p className="eyebrow">Order number</p>
                <div className="receipt-no">#{o.day_no}</div>
                <h2 style={{ fontSize: '1.5rem' }}>
                  {paid ? 'Paid. Thank you!' : <>Please pay <span className="num">{m(o.total)}</span> at the counter</>}
                </h2>
                <p className="note">{o.seen ? 'The kitchen has your order.' : 'Sent to the counter.'} Placed at {fmtTime(o.created_at)}. We will bring it to table {o.table_no}.</p>
              </>
            )}
          </section>
          <section className="ticket" style={{ borderRadius: 18, padding: 20 }}>
            <div className="cart-lines">
              {o.lines.map((l, i) => (
                <div className="cline" key={i}>
                  <div className="top">
                    <span className="nm">{l.qty}× {l.name}</span>
                    <span className="leader" />
                    <span className="amt num">{m(lineTotal(l))}</span>
                  </div>
                  {describeLine(l) && <div className="sub">{describeLine(l)}</div>}
                </div>
              ))}
            </div>
            <div className="tsec" style={{ marginTop: 14 }}>
              <div className="between"><b>Total</b><b className="num" style={{ fontSize: '1.375rem' }}>{m(o.total)}</b></div>
            </div>
          </section>
          <Link className="btn block" to={`/s/${slug}/t/${table ?? o.table_no}`}>Order something else</Link>
        </div>
      </div>
    </div>
  )
}
