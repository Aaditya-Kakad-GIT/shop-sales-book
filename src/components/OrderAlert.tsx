import { fmtTime, money } from '../lib/format'
import { describeLine, lineTotal } from '../lib/pricing'
import { useShop } from '../state/shop'
import { Sheet } from './Sheet'

/** Pops up over any screen when a customer orders from a table. */
export function OrderAlert() {
  const { alerts, dismissAlert, updateOrder, shop, log } = useShop()
  const o = alerts[0]
  if (!o) return null
  const m = (n: number) => money(n, shop.currency)

  const ack = async (paid: boolean) => {
    dismissAlert(o.id)
    const saved = await updateOrder(o, paid ? { seen: true, payment_status: 'paid', payment_method: 'cash' } : { seen: true })
    if (saved) log('qr_order_ack', { paid })
  }

  return (
    <Sheet title="New table order" onClose={() => void ack(false)} className="alert-sheet">
      <div className="between">
        <div>
          <div className="eyebrow alert-tag">New table order{alerts.length > 1 ? ` · ${alerts.length - 1} more waiting` : ''}</div>
          <h2>Table {o.table_no} · {o.customer_name}</h2>
        </div>
        <span className="pill warn">#{o.day_no} · {fmtTime(o.created_at)}</span>
      </div>
      <div className="cart-lines">
        {o.lines.map((l, i) => (
          <div className="cline" key={i}>
            <div className="nm">{l.qty}× {l.name}{describeLine(l) && <small>{describeLine(l)}</small>}</div>
            <span />
            <span className="amt num">{m(lineTotal(l))}</span>
          </div>
        ))}
      </div>
      <div className="between">
        <span>{o.payment_status === 'pending' ? 'To pay at the counter' : 'Paid'}</span>
        <b className="num cart-total">{m(o.total)}</b>
      </div>
      <div className="row">
        <button type="button" className="btn grow" style={{ minHeight: 50 }} onClick={() => void ack(false)}>Got it, payment later</button>
        {o.payment_status === 'pending' && (
          <button type="button" className="btn primary grow" style={{ minHeight: 50 }} onClick={() => void ack(true)}>Got it, paid</button>
        )}
      </div>
    </Sheet>
  )
}
